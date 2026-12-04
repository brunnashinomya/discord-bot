/**
 * One command definition serves both `!prefix` messages and `/slash` interactions.
 * A command declares its options once; the router parses them from either source.
 */
import {
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type BaseMessageOptions,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type Guild,
  type GuildMember,
  type GuildTextBasedChannel,
  type Message,
  type ModalSubmitInteraction,
  type RESTPostAPIChatInputApplicationCommandsJSONBody,
} from 'discord.js';
import { game } from '../config/game.js';
import { logger } from '../util/logger.js';
import { isAdmin, isModerator, isStaff } from './permissions.js';
import { resolveMember } from './resolve.js';

export type OptionType = 'string' | 'integer' | 'user' | 'text';

export interface OptionSpec {
  name: string;
  description: string;
  type: OptionType;
  required?: boolean;
  /** Allowed values (case-insensitive for prefix commands). */
  choices?: readonly string[];
  min?: number;
  max?: number;
}

/** staff = Moderator, Team, Founder, Community Manager or admins (see isStaff). */
export type Access = 'everyone' | 'staff' | 'moderator' | 'admin';
export type Reply = string | BaseMessageOptions;
export interface ReplyOptions {
  ephemeral?: boolean;
  private?: boolean;
}

export interface CommandContext {
  guild: Guild;
  member: GuildMember;
  channel: GuildTextBasedChannel;
  isSlash: boolean;
  interaction?: ChatInputCommandInteraction<'cached'>;
  message?: Message<true>;
  str(name: string): string | undefined;
  int(name: string): number | undefined;
  user(name: string): GuildMember | undefined;
  /**
   * Replies to the command. Returns the sent message.
   * `ephemeral` hides the reply for slash commands only (a !prefix reply stays public).
   * `private` hides it for slash commands, and for !prefix commands sends it by DM (see replyByDm).
   */
  reply(payload: Reply, opts?: ReplyOptions): Promise<Message | null>;
  /** For slow commands (images, exports). No-op for prefix commands. */
  defer(ephemeral?: boolean): Promise<void>;
}

export interface Command {
  name: string;
  aliases?: string[];
  description: string;
  /** Shown in !help, e.g. "!give-card <@user> [card]" */
  usage?: string;
  category: 'cards' | 'leaderboards' | 'player' | 'casino' | 'moderation' | 'stats' | 'info';
  options?: OptionSpec[];
  access?: Access;
  /** Only available as /slash (e.g. commands that open a modal). */
  slashOnly?: boolean;
  run(ctx: CommandContext): Promise<void>;
}

/** Throw inside a command to send a friendly error to the user. */
export class UserError extends Error {}

const toPayload = (p: Reply): BaseMessageOptions => ({
  allowedMentions: { parse: [] },
  ...(typeof p === 'string' ? { content: p } : p),
});

function hasAccess(member: GuildMember, access: Access = 'everyone'): boolean {
  if (access === 'admin') return isAdmin(member);
  if (access === 'moderator') return isModerator(member);
  if (access === 'staff') return isStaff(member);
  return true;
}

export function usageOf(cmd: Command): string {
  if (cmd.usage) return cmd.usage;
  const args = (cmd.options ?? []).map((o) => {
    const label = o.choices ? o.choices.join('|') : o.type === 'user' ? '@user' : o.name;
    return o.required ? `<${label}>` : `[${label}]`;
  });
  return `${game().prefix}${cmd.name}${args.length ? ` ${args.join(' ')}` : ''}`;
}

// ---------------------------------------------------------------------------------------------
// Prefix commands
// ---------------------------------------------------------------------------------------------

async function parsePrefixArgs(cmd: Command, guild: Guild, tokens: string[]) {
  const values = new Map<string, string | number | GuildMember>();
  const specs = cmd.options ?? [];
  let i = 0;
  for (const [idx, spec] of specs.entries()) {
    const isLast = idx === specs.length - 1;
    if (i >= tokens.length) {
      if (spec.required) throw new UserError(`Missing **${spec.name}**. Usage: \`${usageOf(cmd)}\``);
      continue;
    }
    if (spec.type === 'text') {
      values.set(spec.name, tokens.slice(i).join(' '));
      i = tokens.length;
    } else if (spec.type === 'user') {
      // The last user option may contain spaces ("!cards Lucky Player").
      const raw = isLast ? tokens.slice(i).join(' ') : tokens[i]!;
      const member = await resolveMember(guild, raw);
      if (!member) throw new UserError(`I couldn't find a member called **${raw}**.`);
      values.set(spec.name, member);
      i = isLast ? tokens.length : i + 1;
    } else if (spec.type === 'integer') {
      const n = Number(tokens[i]);
      if (!Number.isInteger(n)) throw new UserError(`**${spec.name}** must be a whole number. Usage: \`${usageOf(cmd)}\``);
      if ((spec.min !== undefined && n < spec.min) || (spec.max !== undefined && n > spec.max)) {
        throw new UserError(`**${spec.name}** must be between ${spec.min} and ${spec.max}.`);
      }
      values.set(spec.name, n);
      i++;
    } else {
      const raw = tokens[i]!;
      if (spec.choices) {
        const match = spec.choices.find((c) => c.toLowerCase() === raw.toLowerCase());
        if (!match) throw new UserError(`**${spec.name}** must be one of: ${spec.choices.join(', ')}`);
        values.set(spec.name, match);
      } else {
        values.set(spec.name, raw);
      }
      i++;
    }
  }
  return values;
}

