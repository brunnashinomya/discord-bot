/**
 * /setup-server: creates the roles and the whole server structure from config/server-layout.yml,
 * applies permissions (unverified members only see the verify channel), and posts the
 * verification, rewards sign-up and support-ticket panels.
 * Safe to run again: existing roles/channels are reused, panels are not duplicated.
 */
import { syncPinnedRules } from '../cards/rulesPanel.js';
import {
  ChannelType,
  GuildFeature,
  PermissionFlagsBits,
  PermissionsBitField,
  type BaseMessageOptions,
  type Guild,
  type GuildBasedChannel,
  type GuildMember,
  type GuildTextBasedChannel,
  type NonThreadGuildBasedChannel,
  type PermissionsString,
  type Role,
} from 'discord.js';
import { normName, resolveRole } from '../bot/resolve.js';
import { env } from '../config/env.js';
import { game, type GameConfig } from '../config/game.js';
import { registrationPanel } from '../members/registration.js';
import { ticketPanel } from '../support/tickets.js';
import { verifyPanel } from '../verification/panel.js';
import {
  accessOverwrites,
  BOT_CHANNEL_PERMS,
  fillSlots,
  filterPerms,
  isAscending,
  loadLayout,
  matchExisting,
  missingBotChannels,
  type Access,
  type ChannelKey,
  type LayoutChannel,
  type LayoutChannelType,
  type Perms,
  type RoleSlot,
} from './layout.js';

const P = PermissionFlagsBits;
const snowflake = /^\d{17,20}$/;
const REASON = 'Server setup (/setup-server)';

type RoleKey = keyof GameConfig['roles'];
interface RoleSpec {
  key: RoleKey;
  color: number;
  hoist: boolean;
  perms: PermissionsString[];
}

/** Created top to bottom: a new role lands at the bottom of the list, so the first one created ends up highest. */
const ROLE_SPECS: RoleSpec[] = [
  { key: 'founder', color: 0xf1c40f, hoist: true, perms: ['Administrator'] },
  {
    key: 'moderator',
    color: 0x5865f2,
    hoist: true,
    perms: ['ManageMessages', 'ManageThreads', 'ModerateMembers', 'ManageNicknames', 'MentionEveryone'],
  },
  { key: 'communityManager', color: 0x3ba55d, hoist: true, perms: [] },
  { key: 'team', color: 0x1abc9c, hoist: true, perms: [] },
  { key: 'creator', color: 0x9b59b6, hoist: true, perms: [] },
  { key: 'vip', color: 0xe91e63, hoist: true, perms: [] },
  { key: 'alphaTester', color: 0xe67e22, hoist: false, perms: [] },
  { key: 'player', color: 0x3498db, hoist: false, perms: [] },
  { key: 'verified', color: 0x57f287, hoist: false, perms: [] },
];

/** Roles that can see the server once @everyone loses View Channels. */
const SEES_SERVER: RoleKey[] = ['verified', 'moderator', 'communityManager', 'team', 'founder'];
const SEE_SERVER_PERMS: PermissionsString[] = [
  'ViewChannel',
  'ReadMessageHistory',
  'SendMessages',
  'SendMessagesInThreads',
  'AddReactions',
  'UseApplicationCommands',
  'Connect',
  'Speak',
];

const DISCORD_TYPE = {
  text: ChannelType.GuildText,
  announcement: ChannelType.GuildAnnouncement,
  forum: ChannelType.GuildForum,
  voice: ChannelType.GuildVoice,
  stage: ChannelType.GuildStageVoice,
} as const;
const NEEDS_COMMUNITY = new Set<LayoutChannelType>(['announcement', 'forum', 'stage']);
const isVoiceType = (t: LayoutChannelType) => t === 'voice' || t === 'stage';

interface Ctx {
  guild: Guild;
  me: GuildMember;
  roles: Partial<Record<RoleKey, Role>>;
  report: string[];
  missingPerms: Set<string>;
  created: string[];
  renamed: string[];
}

const botHas = (ctx: Ctx) => (p: PermissionsString) => ctx.me.permissions.has(p);

