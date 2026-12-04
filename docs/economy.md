# Card economy and the math behind it

Every number below is in `config/game.yml`; restart the bot after changing it. `!economy-stats` shows real activity data to tune them.

## Two rules that shape everything

**1. Suit rewards give missing cards first.**

If rewards were fully random, collecting all 13 cards of a suit would take on average
13 × (1 + 1/2 + … + 1/13) = 13 × H₁₃ ≈ **41 rewards**: the *coupon collector problem*. The last few cards would take forever and players get frustrated.

So ♥ ♦ ♣ ♠ rewards always pick a card **you don't have yet** in that suit (while any remain). Completing a suit = exactly **13 rewards**. **Drops stay fully random**, so duplicates still happen; they are kept (`×2` badge) for future trading.

**2. Caps hold points instead of wasting them.**

When a daily/weekly cap is reached, your balance stays at one card's worth and is paid on the next day/week. Nothing is lost, but nobody can grind 10 cards in one night.

## 🎁 Drops (any suit)

| Setting | Default | Meaning |
|---|---|---|
| `drops.channels` | `[general]` | Where auto-drops happen |
| `minMessagesBetweenDrops` | 25 | Messages in the channel since the last drop |
| `cooldownMinutes` | 20 | Minimum time between drops |
| `chancePerMessage` | 0.15 | Chance per message once the above are met |
| `maxDropsPerHour` | 2 | Hard limit per channel |
| `expireMinutes` | 10 | Unclaimed drops expire |

After 25 messages and 20 minutes, a drop comes on average within 1/0.15 ≈ **7 more messages**. A busy channel (≈ 150 messages/hour) gets about **2 drops per hour** (the cap); a quiet channel gets them only when people talk.

## ♥ Hearts: chat activity

A **qualifying message** must:

- have ≥ 20 letters **and** ≥ 4 words (links, mentions and emoji don't count)
- not repeat one of your last 20 counted messages (case and punctuation are ignored)
- come ≥ 45 s after your last counted message (no spam bursts)

Points:

- Qualifying message = **1 pt**.
- Reaction **received** from another verified member = **0.5 pt** (max 3 per message, messages up to 7 days old).
- Reaction **given** to another verified member's message = **0.25 pt** per reaction:
  - everyone can earn it, on any post: there is no limit on how many members are paid for reacting to the same post;
  - each member is paid for their first **2 reactions per post** (two different emoji; removing and re-adding the same emoji pays once);
  - only on messages **under 48 hours old**, in the ♥ channels, never on your own messages;
  - at most **2 pts per day** (8 paid reactions), about 7% of one ♥ card. This daily cap is what keeps it from being farmed.

  It gives quiet members a way to take part while the server is small. Turn it down or off with `pointsPerReactionGiven` (0 = off).

**`pointsPerCard: 30`, `maxCardsPerDay: 2`**

How to choose `pointsPerCard` (T):

```
days to finish the ♥ suit ≈ 13 × T ÷ (points per day)
```

| Member type | Points/day | Hearts/day (T=30) | Full ♥ suit |
|---|---|---|---|
| Very active (≈ 40 msgs + reactions) | ~50 | 1.7 (cap 2) | ~8 days |
| Active (≈ 25 msgs) | ~30 | 1 | ~13 days |
| Casual (≈ 8 msgs) | ~8 | 0.27 | ~7 weeks |

**Rule of thumb: T ≈ median daily points of active members**, which gives about 1 heart per active day. `!economy-stats` computes the median and p90 for you and suggests a value. Start with 30, check after two weeks, adjust.

## ♦ Diamonds: memes

Two independent ways to earn ♦ points on a meme in `#memes`:

- **Approval:** a staff member (Moderator, Team, Founder or Community Manager) reacts **♦️** → **1 pt** to the author, once per message no matter how many staff react.
- **Viral tiers (`viralTiers: [5, 10]`):** when **5** distinct members have reacted → **+1 pt**; at **10** → **+1 pt** more. Each tier pays once.

They don't depend on each other, and the order doesn't matter: a meme posted while the team is offline can go viral first and be approved later (or never). A meme with an approval and 10+ reactors earns **1 + 1 + 1 = 3 pts = a whole ♦ card**.

**Distinct members** means different people: one person with five emoji counts once. Only **verified** members count, never the author or bots. A staff member's ♦️ approval is not counted as a like (a regular member who reacts ♦️ is). Reactions count for 7 days after the meme is posted. When a tier pays but no card is unlocked yet, the bot reacts 🔥 on the meme. In every suit, ⏳ means a card was earned but a daily/weekly limit holds it: one card per suit waits and is paid **automatically** when the limit resets (see [Held cards](#held-cards)). When a staff member approves a meme and no card is unlocked yet, the bot adds its own ♦️ to confirm the points were counted. Both emoji are explained in `!cards-rules`.

- **`pointsPerCard: 3`, `maxCardsPerDay: 1`** (memes and ♦ staff picks together)

So about **3 approved memes = 1 diamond**, or one approved meme that really goes viral. The full ♦ suit ≈ 13 viral memes or ≈ 39 plain approvals (≈ 2–3 months at 3–4 good memes a week).

Want it faster? Set `pointsPerCard: 2`. As the server grows, raise the tiers (e.g. `[10, 25]`) so "viral" keeps meaning something.

## ♣ Clubs: suggestions and bug reports

- A staff member (Moderator, Team, Founder or Community Manager) reacts **♣️** on a post in the **💡│suggestions** or **🐞│bug-reports** forum → **a ♣ card right away**. A bug found is worth as much as a good idea.
- Each post pays once. Reacting on a reply inside a post also works, e.g. a member who added the steps to reproduce a bug.
- `maxCardsPerWeek: 3` (suggestions, bug reports and ♣ staff picks together): one more approval waits (⏳) and is paid automatically on Monday 00:00 UTC; approvals beyond that one are lost (the post still counts as paid).

The full ♣ suit takes ≥ 5 weeks for a very helpful member, which encourages quality over quantity.

## ⭐ Staff picks: great posts in community channels

- Only in the **public community channels** in `staffPicks.channels`: 💬│general, 🏆│big-wins, 🎉│giveaways-and-events and **🔊│lounge** (the voice channel's text chat, for questions and answers during live sessions). VIP, creator and staff areas are left out on purpose, the same as for ♥.
- Voice is rewarded through its **text chat** only: a pick is a reaction on a written message, so talking itself can't be picked. A new public voice or stage channel must be added to `staffPicks.channels` (and `hearts.channels`) to count.
- **The same reaction is worth the same everywhere:**
  - **♣️** on a helpful post → **one ♣ card** (like an approved suggestion or bug report).
  - **♦️** on a fun post → **1 ♦ pt** (`diamonds.pointsPerApproval`, like an approved meme). If no card is unlocked yet, the bot adds its own ♦️ to confirm the point.
  
  A whole ♦ card per pick would be worth three times a meme approval: members would post memes in general, and the ♦ suit (meant to be the slowest, 2–3 months) could be finished in two weeks.
- One pick per post, whichever staff member or emoji comes first. No self-picks, no bot posts, and **staff never receive picks**.
- In the suit channels the usual rules apply. A ♣️ in memes or ♦️ in the forums does nothing.
- A pick counts towards **that suit's limits**: ♦ picks share `diamonds.maxCardsPerDay` (1) with memes; ♣ picks share `clubs.maxCardsPerWeek` (3) with suggestions and bug reports. Over a limit the bot reacts ⏳: one card per suit waits and is paid automatically at the reset; anything beyond that is lost (the post still counts as paid).

## Held cards

When a member earns a card while a daily or weekly limit is reached, the bot reacts ⏳ (or says so in the game reply).

- **At most one card per suit waits.** Points beyond one card's worth are not kept, so nobody can stockpile: 5 ♣ approvals in one week = 3 cards that week, 1 waiting, 1 lost.
- The waiting card is paid **automatically** at **00:00** in `timezone` (UTC): the next day for daily limits, Monday for ♣'s weekly limit. It is announced like any other reward; the member does not have to earn anything else.
- The bot also checks once when it starts, in case it was offline at midnight.
- A member who left the server keeps their waiting card; it is paid if they come back.

## Staff and the leaderboards

Staff (Moderator, Team, Founder, Community Manager, or anyone with Administrator or Manage Server) can collect cards like everyone else, but they are **not ranked**: they are left off `!cards-table`, `!cards-alltime` and the Hall of Fame saved by `!reset-cards`. The check uses their roles at that moment, so someone who leaves the team appears again. They also never receive staff picks.

## ♠ Spades: arcade mini-games

- **`playsPerDay: 5`** (all games together), **`pointsPerCard: 4`**, **`maxCardsPerDay: 1`**

Expected points per play are about the same in every game, so no game is "the best one":

| Game | Expected pts / play |
|---|---|
| Roulette colour / odd-even / low-high | 18/37 × 1 ≈ 0.49 |
| Roulette single number | 1/37 × 4 ≈ 0.11 (high risk, high reward) |
| Slots | 0.417 × 1 + 0.023 × 2 + 0.0046 × 4 ≈ 0.48 |
| Blackjack | ≈ 0.43 × 1 + 0.048 × 1 extra ≈ 0.47 |
| Coin flip / high card | 0.5 |
| Rock-paper-scissors | 0.33 per round, ties replayed for free → ≈ 0.5 per counted play |

≈ 0.5 × 5 plays = **2.5 pts/day** → 1 spade every **~1.6 days** → full ♠ suit in **~3 weeks** of daily play.

**"Play money" only.** Nothing can be bought, sold or cashed out. That keeps the server within Discord's rules: real-money play happens only on Flush.io. Don't add paid chips. Rewards for winners (giveaways, events) are credited outside Discord, to the Flush.io account of the registered email.

## Summary at default settings

| Suit | Source | Rewards needed | Typical time to full suit |
|---|---|---|---|
| ♥ | Chat | 13 × 30 pts | 2 weeks (active member) |
| ♦ | Memes | 13 × 3 pts (approval + viral tiers) | 2–3 months |
| ♣ | Suggestions | 13 approvals | ≥ 5 weeks |
| ♠ | Casino | 13 × 4 pts | ~3 weeks |
| any | Drops | luck and speed | — |

The full 52 takes a dedicated member **2–3 months**, which fits a season length of 2–3 months before `!reset-cards`.