export async function handlePrefixMessage(message: Message<true>, commands: Map<string, Command>): Promise<boolean> {
  const prefix = game().prefix;
  if (!message.content.startsWith(prefix)) return false;
  const tokens = message.content.slice(prefix.length).trim().split(/\s+/).filter(Boolean);
  const name = tokens.shift()?.toLowerCase();
  if (!name) return false;
  const cmd = commands.get(name);
  if (!cmd || cmd.slashOnly) return false;

  const member = message.member ?? (await message.guild.members.fetch(message.author.id));
  const ctx: CommandContext = {
    guild: message.guild,
    member,
    channel: message.channel,
    isSlash: false,
    message,
    str: () => undefined,
    int: () => undefined,
    user: () => undefined,
    reply: async (payload, opts) => {
      const data = { ...toPayload(payload), allowedMentions: { parse: [], repliedUser: false } };
      return opts?.private ? replyByDm(message, data, cmd.name) : message.reply(data);
    },
    defer: async () => {
      await message.channel.sendTyping().catch(() => undefined);
    },
  };

  try {
    if (!hasAccess(member, cmd.access)) throw new UserError('You do not have permission to use this command.');
    const values = await parsePrefixArgs(cmd, message.guild, tokens);
    ctx.str = (n) => {
      const v = values.get(n);
      return typeof v === 'string' ? v : undefined;
    };
    ctx.int = (n) => {
      const v = values.get(n);
      return typeof v === 'number' ? v : undefined;
    };
    ctx.user = (n) => {
      const v = values.get(n);
      return v && typeof v === 'object' ? v : undefined;
    };
    await cmd.run(ctx);
  } catch (err) {
    await reportError(ctx, cmd, err);
  }
  return true;
}

/** How long the bot's notes stay in the channel when a private !command is answered. */
const DM_NOTE_MS = 8_000;
const NO_DM_MS = 60_000;

const deleteLater = (msg: Message | null | undefined, ms: number) =>
  msg && setTimeout(() => msg.delete().catch(() => undefined), ms);

/**
 * A !prefix reply cannot be hidden like a slash one, so a private answer goes by DM: the command
 * message is removed and a short note says where the answer went. If the member's DMs are closed,
 * the answer is shown in the channel for a minute instead, with a hint to use the /slash command.
 */
async function replyByDm(message: Message<true>, data: BaseMessageOptions, command: string): Promise<Message | null> {
  const dm = await message.author.send(data).catch(() => null);
  await message.delete().catch(() => undefined);
  if (dm) {
    const note = await message.channel
      .send({ content: `📬 ${message.author}, I sent you the answer by DM.`, allowedMentions: { parse: [] } })
      .catch(() => null);
    deleteLater(note, DM_NOTE_MS);
    return dm;
  }
  const shown = await message.channel
    .send({
      ...data,
      content: [data.content, `-# ${message.author}, your DMs are closed. Use \`/${command}\` to see this just for you.`]
        .filter(Boolean)
        .join('\n'),
      allowedMentions: { parse: [] },
    })
    .catch(() => null);
  deleteLater(shown, NO_DM_MS);
  return shown;
}

// ---------------------------------------------------------------------------------------------
// Slash commands
// ---------------------------------------------------------------------------------------------

