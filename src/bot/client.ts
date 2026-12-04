import {
  Client,
  Events,
  GatewayIntentBits,
  Partials,
  REST,
  Routes,
  type Guild,
  type Message,
  type PartialMessage,
  type PartialUser,
  type User,
} from 'discord.js';
import { onReactionForDrops, onMessageForDrops, resumeDrops } from '../cards/drops.js';
import { ALL_COMMANDS, commandMap, registerAllComponentHandlers } from '../commands/index.js';
import { env } from '../config/env.js';
import { game } from '../config/game.js';
import { onReactionForApprovals } from '../economy/approvals.js';
import { startHeldCardsPayout } from '../economy/heldCards.js';
import { onMessageForHearts, onReactionForHearts } from '../economy/hearts.js';
import { syncAlphaTesters } from '../members/alphaTester.js';
import { refreshPinnedRules } from '../cards/rulesPanel.js';
import { onReactionForMemeViral } from '../economy/memeViral.js';
import { logger } from '../util/logger.js';
import { onMemberJoin, onMemberUpdate } from '../verification/onVerified.js';
import { loadInvites, onInviteCreate, onInviteDelete } from '../stats/invites.js';
import { startWeeklyReport } from '../stats/schedule.js';
import { syncMembers } from '../stats/sync.js';
import {
  onStageEnd,
  onStageStart,
  onVoiceStateUpdate,
  recordInteraction,
  recordJoin,
  recordLeave,
  recordMessage,
  recordReaction,
  startVoiceTracking,
  syncStages,
} from '../stats/tracker.js';
import { buildSlashJson, dispatchComponent, handlePrefixMessage, handleSlash } from './commands.js';

/** Registers slash commands for one guild (updates instantly, unlike global commands). */
export async function registerSlashCommands(token: string, clientId: string, guildId: string): Promise<number> {
  const body = ALL_COMMANDS.map(buildSlashJson);
  await new REST().setToken(token).put(Routes.applicationGuildCommands(clientId, guildId), { body });
  return body.length;
}

/** Community stats start-up: invites, member list, voice sessions, live Stages, weekly report. */
async function startStats(guild: Guild): Promise<void> {
  if (!game().stats.enabled) return;
  await loadInvites(guild);
  await syncMembers(guild).catch((err: unknown) => logger.error({ err }, 'Stats: member sync failed'));
  await startVoiceTracking(guild).catch((err: unknown) => logger.error({ err }, 'Stats: voice tracking failed to start'));
  await syncStages(guild).catch((err: unknown) => logger.error({ err }, 'Stats: Stage sync failed'));
  startWeeklyReport(guild);
}

/** Reaction stats need the message author (for "reactions received"), so a partial message is fetched. */
async function statsReaction(message: Message | PartialMessage, user: User | PartialUser): Promise<void> {
  if (user.bot || !game().stats.enabled) return;
  const full = message.partial ? await message.fetch().catch(() => null) : message;
  if (!full?.inGuild()) return;
  await recordReaction(full, user).catch((err: unknown) => logger.error({ err }, 'Stats: reaction not recorded'));
}

const safe =
  <A extends unknown[]>(name: string, fn: (...args: A) => Promise<unknown>) =>
  (...args: A) => {
    fn(...args).catch((err) => logger.error({ err }, `Error in ${name}`));
  };

