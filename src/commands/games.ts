import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
  type GuildMember,
  type GuildTextBasedChannel,
  type Message,
} from 'discord.js';
import { onComponent, UserError, type Command } from '../bot/commands.js';
import { card } from '../cards/deck.js';
import { game } from '../config/game.js';
import { balances } from '../economy/ledger.js';
import {
  COIN,
  RPS,
  RPS_EMOJI,
  SLOT_SYMBOLS,
  blackjackHit,
  blackjackReward,
  blackjackStand,
  handTotal,
  newBlackjack,
  parseRouletteBet,
  playCoinflip,
  playHighCard,
  playRoulette,
  playRps,
  playSlots,
  type BlackjackState,
  type CoinSide,
  type RouletteBet,
  type RpsChoice,
} from '../games/logic.js';
import { assertArcadeChannel, consumePlay, playsLeft, refundPlay, rewardLine, rewardSpades } from '../games/service.js';
import { renderBlackjack, renderCoin, renderHighCard, renderRoulette, renderSlots, type Tone } from '../render/gameImages.js';
import { logger } from '../util/logger.js';

const GREEN = 0x57f287;
const RED = 0xed4245;
const GREY = 0x4f545c;
const GOLD = 0xf2c14e;

const TONE_COLOR: Record<Tone, number> = { win: GREEN, lose: RED, push: GREY, gold: GOLD, info: GOLD };

/** Shared look for every game result: player as author, image, odds in the footer. */
function gameEmbed(member: GuildMember, title: string, tone: Tone, description: string, footer: string, image?: string) {
  const e = new EmbedBuilder()
    .setColor(TONE_COLOR[tone])
    .setAuthor({ name: member.displayName, iconURL: member.displayAvatarURL({ size: 64 }) })
    .setTitle(title)
    .setDescription(description)
    .setFooter({ text: footer });
  if (image) e.setImage(`attachment://${image}`);
  return e;
}

const attach = (png: Buffer, name: string) => new AttachmentBuilder(png, { name });
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const relTime = (ms: number) => `<t:${Math.floor(ms / 1000)}:R>`;

// ---------------------------------------------------------------- Roulette

const betLabel = (bet: RouletteBet) => (typeof bet === 'number' ? `#${bet}` : cap(bet));

function rouletteTraits(n: number, color: string): string {
  if (n === 0) return 'Green · Zero';
  return `${cap(color)} · ${n % 2 ? 'Odd' : 'Even'} · ${n <= 18 ? 'Low' : 'High'}`;
}

export const rouletteCommand: Command = {
  name: 'roulette',
  description: 'Bet on red/black/odd/even/low/high (1 pt) or a number 0–36 (jackpot)',
  usage: '!roulette <red|black|odd|even|low|high|0-36>',
  category: 'casino',
  options: [{ name: 'bet', description: 'red, black, odd, even, low (1-18), high (19-36) or a number 0–36', type: 'string', required: true }],
  async run(ctx) {
    assertArcadeChannel(ctx.channel);
    const bet = parseRouletteBet(ctx.str('bet') ?? '');
    if (bet === null) throw new UserError('Bet on `red`, `black`, `odd`, `even`, `low`, `high` or a number `0`–`36`.');
    const left = await consumePlay(ctx.member);
    const r = playRoulette(bet);
    const dot = { green: '🟢', red: '🔴', black: '⚫' }[r.color];
    const res = r.win ? await rewardSpades(ctx.member, r.reward, ctx.channel) : null;
    const png = renderRoulette({ n: r.n, color: r.color, bet: betLabel(bet), win: r.win, traits: rouletteTraits(r.n, r.color) });
    await ctx.reply({
      embeds: [
        gameEmbed(
          ctx.member,
          `🎡 Roulette · ${dot} ${r.n}`,
          r.win ? (r.reward.instant ? 'gold' : 'win') : 'lose',
          `${r.win ? '**You win!** 🎉' : 'The ball landed elsewhere.'}\n${rewardLine(r.reward, res, left)}`,
          `Your bet: ${betLabel(bet)} · Win chance ${r.odds}`,
          'roulette.png',
        ),
      ],
      files: [attach(png, 'roulette.png')],
    });
  },
};

