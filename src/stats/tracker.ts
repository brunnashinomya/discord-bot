/**
 * Records what the community does, for the staff-only stats commands and the weekly report:
 * - joins and leaves, with the invite used (MemberJoin);
 * - per member, channel and hour: messages, reactions given and received, commands/games (ActivityHour);
 * - every stay in a voice or Stage channel with exact start/end time, and speaking time on Stages (VoiceSession);
 * - Stages that were started, with their topic (StageEvent).
 * Message text is never stored, only counts. Bots are ignored. See docs/community-stats.md.
 */
import {
  ChannelType,
  type Guild,
  type GuildMember,
  type Interaction,
  type Message,
  type PartialGuildMember,
  type PartialUser,
  type StageInstance,
  type User,
  type VoiceState,
} from 'discord.js';
import { channelInList } from '../bot/resolve.js';
import { game } from '../config/game.js';
import { db } from '../db/prisma.js';
import { logger } from '../util/logger.js';
import { dayHour } from '../util/time.js';
import { attributeJoin } from './invites.js';

type Counter = 'messages' | 'reactionsGiven' | 'reactionsReceived' | 'commands';

const enabled = () => game().stats.enabled;

/** Prisma upsert, retried once if two events for the same row race to create it. */
async function upsertRetry(fn: () => Promise<unknown>): Promise<void> {
  try {
    await fn();
  } catch (err) {
    if ((err as { code?: string }).code !== 'P2002') throw err;
    await fn();
  }
}

/** Adds to one of a member's counters in a channel, for the hour of `at`. */
export async function addActivity(
  memberId: string,
  channelId: string,
  counter: Counter,
  amount = 1,
  at = new Date(),
): Promise<void> {
  if (amount <= 0) return;
  const { dayKey, hour } = dayHour(at, game().timezone);
  await upsertRetry(() =>
    db().activityHour.upsert({
      where: { memberId_channelId_dayKey_hour: { memberId, channelId, dayKey, hour } },
      create: { memberId, channelId, dayKey, hour, [counter]: amount },
      update: { [counter]: { increment: amount } },
    }),
  );
}

/** The channel stats are kept under: threads and forum posts count for their parent channel. */
function statsChannel(message: Message<true>): string | null {
  const channelId = (message.channel.isThread() ? message.channel.parentId : null) ?? message.channelId;
  const excluded = game().stats.excludedChannels;
  if (excluded.length && channelInList(message.guild, channelId, excluded)) return null;
  return channelId;
}

/** A message was posted (`isCommand` = it was a !command). */
export async function recordMessage(message: Message<true>, isCommand: boolean): Promise<void> {
  if (!enabled() || message.author.bot || message.system) return;
  const channelId = statsChannel(message);
  if (!channelId) return;
  await addActivity(message.author.id, channelId, isCommand ? 'commands' : 'messages', 1, message.createdAt);
}

/**
 * A reaction was added: counts as "given" for the reactor and "received" for the message author
 * (not when reacting to your own message, and never for bots).
 */
export async function recordReaction(message: Message<true>, user: User | PartialUser): Promise<void> {
  if (!enabled() || user.bot) return;
  const channelId = statsChannel(message);
  if (!channelId) return;
  await addActivity(user.id, channelId, 'reactionsGiven');
  const author = message.author;
  if (author && !author.bot && author.id !== user.id) await addActivity(author.id, channelId, 'reactionsReceived');
}

/** Slash commands, game buttons and forms. */
export async function recordInteraction(interaction: Interaction): Promise<void> {
  if (!enabled() || interaction.user.bot || !interaction.channelId) return;
  if (interaction.isChatInputCommand() || interaction.isButton() || interaction.isModalSubmit()) {
    const ch = interaction.channel;
    const channelId = (ch?.isThread() ? ch.parentId : null) ?? interaction.channelId;
    await addActivity(interaction.user.id, channelId, 'commands');
  }
}

/** A member joined: one MemberJoin row, with the invite they used when we can tell. */
export async function recordJoin(member: GuildMember): Promise<void> {
  if (!enabled() || member.user.bot) return;
  const invite = await attributeJoin(member.guild);
  await db().memberJoin.create({
    data: {
      memberId: member.id,
      joinedAt: member.joinedAt ?? new Date(),
      inviteCode: invite?.code ?? null,
      inviterId: invite?.inviterId ?? null,
    },
  });
}

/** A member left (or was kicked/banned): closes their open join and voice session. */
export async function recordLeave(member: GuildMember | PartialGuildMember, at = new Date()): Promise<void> {
  if (!enabled() || member.user?.bot) return;
  await db().memberJoin.updateMany({ where: { memberId: member.id, leftAt: null }, data: { leftAt: at } });
  await endVoiceSession(member.id, at);
}

// ---------------------------------------------------------------------------------------------
// Voice and Stage sessions. The AFK channel does not count.
// A session row is created when the member joins and kept up to date every few minutes, so if the
// bot stops unexpectedly the session ends at the last update instead of being lost.
// ---------------------------------------------------------------------------------------------

export type VoiceKind = 'VOICE' | 'STAGE';

interface OpenSession {
  row: Promise<number>;
  channelId: string;
  kind: VoiceKind;
  startedAt: number;
  /** Stage speaker right now: since when (ms), or null. */
  speakingSince: number | null;
  speakingMs: number;
}

const sessions = new Map<string, OpenSession>();
const HEARTBEAT_MS = 5 * 60_000;
let heartbeat: NodeJS.Timeout | undefined;