export async function handleSlash(interaction: ChatInputCommandInteraction, commands: Map<string, Command>): Promise<void> {
  if (!interaction.inCachedGuild()) return;
  const channel = interaction.channel;
  const cmd = commands.get(interaction.commandName);
  if (!cmd || !channel) return;
  const i = interaction;
  const ctx: CommandContext = {
    guild: i.guild,
    member: i.member,
    channel,
    isSlash: true,
    interaction: i,
    str: (n) => i.options.getString(n) ?? undefined,
    int: (n) => i.options.getInteger(n) ?? undefined,
    user: (n) => i.options.getMember(n) ?? undefined,
    reply: async (payload, opts) => {
      const data = toPayload(payload);
      const flags = opts?.ephemeral || opts?.private ? MessageFlags.Ephemeral : undefined;
      if (i.deferred && !i.replied) return i.editReply(data);
      if (i.replied) return i.followUp({ ...data, flags });
      const res = await i.reply({ ...data, flags, withResponse: true });
      return res.resource?.message ?? null;
    },
    defer: async (ephemeral) => {
      if (!i.deferred && !i.replied) await i.deferReply({ flags: ephemeral ? MessageFlags.Ephemeral : undefined });
    },
  };
  try {
    if (!hasAccess(i.member, cmd.access)) throw new UserError('You do not have permission to use this command.');
    await cmd.run(ctx);
  } catch (err) {
    await reportError(ctx, cmd, err);
  }
}

async function reportError(ctx: CommandContext, cmd: Command, err: unknown): Promise<void> {
  const text =
    err instanceof UserError ? `⚠️ ${err.message}` : '💥 Something went wrong running that command. The moderators can check the bot logs.';
  if (!(err instanceof UserError)) logger.error({ err, command: cmd.name }, 'Command failed');
  await ctx.reply(text, { ephemeral: true }).catch(() => null);
}

export function buildSlashJson(cmd: Command): RESTPostAPIChatInputApplicationCommandsJSONBody {
  const b = new SlashCommandBuilder().setName(cmd.name).setDescription(cmd.description.slice(0, 100));
  if (cmd.access === 'admin') b.setDefaultMemberPermissions(PermissionFlagsBits.Administrator);
  // Moderator commands are hidden from regular members by default; server admins can change
  // who sees them in Server Settings > Integrations. The bot still checks isModerator().
  if (cmd.access === 'moderator') b.setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages);
  // Staff commands too; allow the Team, Founder and Community Manager roles in Server Settings > Integrations
  // if they don't have Manage Messages. The bot still checks isStaff().
  if (cmd.access === 'staff') b.setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages);
  const specs = [...(cmd.options ?? [])].sort((a, z) => Number(!!z.required) - Number(!!a.required));
  for (const o of specs) {
    const desc = o.description.slice(0, 100);
    if (o.type === 'user') {
      b.addUserOption((x) => x.setName(o.name).setDescription(desc).setRequired(!!o.required));
    } else if (o.type === 'integer') {
      b.addIntegerOption((x) => {
        x.setName(o.name).setDescription(desc).setRequired(!!o.required);
        if (o.min !== undefined) x.setMinValue(o.min);
        if (o.max !== undefined) x.setMaxValue(o.max);
        return x;
      });
    } else {
      b.addStringOption((x) => {
        x.setName(o.name).setDescription(desc).setRequired(!!o.required);
        if (o.choices) x.addChoices(...o.choices.map((c) => ({ name: c, value: c })));
        if (o.type === 'text') x.setMaxLength(4000);
        return x;
      });
    }
  }
  return b.toJSON();
}

// ---------------------------------------------------------------------------------------------
// Buttons and modals: customId = "<prefix>:<arg1>:<arg2>..."
// ---------------------------------------------------------------------------------------------

export type ComponentInteraction = ButtonInteraction<'cached'> | ModalSubmitInteraction<'cached'>;
type ComponentHandler = (interaction: ComponentInteraction, args: string[]) => Promise<void>;
const componentHandlers = new Map<string, ComponentHandler>();

export function onComponent(prefix: string, handler: ComponentHandler): void {
  componentHandlers.set(prefix, handler);
}

export async function dispatchComponent(interaction: ComponentInteraction): Promise<void> {
  const [prefix, ...args] = interaction.customId.split(':');
  const handler = componentHandlers.get(prefix ?? '');
  if (!handler) return;
  try {
    await handler(interaction, args);
  } catch (err) {
    const text = err instanceof UserError ? `⚠️ ${err.message}` : '💥 Something went wrong. Please try again.';
    if (!(err instanceof UserError)) logger.error({ err, customId: interaction.customId }, 'Component handler failed');
    const data = { content: text, flags: MessageFlags.Ephemeral } as const;
    if (interaction.deferred || interaction.replied) await interaction.followUp(data).catch(() => undefined);
    else await interaction.reply(data).catch(() => undefined);
  }
}