// ---------------------------------------------------------------- Rock paper scissors

export const rpsCommand: Command = {
  name: 'rps',
  description: 'Rock, paper, scissors against the bot (ties are free)',
  category: 'casino',
  options: [{ name: 'choice', description: 'rock, paper or scissors', type: 'string', required: true, choices: RPS }],
  async run(ctx) {
    assertArcadeChannel(ctx.channel);
    const choice = ctx.str('choice') as RpsChoice;
    const left = await consumePlay(ctx.member);
    const r = playRps(choice);
    if (r.outcome === 'tie') await refundPlay(ctx.member.id);
    const res = r.outcome === 'win' ? await rewardSpades(ctx.member, r.reward, ctx.channel) : null;
    const text = { win: '**You win!** 🎉', lose: '**The bot wins.**', tie: "**Tie!** This play doesn't count, go again." }[r.outcome];
    const tone: Tone = r.outcome === 'win' ? 'win' : r.outcome === 'tie' ? 'push' : 'lose';
    await ctx.reply({
      embeds: [
        gameEmbed(
          ctx.member,
          '✊ Rock · Paper · Scissors',
          tone,
          [
            `# ${RPS_EMOJI[choice]}  ⚔️  ${RPS_EMOJI[r.bot]}`,
            `-# You: ${cap(choice)}  ·  Bot: ${cap(r.bot)}`,
            text,
            rewardLine(r.reward, res, r.outcome === 'tie' ? left + 1 : left),
          ].join('\n'),
          'Win chance 1/3 · ties are replayed for free',
        ),
      ],
    });
  },
};

// ---------------------------------------------------------------- Coin flip

export const coinflipCommand: Command = {
  name: 'coinflip',
  aliases: ['flip'],
  description: 'Call heads or tails',
  category: 'casino',
  options: [{ name: 'side', description: 'heads or tails', type: 'string', required: true, choices: COIN }],
  async run(ctx) {
    assertArcadeChannel(ctx.channel);
    const call = ctx.str('side') as CoinSide;
    const left = await consumePlay(ctx.member);
    const r = playCoinflip(call);
    const res = r.win ? await rewardSpades(ctx.member, r.reward, ctx.channel) : null;
    await ctx.reply({
      embeds: [
        gameEmbed(
          ctx.member,
          `🪙 Coin flip · ${cap(r.side)}`,
          r.win ? 'win' : 'lose',
          `${r.win ? '**You called it!** 🎉' : 'Not this time.'}\n${rewardLine(r.reward, res, left)}`,
          'Win chance 50%',
          'coin.png',
        ),
      ],
      files: [attach(renderCoin({ side: r.side, call, win: r.win }), 'coin.png')],
    });
  },
};

// ---------------------------------------------------------------- Slots

export const slotsCommand: Command = {
  name: 'slots',
  description: 'Spin the slot machine: pair 1 pt, triple 2 pts, ♠️♠️♠️ jackpot',
  category: 'casino',
  async run(ctx) {
    assertArcadeChannel(ctx.channel);
    const left = await consumePlay(ctx.member);
    const r = playSlots();
    const res = r.reward.points > 0 || r.reward.instant ? await rewardSpades(ctx.member, r.reward, ctx.channel) : null;
    const text = { jackpot: '💥 **JACKPOT!**', triple: '🎉 **Three of a kind!**', pair: '👍 **A pair!**', none: 'No match.' }[r.outcome];
    const tone: Tone = r.outcome === 'jackpot' ? 'gold' : r.outcome === 'none' ? 'lose' : 'win';
    await ctx.reply({
      embeds: [
        gameEmbed(
          ctx.member,
          `🎰 Slots · ${r.reels.join(' ')}`,
          tone,
          `${text}\n${rewardLine(r.reward, res, left)}`,
          'Pair 41.7% · Triple 2.3% · ♠♠♠ 0.46%',
          'slots.png',
        ),
      ],
      files: [attach(renderSlots({ reels: r.reels, symbols: SLOT_SYMBOLS, outcome: r.outcome }), 'slots.png')],
    });
  },
};

