import { UserError, type Command } from '../bot/commands.js';
import { resolveTextChannel } from '../bot/resolve.js';
import { game } from '../config/game.js';
import { emailModal, maskEmail, registerEmail, unregister, consentText } from '../members/registration.js';

export const registerCommand: Command = {
  name: 'register',
  description: 'Register the email of your casino account to receive rewards (Player role)',
  usage: '/register  (or the button in the rewards sign-up channel)',
  category: 'player',
  options: [{ name: 'email', description: 'Your email address', type: 'string' }],
  async run(ctx) {
    const raw = ctx.str('email');

    if (ctx.isSlash) {
      if (!raw) {
        await ctx.interaction!.showModal(emailModal());
        return;
      }
      const email = await registerEmail(ctx.member, raw);
      await ctx.reply(`✅ You are registered as a **Player** with \`${maskEmail(email)}\`.\n-# ${consentText()}`, {
        ephemeral: true,
      });
      return;
    }

    // Prefix: delete the message immediately so the email does not stay in the channel.
    await ctx.message?.delete().catch(() => undefined);
    if (!raw) {
      const rules = resolveTextChannel(ctx.guild, game().channels.registration);
      await ctx.channel.send(
        `${ctx.member}, use the **Register my email** button in ${rules ?? '#rewards-signup'} or \`/register\`.`,
      );
      return;
    }
    try {
      const email = await registerEmail(ctx.member, raw);
      await ctx.member
        .send(`✅ You are registered as a **Player** in **${ctx.guild.name}** with \`${maskEmail(email)}\`.\n${consentText()}`)
        .catch(() => undefined);
      const note = await ctx.channel.send(
        `✅ ${ctx.member} is now a **Player**! (your message was deleted to keep your email private)`,
      );
      setTimeout(() => note.delete().catch(() => undefined), 15_000);
    } catch (err) {
      const text = err instanceof UserError ? err.message : 'Registration failed.';
      const note = await ctx.channel.send(`⚠️ ${ctx.member} ${text} Your message was deleted.`);
      setTimeout(() => note.delete().catch(() => undefined), 15_000);
    }
  },
};

export const unregisterCommand: Command = {
  name: 'unregister',
  description: 'Delete your email and remove the Player role',
  category: 'player',
  async run(ctx) {
    const done = await unregister(ctx.member);
    await ctx.reply(done ? '🗑️ Your email was deleted and the Player role removed.' : 'You were not registered.', {
      ephemeral: true,
    });
  },
};
