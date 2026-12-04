import { Client, Events, GatewayIntentBits, Partials, REST, Routes, type Message } from 'discord.js';
import { onReactionForDrops, onMessageForDrops, resumeDrops } from '../cards/drops.js';
import { ALL_COMMANDS, commandMap, registerAllComponentHandlers } from '../commands/index.js';
import { env } from '../config/env.js';
import { onReactionForApprovals } from '../economy/approvals.js';
import { startHeldCardsPayout } from '../economy/heldCards.js';
import { onMessageForHearts, onReactionForHearts } from '../economy/hearts.js';
import { syncAlphaTesters } from '../members/alphaTester.js';
import { refreshPinnedRules } from '../cards/rulesPanel.js';
import { onReactionForMemeViral } from '../economy/memeViral.js';
import { logger } from '../util/logger.js';
import { onMemberJoin, onMemberUpdate } from '../verification/onVerified.js';
import { buildSlashJson, dispatchComponent, handlePrefixMessage, handleSlash } from './commands.js';

/** Registers slash commands for one guild (updates instantly, unlike global commands). */
export async function registerSlashCommands(token: string, clientId: string, guildId: string): Promise<number> {
  const body = ALL_COMMANDS.map(buildSlashJson);
  await new REST().setToken(token).put(Routes.applicationGuildCommands(clientId, guildId), { body });
  return body.length;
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
      logger.info(`Ready in ${guild.name} (${guild.memberCount} members)`);
    }),
  );

  client.on(
    Events.MessageCreate,
    safe('messageCreate', async (message: Message) => {
      if (message.author.bot || !message.inGuild() || !inGuild(message.guildId)) return;
      if (await handlePrefixMessage(message, commands)) return;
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
      if (interaction.isChatInputCommand()) await handleSlash(interaction, commands);
      else if ((interaction.isButton() || interaction.isModalSubmit()) && interaction.inCachedGuild()) {
        await dispatchComponent(interaction);
      }
    }),
  );

  client.on(
    Events.GuildMemberAdd,
    safe('guildMemberAdd', async (member) => {
      if (inGuild(member.guild.id)) await onMemberJoin(member);
    }),
  );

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