async function ensureRoles(ctx: Ctx): Promise<void> {
  const cfg = game();
  for (const spec of ROLE_SPECS) {
    const ref = cfg.roles[spec.key];
    const existing = resolveRole(ctx.guild, ref);
    if (existing) {
      ctx.roles[spec.key] = existing;
      await addMissingRolePerms(ctx, existing, spec);
      continue;
    }
    if (snowflake.test(ref)) {
      ctx.report.push(`⚠️ Role id ${ref} (roles.${spec.key} in game.yml) does not exist.`);
      continue;
    }
    const perms = spec.perms.filter((p) => ctx.me.permissions.has(p));
    if (spec.key === 'founder' && !perms.includes('Administrator')) {
      ctx.report.push(
        `ℹ️ Turn on **Administrator** for **${ref}** yourself (the bot cannot give a permission it does not have).`,
      );
    }
    spec.perms.filter((p) => !perms.includes(p) && p !== 'Administrator').forEach((p) => ctx.missingPerms.add(p));
    ctx.roles[spec.key] = await ctx.guild.roles.create({
      name: ref,
      colors: { primaryColor: spec.color },
      hoist: spec.hoist,
      permissions: perms,
      mentionable: false,
      reason: REASON,
    });
    ctx.created.push(`@${ref}`);
  }
  await orderRoles(ctx);
  for (const key of ['verified', 'player'] as const) {
    const r = ctx.roles[key];
    if (r && r.position >= ctx.me.roles.highest.position) {
      ctx.report.push(`⚠️ Move the bot's role **above** **${r.name}** in Server Settings → Roles, or it cannot give that role.`);
    }
  }
}

const canManage = (ctx: Ctx, r: Role) => !r.managed && r.position < ctx.me.roles.highest.position;

/** Existing roles (e.g. from an older setup) only ever GAIN the permissions their spec lists. */
async function addMissingRolePerms(ctx: Ctx, role: Role, spec: RoleSpec): Promise<void> {
  const lacking = spec.perms.filter((p) => p !== 'Administrator' && !role.permissions.has(p));
  if (!lacking.length || !canManage(ctx, role)) return;
  const add = lacking.filter((p) => ctx.me.permissions.has(p));
  lacking.filter((p) => !add.includes(p)).forEach((p) => ctx.missingPerms.add(p));
  if (!add.length) return;
  await role.setPermissions(role.permissions.add(add), REASON);
  ctx.report.push(`🔧 **${role.name}** now also has: ${add.join(', ')}`);
}

/** Puts the roles in ROLE_SPECS order, using only the positions they already have (other roles stay put). */
async function orderRoles(ctx: Ctx): Promise<void> {
  const wanted = ROLE_SPECS.map((s) => ctx.roles[s.key]).filter((r): r is Role => !!r && canManage(ctx, r));
  const top = ctx.me.roles.highest.position;
  // Display order, bottom → top (`position` breaks ties: new roles often share the same raw position).
  const all = [...ctx.guild.roles.cache.values()].filter((r) => r.id !== ctx.guild.id).sort((a, b) => a.position - b.position);
  const order = fillSlots(
    all.filter((r) => r.position < top),
    wanted,
  );
  if (!order) return;
  // Discord needs the whole list (position 0 is @everyone); roles at or above the bot keep their order.
  const full = [...order, ...all.filter((r) => r.position >= top)];
  const error = await ctx.guild.roles
    .setPositions(full.map((role, i) => ({ role, position: i + 1 })))
    .then(() => '')
    .catch((e: Error) => e.message);
  ctx.report.push(
    !error
      ? `↕️ Roles put in order: ${wanted.map((r) => r.name).join(' → ')}`
      : `⚠️ Could not reorder the roles (${error}). Drag them in this order: ${wanted.map((r) => r.name).join(' → ')}`,
  );
}

/** Role slot → role id, skipping roles that do not exist. */
function resolveOverwrites(ctx: Ctx, access: Access, type: LayoutChannelType | 'category', withBot: boolean) {
  const slotId: Record<RoleSlot, string | undefined> = {
    everyone: ctx.guild.roles.everyone.id,
    verified: ctx.roles.verified?.id,
    moderator: ctx.roles.moderator?.id,
    team: ctx.roles.team?.id,
    founder: ctx.roles.founder?.id,
    creator: ctx.roles.creator?.id,
    vip: ctx.roles.vip?.id,
  };
  const list: { id: string; perms: Perms }[] = [];
  for (const o of accessOverwrites(access, type)) {
    const id = slotId[o.role];
    if (id) list.push({ id, perms: filterPerms(o.perms, botHas(ctx), ctx.missingPerms) });
  }
  if (withBot) list.push({ id: ctx.me.id, perms: filterPerms(BOT_CHANNEL_PERMS, botHas(ctx), ctx.missingPerms) });
  return list.filter((o) => Object.keys(o.perms).length > 0);
}