const kindOf = (s: VoiceState): VoiceKind => (s.channel?.type === ChannelType.GuildStageVoice ? 'STAGE' : 'VOICE');
const inVoice = (s: VoiceState) => !!s.channelId && s.channelId !== s.guild.afkChannelId;
/** On a Stage, a speaker is someone who is not "suppressed" (moved to the audience). */
const isSpeaker = (s: VoiceState) => kindOf(s) === 'STAGE' && !s.suppress;

/** Minutes and speaking minutes of a session up to `at`. */
export function sessionMinutes(
  s: Pick<OpenSession, 'startedAt' | 'speakingSince' | 'speakingMs'>,
  at: number,
): { minutes: number; speakingMinutes: number } {
  const speaking = s.speakingMs + (s.speakingSince !== null ? at - s.speakingSince : 0);
  return { minutes: Math.floor((at - s.startedAt) / 60_000), speakingMinutes: Math.floor(speaking / 60_000) };
}

function startVoiceSession(state: VoiceState, at = Date.now()): void {
  const kind = kindOf(state);
  const channelId = state.channelId!;
  const row = db()
    .voiceSession.create({
      data: { memberId: state.id, channelId, kind, startedAt: new Date(at), endedAt: new Date(at) },
    })
    .then((r) => r.id);
  row.catch((err: unknown) => logger.error({ err }, 'Saving a voice session failed'));
  sessions.set(state.id, { row, channelId, kind, startedAt: at, speakingSince: isSpeaker(state) ? at : null, speakingMs: 0 });
}

async function endVoiceSession(memberId: string, at = new Date()): Promise<void> {
  const s = sessions.get(memberId);
  if (!s) return;
  sessions.delete(memberId);
  try {
    const id = await s.row;
    const m = sessionMinutes(s, at.getTime());
    // Under a minute is just passing through: not worth keeping.
    if (m.minutes < 1) await db().voiceSession.delete({ where: { id } });
    else await db().voiceSession.update({ where: { id }, data: { ...m, endedAt: at, open: false } });
  } catch (err) {
    logger.error({ err }, 'Closing a voice session failed');
  }
}

export async function onVoiceStateUpdate(oldState: VoiceState, newState: VoiceState): Promise<void> {
  if (!enabled() || newState.member?.user.bot) return;
  const id = newState.id;
  const now = Date.now();
  const was = inVoice(oldState);
  const is = inVoice(newState);
  if (was && (!is || oldState.channelId !== newState.channelId)) await endVoiceSession(id, new Date(now));
  if (is && (!was || oldState.channelId !== newState.channelId)) {
    startVoiceSession(newState, now);
    return;
  }
  // Same channel: a Stage member moved between speakers and audience.
  const s = sessions.get(id);
  if (!s || s.kind !== 'STAGE') return;
  const speaking = isSpeaker(newState);
  if (speaking && s.speakingSince === null) s.speakingSince = now;
  if (!speaking && s.speakingSince !== null) {
    s.speakingMs += now - s.speakingSince;
    s.speakingSince = null;
  }
}

/** Saves the current length of every open session. */
async function saveOpenSessions(): Promise<void> {
  const at = new Date();
  for (const s of sessions.values()) {
    const id = await s.row.catch(() => null);
    if (id === null) continue;
    await db()
      .voiceSession.update({ where: { id }, data: { ...sessionMinutes(s, at.getTime()), endedAt: at } })
      .catch((err: unknown) => logger.error({ err }, 'Updating a voice session failed'));
  }
}

/**
 * When the bot starts: sessions left open by a crash are closed at their last update, then a session
 * starts for everyone already in voice, and open sessions are saved every few minutes.
 */
export async function startVoiceTracking(guild: Guild): Promise<void> {
  if (!enabled()) return;
  await db().voiceSession.updateMany({ where: { open: true }, data: { open: false } });
  for (const state of guild.voiceStates.cache.values()) {
    if (inVoice(state) && !state.member?.user.bot) startVoiceSession(state);
  }
  if (heartbeat) clearInterval(heartbeat);
  heartbeat = setInterval(() => void saveOpenSessions(), HEARTBEAT_MS);
  heartbeat.unref();
}

/** Closes every open session (on shutdown). */
export async function flushVoiceSessions(): Promise<void> {
  const at = new Date();
  await Promise.all([...sessions.keys()].map((id) => endVoiceSession(id, at)));
}

// ---------------------------------------------------------------------------------------------
// Stage events (a Stage being "started" with a topic)
// ---------------------------------------------------------------------------------------------

export async function onStageStart(stage: StageInstance): Promise<void> {
  if (!enabled()) return;
  await db().stageEvent.upsert({
    where: { instanceId: stage.id },
    create: { instanceId: stage.id, channelId: stage.channelId, topic: stage.topic, startedAt: new Date() },
    update: { topic: stage.topic },
  });
}

export async function onStageEnd(stage: StageInstance): Promise<void> {
  if (!enabled()) return;
  await db().stageEvent.updateMany({ where: { instanceId: stage.id, endedAt: null }, data: { endedAt: new Date() } });
}

/** When the bot starts: saves Stages that are live now and closes the ones that ended while it was offline. */
export async function syncStages(guild: Guild): Promise<void> {
  if (!enabled()) return;
  const live = guild.stageInstances.cache;
  for (const stage of live.values()) await onStageStart(stage);
  await db().stageEvent.updateMany({
    where: { endedAt: null, instanceId: { notIn: [...live.keys()] } },
    data: { endedAt: new Date() },
  });
}