// ---------------------------------------------------------------- High card (vs bot or duel)

export const highcardCommand: Command = {
  name: 'highcard',
  description: 'Draw a card against the bot, or challenge a member to a duel',
  category: 'casino',
  options: [{ name: 'opponent', description: 'Challenge a member (both use a play)', type: 'user' }],
  async run(ctx) {
    assertArcadeChannel(ctx.channel);
    const opponent = ctx.user('opponent');
    if (opponent && opponent.id !== ctx.member.id) {
      if (opponent.user.bot) throw new UserError('Challenge a human! 🤖');
      if ((await playsLeft(ctx.member.id)) < 1) throw new UserError('You have no arcade plays left today.');
      const expires = Date.now() + 60_000;
      const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId(`hc:accept:${ctx.member.id}:${opponent.id}:${expires}`).setLabel('Accept duel').setEmoji('⚔️').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`hc:decline:${ctx.member.id}:${opponent.id}:${expires}`).setLabel('Decline').setStyle(ButtonStyle.Secondary),
      );
      await ctx.reply({
        content: `${opponent}`,
        allowedMentions: { users: [opponent.id] },
        embeds: [
          gameEmbed(
            ctx.member,
            '⚔️ High card duel!',
            'gold',
            `${ctx.member} challenges ${opponent}.\nHighest card wins **1 ♠ point**. Each player uses one play.\nExpires ${relTime(expires)}.`,
            'Ace is high · equal ranks are redrawn',
          ),
        ],
        components: [row],
      });
      return;
    }
    const left = await consumePlay(ctx.member);
    const r = playHighCard();
    const win = r.winner === 'a';
    const reward = { points: win ? 1 : 0, instant: false };
    const res = win ? await rewardSpades(ctx.member, reward, ctx.channel) : null;
    const png = renderHighCard({ nameA: ctx.member.displayName, nameB: 'Dealer', a: r.a, b: r.b, winner: r.winner });
    await ctx.reply({
      embeds: [
        gameEmbed(
          ctx.member,
          `🃏 High card · ${card(r.a).label} vs ${card(r.b).label}`,
          win ? 'win' : 'lose',
          `${win ? '**You win!** 🎉' : '**The dealer wins.**'}\n${rewardLine(reward, res, left)}`,
          'Win chance 50% · equal ranks are redrawn',
          'highcard.png',
        ),
      ],
      files: [attach(png, 'highcard.png')],
    });
  },
};

// ---------------------------------------------------------------- Blackjack (buttons)

interface BjSession {
  state: BlackjackState;
  member: GuildMember;
  channel: GuildTextBasedChannel;
  left: number;
  message: Message | null;
  timer: NodeJS.Timeout;
  deadline: number;
}
const bjSessions = new Map<string, BjSession>();
const BJ_TIMEOUT = 120_000;

function totalText(ids: number[]): string {
  const { total, soft } = handTotal(ids);
  if (total > 21) return `${total} BUST`;
  return soft && total < 21 ? `SOFT ${total}` : String(total);
}