const toCreateOverwrite = ({ id, perms }: { id: string; perms: Perms }) => ({
  id,
  allow: (Object.keys(perms) as PermissionsString[]).filter((k) => perms[k] === true),
  deny: (Object.keys(perms) as PermissionsString[]).filter((k) => perms[k] === false),
});

async function applyOverwrites(channel: GuildBasedChannel, overwrites: { id: string; perms: Perms }[]): Promise<void> {
  if (!('permissionOverwrites' in channel)) return;
  for (const o of overwrites) await channel.permissionOverwrites.edit(o.id, o.perms, { reason: REASON });
}

async function ensureCategory(ctx: Ctx, name: string, access: Access, formerly: string[] = []): Promise<string> {
  const overwrites = resolveOverwrites(ctx, access, 'category', false);
  const isCategory = (c: GuildBasedChannel, n: string) =>
    c.type === ChannelType.GuildCategory && normName(c.name) === normName(n);
  let existing = ctx.guild.channels.cache.find((c) => isCategory(c, name));
  // Renamed in server-layout.yml: rename the old category instead of creating a second one.
  const old = existing ? undefined : ctx.guild.channels.cache.find((c) => formerly.some((n) => isCategory(c, n)));
  if (old) {
    const was = old.name;
    await old.setName(name, REASON);
    ctx.renamed.push(`${was} → ${name}`);
    existing = old;
  }
  if (existing) {
    await applyOverwrites(existing, overwrites);
    return existing.id;
  }
  const cat = await ctx.guild.channels.create({
    name,
    type: ChannelType.GuildCategory,
    permissionOverwrites: overwrites.map(toCreateOverwrite),
    reason: REASON,
  });
  ctx.created.push(name);
  return cat.id;
}

/**
 * Exact name first; otherwise the same name without emoji ("cards" → "🃏│cards"), but only a
 * channel of the right type (a text channel can still become an announcement channel).
 */
function findChannel(guild: Guild, spec: LayoutChannel, community: boolean): GuildBasedChannel | undefined {
  if (snowflake.test(spec.name)) return guild.channels.cache.get(spec.name);
  const wanted = DISCORD_TYPE[spec.type];
  const candidates = [...guild.channels.cache.values()].filter((c) => c.type !== ChannelType.GuildCategory && !c.isThread());
  return matchExisting(
    candidates,
    spec.name,
    (c) => c.type === wanted || (spec.type === 'announcement' && community && c.type === ChannelType.GuildText),
  );
}

/** Gives a channel found under an old name its layout name and category. */
async function upgradeChannel(ctx: Ctx, channel: GuildBasedChannel, spec: LayoutChannel, parentId: string | undefined) {
  if (snowflake.test(spec.name) || !('setParent' in channel)) return;
  const was = channel.name;
  if (channel.name !== spec.name) await channel.setName(spec.name, REASON);
  if ((channel.parentId ?? undefined) !== parentId)
    await channel.setParent(parentId ?? null, { lockPermissions: false, reason: REASON });
  if (was !== channel.name) ctx.renamed.push(`${was} → ${channel}`);
}

async function ensureChannel(ctx: Ctx, spec: LayoutChannel, parentId: string | undefined, community: boolean, skipped: string[]) {
  const overwrites = resolveOverwrites(ctx, spec.access, spec.type, !isVoiceType(spec.type));
  const wanted = DISCORD_TYPE[spec.type];
  const existing = findChannel(ctx.guild, spec, community);

  if (existing) {
    await upgradeChannel(ctx, existing, spec, parentId);
    if (existing.type !== wanted) {
      if (spec.type === 'announcement' && existing.type === ChannelType.GuildText && community) {
        await existing.setType(ChannelType.GuildAnnouncement, REASON).catch(() => undefined);
        ctx.report.push(`🔁 ${existing} is now an announcement channel.`);
      } else {
        ctx.report.push(
          `⚠️ ${existing} exists but is not a **${spec.type}** channel. Discord cannot convert it: delete it and run /setup-server again.`,
        );
      }
    }
    if (existing.type === ChannelType.GuildForum && spec.tags.length) {
      const have = new Set(existing.availableTags.map((t) => t.name.toLowerCase()));
      const add = spec.tags.filter((t) => !have.has(t.toLowerCase()));
      if (add.length) {
        await existing.setAvailableTags(
          [...existing.availableTags, ...add.map((name) => ({ name, moderated: true }))].slice(0, 20),
          REASON,
        );
      }
    }
    await applyOverwrites(existing, overwrites);
    return existing;
  }

  if (snowflake.test(spec.name)) {
    ctx.report.push(`⚠️ Channel id ${spec.name} from game.yml does not exist.`);
    return undefined;
  }
  if (NEEDS_COMMUNITY.has(spec.type) && !community) {
    skipped.push(spec.name);
    return undefined;
  }

  const channel = await ctx.guild.channels.create({
    name: spec.name,
    type: wanted,
    parent: parentId,
    topic: isVoiceType(spec.type) ? undefined : spec.topic,
    permissionOverwrites: overwrites.map(toCreateOverwrite),
    ...(spec.type === 'forum'
      ? {
          availableTags: spec.tags.map((name) => ({ name, moderated: true })),
          defaultReactionEmoji: { id: null, name: '👍' },
        }
      : {}),
    reason: REASON,
  });
  ctx.created.push(`${channel}`);
  return channel;
}