export function createClient(): Client {
  const e = env();
  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMembers, // privileged: join + role changes (verification)
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent, // privileged: !prefix commands + chat activity
      GatewayIntentBits.GuildMessageReactions,
      GatewayIntentBits.GuildVoiceStates, // community stats: voice and Stage minutes
      GatewayIntentBits.GuildInvites, // community stats: which invite a new member used
    ],
    partials: [Partials.Message, Partials.Reaction, Partials.User, Partials.GuildMember, Partials.Channel],
  });

  const commands = commandMap();
  registerAllComponentHandlers();
  const inGuild = (guildId: string | null | undefined) => guildId === e.DISCORD_GUILD_ID;

  client.once(
    Events.ClientReady,
    safe('ready', async (c: Client<true>) => {
      logger.info(`Logged in as ${c.user.tag}`);
      const guild = await c.guilds.fetch(e.DISCORD_GUILD_ID).catch(() => null);
      if (!guild) {
        logger.error(`The bot is not in guild ${e.DISCORD_GUILD_ID}. Invite it first (docs/discord-developer-setup.md).`);
        return;
      }
      await guild.roles.fetch();
      await guild.channels.fetch();
      if (e.AUTO_REGISTER_COMMANDS) {
        const n = await registerSlashCommands(e.DISCORD_TOKEN, e.DISCORD_CLIENT_ID, e.DISCORD_GUILD_ID);
        logger.info(`Registered ${n} slash commands in ${guild.name}`);
      }
      await resumeDrops(c);
      await refreshPinnedRules(guild);
      await syncAlphaTesters(guild).catch((err: unknown) => logger.error({ err }, 'Alpha Tester sync failed'));
      startHeldCardsPayout(guild);
      await startStats(guild);
      logger.info(`Ready in ${guild.name} (${guild.memberCount} members)`);
    }),
  );

  client.on(
    Events.MessageCreate,
    safe('messageCreate', async (message: Message) => {
      if (message.author.bot || !message.inGuild() || !inGuild(message.guildId)) return;
      const isCommand = await handlePrefixMessage(message, commands);
      await recordMessage(message, isCommand).catch((err: unknown) => logger.error({ err }, 'Stats: message not recorded'));
      if (isCommand) return;
      await Promise.allSettled([onMessageForDrops(message), onMessageForHearts(message)]).then((results) =>
        results.forEach((r) => r.status === 'rejected' && logger.error({ err: r.reason }, 'Message handler failed')),
      );
    }),
  );

  client.on(
    Events.MessageReactionAdd,
    safe('messageReactionAdd', async (reaction, user) => {
      if (user.bot) return;
      if (reaction.partial) reaction = await reaction.fetch();
      if (!inGuild(reaction.message.guildId)) return;
      await statsReaction(reaction.message, user);
      if (await onReactionForDrops(reaction, user)) return;
      const approval = await onReactionForApprovals(reaction, user);
      // Viral memes: every reaction in #memes counts, approved or not (the approval emoji itself is ignored).
      await onReactionForMemeViral(reaction);
      if (!approval) await onReactionForHearts(reaction, user);
    }),
  );

  client.on(
    Events.InteractionCreate,
    safe('interactionCreate', async (interaction) => {
      if (!inGuild(interaction.guildId)) return;
      await recordInteraction(interaction).catch((err: unknown) => logger.error({ err }, 'Stats: command not recorded'));
      if (interaction.isChatInputCommand()) await handleSlash(interaction, commands);
      else if ((interaction.isButton() || interaction.isModalSubmit()) && interaction.inCachedGuild()) {
        await dispatchComponent(interaction);
      }
    }),
  );

  client.on(
    Events.GuildMemberAdd,
    safe('guildMemberAdd', async (member) => {
      if (!inGuild(member.guild.id)) return;
      await recordJoin(member).catch((err: unknown) => logger.error({ err }, 'Stats: join not recorded'));
      await onMemberJoin(member);
    }),
  );

  client.on(
    Events.GuildMemberRemove,
    safe('guildMemberRemove', async (member) => {
      if (inGuild(member.guild.id)) await recordLeave(member);
    }),
  );

  client.on(
    Events.VoiceStateUpdate,
    safe('voiceStateUpdate', async (oldState, newState) => {
      if (inGuild(newState.guild.id)) await onVoiceStateUpdate(oldState, newState);
    }),
  );

  client.on(
    Events.StageInstanceCreate,
    safe('stageInstanceCreate', async (stage) => {
      if (inGuild(stage.guildId)) await onStageStart(stage);
    }),
  );
  client.on(
    Events.StageInstanceUpdate,
    safe('stageInstanceUpdate', async (_old, stage) => {
      if (inGuild(stage.guildId)) await onStageStart(stage);
    }),
  );
  client.on(
    Events.StageInstanceDelete,
    safe('stageInstanceDelete', async (stage) => {
      if (inGuild(stage.guildId)) await onStageEnd(stage);
    }),
  );

  client.on(Events.InviteCreate, (invite) => {
    if (inGuild(invite.guild?.id)) onInviteCreate(invite);
  });
  client.on(Events.InviteDelete, (invite) => {
    if (inGuild(invite.guild?.id)) onInviteDelete(invite);
  });

  client.on(
    Events.GuildMemberUpdate,
    safe('guildMemberUpdate', async (oldMember, newMember) => {
      if (inGuild(newMember.guild.id)) await onMemberUpdate(oldMember, newMember);
    }),
  );

  client.on(Events.Error, (err) => logger.error({ err }, 'Discord client error'));
  client.on(Events.Warn, (msg) => logger.warn(msg));
  return client;
}