function bjOutcome(state: BlackjackState): { banner: string; tone: Tone; text: string } | null {
  if (!state.done || !state.result) return null;
  const p = handTotal(state.player).total;
  const d = handTotal(state.dealer).total;
  switch (state.result) {
    case 'blackjack':
      return { banner: 'BLACKJACK!', tone: 'gold', text: '🂡 **Blackjack!** A natural 21.' };
    case 'win':
      return d > 21
        ? { banner: 'DEALER BUSTS', tone: 'win', text: `🎉 **Dealer busts with ${d}!** You win.` }
        : { banner: 'YOU WIN', tone: 'win', text: `🎉 **${p} beats ${d}.** You win!` };
    case 'push':
      return { banner: 'PUSH', tone: 'push', text: `🤝 **Push at ${p}.** Nobody wins.` };
    case 'lose':
      if (p > 21) return { banner: 'BUST', tone: 'lose', text: `💥 **Bust with ${p}.** Dealer wins.` };
      if (state.dealer.length === 2 && d === 21) return { banner: 'DEALER BLACKJACK', tone: 'lose', text: '💀 **Dealer has blackjack.**' };
      return { banner: 'DEALER WINS', tone: 'lose', text: `💀 **${d} beats ${p}.** Dealer wins.` };
  }
}

function bjView(s: BjSession, extra = '') {
  const { state } = s;
  const outcome = bjOutcome(state);
  const up = state.dealer[0] ?? 1;
  const png = renderBlackjack({
    playerName: s.member.displayName,
    player: state.player,
    dealer: state.dealer,
    hideHole: !state.done,
    playerTotal: totalText(state.player),
    dealerTotal: state.done ? totalText(state.dealer) : `${handTotal([up]).total} + ?`,
    banner: outcome ? { text: outcome.banner, tone: outcome.tone } : undefined,
  });
  const description = outcome
    ? [outcome.text, extra].filter(Boolean).join('\n')
    : `You have **${totalText(state.player).toLowerCase()}**, the dealer shows **${card(up).label}**.\n` +
      `Hit to draw a card or stand to hold. Auto-stand ${relTime(s.deadline)}.`;
  const embed = gameEmbed(
    s.member,
    '🂡 Blackjack',
    outcome?.tone ?? 'info',
    description,
    'Dealer stands on 17 · Win ≈ 43% · Blackjack ≈ 4.8%',
    'blackjack.png',
  );
  const components = state.done
    ? []
    : [
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder().setCustomId(`bj:hit:${s.member.id}`).setLabel('Hit').setEmoji('🃏').setStyle(ButtonStyle.Success),
          new ButtonBuilder().setCustomId(`bj:stand:${s.member.id}`).setLabel('Stand').setEmoji('✋').setStyle(ButtonStyle.Danger),
        ),
      ];
  return { embeds: [embed], components, files: [attach(png, 'blackjack.png')] };
}

/** Same view for message edits: replaces the old picture instead of adding a second one. */
const bjEdit = (s: BjSession, extra = '') => ({ ...bjView(s, extra), attachments: [] });

async function finishBlackjack(s: BjSession): Promise<string> {
  clearTimeout(s.timer);
  bjSessions.delete(s.member.id);
  const reward = blackjackReward(s.state.result);
  const res = reward.points > 0 ? await rewardSpades(s.member, reward, s.channel) : null;
  return rewardLine(reward, res, s.left);
}

export const blackjackCommand: Command = {
  name: 'blackjack',
  aliases: ['bj', '21'],
  description: 'Play blackjack against the dealer (Hit / Stand buttons)',
  category: 'casino',
  async run(ctx) {
    assertArcadeChannel(ctx.channel);
    if (bjSessions.has(ctx.member.id)) throw new UserError('Finish your current blackjack hand first.');
    const left = await consumePlay(ctx.member);
    const session: BjSession = {
      state: newBlackjack(),
      member: ctx.member,
      channel: ctx.channel,
      left,
      message: null,
      deadline: Date.now() + BJ_TIMEOUT,
      timer: setTimeout(() => {
        // Auto-stand when the player walks away.
        blackjackStand(session.state);
        finishBlackjack(session)
          .then((line) => session.message?.edit(bjEdit(session, `⌛ Time's up: auto-stand.\n${line}`)))
          .catch((err) => logger.warn({ err }, 'Blackjack timeout failed'));
      }, BJ_TIMEOUT),
    };
    if (session.state.done) {
      const line = await finishBlackjack(session);
      await ctx.reply(bjView(session, line));
      return;
    }
    bjSessions.set(ctx.member.id, session);
    session.message = await ctx.reply(bjView(session));
  },
};