/** Posts a panel unless the bot already posted one with the same title in the last 50 messages. */
async function ensurePanel(channel: GuildTextBasedChannel, panel: BaseMessageOptions, pin: boolean, report: string[]) {
  const title = (panel.embeds?.[0] as { data?: { title?: string } } | undefined)?.data?.title;
  const recent = await channel.messages.fetch({ limit: 50 }).catch(() => undefined);
  const already = recent?.find((m) => m.author.id === channel.client.user.id && m.embeds[0]?.title === title);
  if (already) {
    await already.edit(panel).catch(() => undefined);
    report.push(`♻️ Updated the panel in ${channel}`);
    return;
  }
  const msg = await channel.send(panel);
  if (pin) await msg.pin().catch(() => undefined);
  report.push(`📌 Posted the panel in ${channel}`);
}

/** Puts a category's channels in layout order (text-like and voice channels are sorted separately by Discord). */
async function orderChannels(channels: GuildBasedChannel[]): Promise<void> {
  const voice = channels.filter((c) => c.isVoiceBased());
  for (const group of [channels.filter((c) => !c.isVoiceBased()), voice]) {
    const sortable = group.filter((c): c is NonThreadGuildBasedChannel => !c.isThread());
    if (sortable.length < 2 || isAscending(sortable.map((c) => c.position))) continue;
    await sortable[0]!.guild.channels
      .setPositions(sortable.map((c, position) => ({ channel: c.id, position })))
      .catch(() => undefined);
  }
}

/**
 * Lists what is not in server-layout.yml (e.g. channels from an older setup or Discord's defaults)
 * so the team can delete it. Nothing is deleted automatically.
 */
function reportLeftovers(ctx: Ctx, managed: Set<string>): void {
  const { guild } = ctx;
  const extra = guild.channels.cache.filter((c) => !c.isThread() && !managed.has(c.id));
  const channels = extra.filter((c) => c.type !== ChannelType.GuildCategory);
  const emptyCategories = extra.filter(
    (c) => c.type === ChannelType.GuildCategory && !guild.channels.cache.some((x) => x.parentId === c.id),
  );
  if (!channels.size && !emptyCategories.size) return;
  const parts: string[] = [];
  if (channels.size) parts.push(channels.map((c) => `${c}`).join(', '));
  if (emptyCategories.size) parts.push(`empty categories: ${emptyCategories.map((c) => `**${c.name}**`).join(', ')}`);
  ctx.report.push(`🧹 **Not in server-layout.yml** (delete them if you don't need them): ${parts.join('; ')}`);
  const community = [guild.rulesChannelId, guild.publicUpdatesChannelId].filter((id): id is string => !!id && !managed.has(id));
  if (community.length) {
    ctx.report.push(
      `ℹ️ ${community.map((id) => `<#${id}>`).join(', ')} is set in Server Settings → Community. ` +
        'Switch it there first (rules → 📜│rules, updates → 🔒│team-chat), then you can delete it.',
    );
  }
}

async function lockServer(ctx: Ctx, verifyId: string | undefined): Promise<void> {
  const everyone = ctx.guild.roles.everyone;
  if (everyone.permissions.has(P.ViewChannel)) {
    await everyone.setPermissions(everyone.permissions.remove(P.ViewChannel), 'Server setup: hide channels until verified');
    ctx.report.push('🔒 Removed **View Channels** from @everyone (new members only see the verify channel).');
  }
  const add = SEE_SERVER_PERMS.filter((p) => ctx.me.permissions.has(p));
  for (const key of SEES_SERVER) {
    const r = ctx.roles[key];
    if (r && !r.permissions.has(P.ViewChannel) && r.position < ctx.me.roles.highest.position) {
      await r.setPermissions(r.permissions.add(new PermissionsBitField(add)), REASON);
      ctx.report.push(`🔓 **${r.name}** can now see the channels.`);
    }
  }
  const leaks = ctx.guild.channels.cache.filter(
    (c) =>
      c.id !== verifyId &&
      'permissionOverwrites' in c &&
      !!c.permissionOverwrites.cache.get(everyone.id)?.allow.has(P.ViewChannel),
  );
  if (leaks.size) {
    ctx.report.push(
      `⚠️ These channels explicitly allow @everyone to view them (visible before verification): ${leaks.map((c) => `${c}`).join(', ')}`,
    );
  }
}

