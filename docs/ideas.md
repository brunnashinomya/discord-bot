# Ideas for a casino Discord server

A backlog. Each item notes how it would fit the current code.

## More card mechanics

- **`/daily` check-in with streaks.** One point per day in a suit of your choice; a 7-day streak gives a bonus card. Use `PointLedger` + a `DailyCheckin` table.
- **`/trade @user`.** Swap duplicates with two-sided confirmation buttons (both must press within 60 s). Duplicates already exist (`CardOwnership.count`).
- **Duplicate shop.** Burn 3 duplicates for 1 random missing card. Gives duplicates a purpose.
- **Golden Joker.** A rare drop (e.g. 1 in 200) that works as a wildcard in poker hands, or simply as a trophy.
- **Happy hour.** Moderators schedule double drop chance or double points for an hour (`/happy-hour 60`).
- **Bounties.** "First to complete ♥ this week wins a role." Checked inside `grantCard`.
- **Automatic seasons.** Run `!reset-cards` automatically on the 1st of each month (node-cron) with a countdown announcement.

## Poker events

- **Hold'em night.** The bot deals 5 community cards in a channel; each player's best hand uses their collection plus the board. Winner gets a role or card. Reuses `bestHands()`.
- **Weekly best-hand tournament.** Snapshot of `!cards-table` every Sunday; top 3 get a badge.
- **Five-card draw duel** (`/duel @user`): each gets 5 random cards, can swap up to 3 once, best hand wins.
- **Guess the hand quiz.** The bot shows 5 cards; first correct answer ("full house") wins a point.

## More mini-games (♠, same expected value ≈ 0.5 pt/play)

- **Hi-Lo streak.** Guess if the next card is higher or lower; cash out anytime.
- **Crash.** A multiplier rises; press "Cash out" before it crashes (buttons + edits).
- **Dice / Craps lite.** Over/under 7.
- **Horse race.** Pick 1 of 5 horses, animated by editing the message.
- **Baccarat.** Player / Banker / Tie.
- **Scratch card.** Spoiler-tagged emoji grid (`||🍒||`), reveal three matches.
- **Lottery.** Weekly draw; tickets bought with duplicates.
- **Bingo night.** Live event in voice + text.

## Community and engagement

- **Achievement roles:**
  - "Royal Flush Holder"
  - "Full Suit ♥" (one per suit)
  - "52/52 Master"
  - "Season N Champion"
  - Given automatically after `grantCard`.
- **Profile card image.** A canvas render of `/profile` with avatar, badges and best hand.
- **Casino trivia** (odds, poker history, famous hands) with a daily question.
- **Giveaways** for Players only (the email export makes prize contact possible).
- **Event calendar and reminders** (Discord scheduled events + pings).
- **Level system** from interactions (all-time `interactions` already counts them).
- **Welcome flow** with server rules quiz before verification.

## Moderation and safety

- **Anti-raid alert.** If more than N members join in a minute, post in 📋│mod-log and optionally turn on Discord's raid protection.
- **Account age gate.** Auto-kick accounts younger than X days (configurable), or require Captcha.bot's stricter mode.
- **18+ age gate role** if the server's theme requires it.
- **Responsible gaming:**
  - `/self-pause 7d` blocks your arcade commands and hides giveaways for a period
  - daily limits (already in place)
- **Audit command.** `!card-history @user` lists `CardEvent` rows for disputes.

## Data and operations

- **Email verification.** Send a 6-digit code by email (SMTP / Resend / SES) before giving the Player role, to confirm the address is real.
- **Connect Discord (OAuth / Linked Roles).** When Flush.io can link accounts, Player becomes a real account link: VIP synced from the loyalty tier, rewards paid straight to the account, self-exclusion carried over to Discord.
- **Scheduled CSV export.** Weekly to a private channel or the company's storage.
- **Web dashboard.** Read-only leaderboard page (Express is already in the project).
- **Metrics.** Prometheus endpoint with drops/hour, active players, cards per suit.