export const playsCommand: Command = {
  name: 'plays',
  aliases: ['arcade', 'casino'],
  description: 'Your arcade plays left today and ♠ points',
  category: 'casino',
  async run(ctx) {
    const [left, bal] = await Promise.all([playsLeft(ctx.member.id), balances(ctx.member.id)]);
    const s = game().spades;
    await ctx.reply(
      `🎲 **${left}/${s.playsPerDay}** plays left today · ♠ **${bal.spades ?? 0}/${s.pointsPerCard}** points to your next spade (max ${s.maxCardsPerDay}/day).`,
      { private: true },
    );
  },
};

export function registerGameComponents(): void {
  onComponent('bj', async (interaction, [action, ownerId]) => {
    if (!interaction.isButton()) return;
    if (interaction.user.id !== ownerId) throw new UserError('This is not your hand. Start your own with `/blackjack`.');
    const s = bjSessions.get(ownerId);
    if (!s) {
      await interaction.update({ components: [] });
      return;
    }
    s.message = interaction.message;
    if (action === 'hit') blackjackHit(s.state);
    else blackjackStand(s.state);
    if (!s.state.done) {
      await interaction.update(bjEdit(s));
      return;
    }
    await interaction.deferUpdate();
    const line = await finishBlackjack(s);
    await interaction.editReply(bjEdit(s, line));
  });

  onComponent('hc', async (interaction, [action, challengerId, opponentId, expires]) => {
    if (!interaction.isButton()) return;
    if (interaction.user.id !== opponentId) {
      await interaction.reply({ content: 'Only the challenged member can answer.', flags: MessageFlags.Ephemeral });
      return;
    }
    if (action === 'decline' || Date.now() > Number(expires)) {
      await interaction.update({
        content: '',
        embeds: [new EmbedBuilder().setColor(GREY).setTitle(action === 'decline' ? '⚔️ Duel declined' : '⌛ Duel expired')],
        components: [],
      });
      return;
    }
    const guild = interaction.guild;
    const [challenger, opponent] = await Promise.all([guild.members.fetch(challengerId!), guild.members.fetch(opponentId!)]);
    if ((await playsLeft(challenger.id)) < 1) throw new UserError(`${challenger.displayName} has no plays left today.`);
    const oppLeft = await consumePlay(opponent);
    const chalLeft = await consumePlay(challenger).catch(async (err) => {
      await refundPlay(opponent.id);
      throw err;
    });
    const r = playHighCard();
    const winner = r.winner === 'a' ? challenger : opponent;
    const channel = interaction.channel!;
    const reward = { points: 1, instant: false };
    const res = await rewardSpades(winner, reward, channel);
    const png = renderHighCard({ nameA: challenger.displayName, nameB: opponent.displayName, a: r.a, b: r.b, winner: r.winner });
    await interaction.update({
      content: '',
      embeds: [
        gameEmbed(
          winner,
          `⚔️ Duel · ${card(r.a).label} vs ${card(r.b).label}`,
          'gold',
          `${challenger} drew **${card(r.a).name}**, ${opponent} drew **${card(r.b).name}**.\n🏆 ${winner} wins!\n` +
            rewardLine(reward, res, winner.id === challenger.id ? chalLeft : oppLeft),
          'Ace is high · equal ranks are redrawn',
          'duel.png',
        ),
      ],
      files: [attach(png, 'duel.png')],
      components: [],
    });
  });
}