export async function setupServer(guild: Guild, opts: { lock: boolean }): Promise<string[]> {
  const cfg = game();
  const layout = loadLayout(env().SERVER_LAYOUT_PATH, cfg);
  const ctx: Ctx = {
    guild,
    me: await guild.members.fetchMe(),
    roles: {},
    report: [],
    missingPerms: new Set(),
    created: [],
    renamed: [],
  };
  const community = guild.features.includes(GuildFeature.Community);

  // 1. Roles
  await ensureRoles(ctx);

  // 2. Categories and channels, in layout order
  const channels: Partial<Record<ChannelKey, GuildBasedChannel>> = {};
  const skipped: string[] = [];
  const managed = new Set<string>();
  for (const cat of layout) {
    const parentId = cat.name ? await ensureCategory(ctx, cat.name, cat.access, cat.formerly) : undefined;
    if (parentId) managed.add(parentId);
    const inCategory: GuildBasedChannel[] = [];
    for (const spec of cat.channels) {
      const ch = await ensureChannel(ctx, spec, parentId, community, skipped);
      if (!ch) continue;
      managed.add(ch.id);
      inCategory.push(ch);
      if (spec.key) channels[spec.key] = ch;
    }
    await orderChannels(inCategory);
  }
  if (ctx.renamed.length) ctx.report.unshift(`✏️ Renamed / moved: ${ctx.renamed.join(', ')}`);
  if (ctx.created.length) ctx.report.unshift(`➕ Created: ${ctx.created.join(', ')}`);
  ctx.report.push('🔐 Permissions applied to every category and channel in server-layout.yml.');
  const missingKeys = missingBotChannels(layout, cfg);
  if (missingKeys.length) ctx.report.push(`⚠️ server-layout.yml does not create these bot channels: ${missingKeys.join(', ')}`);

  // 3. Lock: @everyone cannot see channels, Verified / staff can.
  if (opts.lock && ctx.roles.verified) await lockServer(ctx, channels.verify?.id);
  else if (!opts.lock) ctx.report.push('ℹ️ Lock skipped: @everyone permissions were not changed.');

  // 4. Panels
  const text = (key: ChannelKey) => {
    const ch = channels[key];
    return ch?.isTextBased() ? ch : undefined;
  };
  const verify = text('verify');
  const signup = text('registration');
  const support = text('support');
  // With an external verification bot (Security…), that bot posts its own panel.
  if (verify && env().VERIFICATION_PROVIDER !== 'external') await ensurePanel(verify, verifyPanel(), false, ctx.report);
  if (signup) await ensurePanel(signup, registrationPanel(), true, ctx.report);
  if (support) await ensurePanel(support, ticketPanel(), true, ctx.report);
  const cardsChannel = text('cards');
  if (cardsChannel) {
    const done = await syncPinnedRules(ctx.guild).catch(() => undefined);
    if (done === 'posted') ctx.report.push(`📌 Posted and pinned the card rules in ${cardsChannel}`);
    if (done === 'updated') ctx.report.push(`♻️ Updated the pinned card rules in ${cardsChannel}`);
  }

  // 5. What is left to do by hand
  reportLeftovers(ctx, managed);
  if (skipped.length) {
    ctx.report.push(
      `🏘️ **Not created yet (need Community):** ${skipped.join(', ')}. Turn on Community (Server Settings → Enable Community), ` +
        `choose the rules channel and a staff channel for updates, then run /setup-server again.`,
    );
  }
  if (ctx.missingPerms.size) {
    ctx.report.push(
      `⚠️ The bot does not have: ${[...ctx.missingPerms].join(', ')}. Those permissions were skipped. ` +
        'Give them to the bot role (or Administrator during setup) and run /setup-server again.',
    );
  }
  ctx.report.push(
    '📝 **Texts:** run `/post-text` for welcome, rules and responsible-gaming (texts in config/texts). ' +
      `Drag **${cfg.roles.founder}** to the top of the role list.`,
  );
  return ctx.report;
}
