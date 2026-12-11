# Commands

Every command works with the `!` prefix **and** as a `/slash` command (with autocomplete). For `!` commands, members can be given as a **mention**, **ID**, **username** or **display name** (`!cards Lucky Player` works).

**Where commands work.** Team and moderators can use every command anywhere.

| Commands | Where (members) | Who sees the answer |
|---|---|---|
| `cards`, `cards-table`, `cards-alltime`, `profile`, `hall-of-fame` | 🃏│cards only | Everyone in the channel |
| Arcade games | 🎰│arcade only (staff too) | Everyone in the channel |
| `card-list`, `cards-rules`, `help`, `plays` | Anywhere | Only the member (Team/mods can show `cards-rules` to everyone) |
| `register`, `unregister` | Anywhere | Only the member |

**"Only the member" with `!`.** Discord can only hide answers to `/` commands. For a `!` command, the bot sends the answer by **DM**, deletes the command message and leaves a short note that disappears after 8 seconds. If the member's DMs are closed, the answer is shown in the channel and deleted after a minute, with a hint to use the `/` command.

## Everyone

### `!cards [user]`
Shows the collection as an image:

- 52 cards in 4 suit rows; owned cards in colour, missing ones faded.
- `×N` badges on duplicates.
- The **top 3 poker hands** (gold glow on the best).
- Per-suit progress.

Works only in **🃏│cards** (Team and moderators can use it anywhere).

```
!cards
!cards @Ana
!cards ana_99
/cards user:@Ana
```

### `!cards-table` (aliases `!leaderboard`, `!top`)
🃏│cards only. Season top 20. Order:

1. **Best poker hand** (Royal Flush > Straight Flush > … > High Card, kickers count)
2. **Number of different cards**
3. **Who reached it first**

Each row shows the exact date and time (with seconds) in the viewer's time zone. Members need **at least 5 cards** to appear. **Staff are not ranked** (here, in `!cards-alltime` and in the Hall of Fame).

### `!cards-alltime [cards|variety|interactions]` (alias `!alltime`)
🃏│cards only. All-time top 20. **Never reset**, not even by `!reset-cards`. Every row shows all three numbers; the argument picks the sort:

- `cards` (default): total cards ever received, duplicates included.
- `variety`: different cards ever owned (x/52).
- `interactions`: qualifying messages + reactions received + drops claimed + memes approved + suggestions approved + games played.

### `!profile [user]`
🃏│cards only. Current season (cards, best hand), all-time breakdown, points towards the next ♥/♦/♠ card, casino plays left, and past Hall of Fame placements.

### `!hall-of-fame [season]` (alias `!hof`)
🃏│cards only. Without a number: the top 3 of the latest finished seasons. With a number: that season's full top 20.

### `!cards-rules` · `/cards-rules [show:me|everyone]`
How to earn cards. Works anywhere; **only the member sees it**. Team and moderators can add `everyone` (`!cards-rules everyone`, `/cards-rules show:everyone`) to post it for the whole channel. The text comes from `config/cards-rules.md` with live numbers from `game.yml`, or the moderators' custom version.

### `!card-list`
Works anywhere; only the member sees it. The numbering table: ♠ 1–13, ♥ 14–26, ♦ 27–39, ♣ 40–52 (A, 2 … 10, J, Q, K).

### `/register` · `!register <email>` · `/unregister`
Registers **the email of the member's Flush.io account**, so rewards (giveaways, events, card game) can be credited to that account. Gives the **Player** role, which unlocks no channels. Registering again replaces the email.

- **Best:** the **Register my email** button in **🎁│rewards-signup**, or `/register`, which opens a private form.
- `!register me@mail.com`: the bot **deletes the message immediately** and confirms by DM.
- `/unregister`: deletes the email and removes the role.
- 📋│mod-log (staff only) shows the email on every registration and email change (old → new), so the team can credit rewards.


### Support
Discord tickets are switched off: members use the messenger in the [Help Centre](https://help.flush.io/). See [server-setup.md](server-setup.md#support).

### Arcade (**🎰│arcade** only, ♠ spades, "play money")

| Command | Win | Reward |
|---|---|---|
| `!roulette red\|black\|odd\|even\|low\|high` | 48.6% | 1 ♠ pt |
| `!roulette 0-36` | 2.7% | **full ♠ card** |
| `!slots` | pair 41.7% · triple 2.3% · 🦊🦊🦊 0.46% | 1 pt · 2 pts · full card |
| `!blackjack` (buttons Hit/Stand) | ≈ 43% · natural ≈ 4.8% | 1 pt · 2 pts |
| `!rps rock\|paper\|scissors` | 33% (ties are free) | 1 pt |
| `!coinflip heads\|tails` | 50% | 1 pt |
| `!highcard` | 50% vs the bot | 1 pt |
| `!highcard @user` | duel: the other member accepts; both use a play | 1 pt to the winner |
| `!plays` (or `!arcade`) | Plays left today and ♠ points | |

Defaults: 5 plays per day, 4 points = 1 spade, max 1 spade per day.

### `!help`
Works anywhere; only the member sees it, for every role. Lists the commands you can use (moderators also see moderator commands).

## Moderators

| Command | Example | Notes |
|---|---|---|
| `!give-card <user> [card]` | `!give-card @Ana` · `!give-card @Ana 34` · `!give-card @Ana Q♥` · `!give-card @Ana 10d` | No card = random. Logged in 📋│mod-log |
| `!drop-card [card]` | `!drop-card` · `!drop-card AS` | Drops in the current channel; first 🃏 reaction wins; expires after 10 min |
| `/export-players [separator]` | `/export-players separator:semicolon` | CSV: discord_id, username, display_name, email, registered_at, season cards, best hand, all-time cards. `!export-players` only works inside 📋│mod-log. Use `semicolon` for Excel in Portuguese/Spanish/French/German |
| `!reset-cards` | | **Ends the season for everyone**: saves the top 20 (staff excluded) to the Hall of Fame, clears every collection, starts Season N+1. Shows a warning with a **Confirm** button only you can press (60 s) |
| `!reset-cards <user>` | `!reset-cards @Ana` | Clears only that member's season collection (no new season) |
| `!economy-stats [days]` | `!economy-stats 30` | Median/p90 daily ♥ points and suggested thresholds |
| `/cards-rules-edit` | | Opens an editor prefilled with the current text. `!cards-rules-edit <text>` also works. Placeholders like `{hearts.pointsPerCard}` are filled automatically. The pinned copy in 🃏│cards updates too |
| `!cards-rules-reset` | | Back to `config/cards-rules.md` (pinned copy too) |

**Approving memes, suggestions and bug reports (no command):**

- A staff member (Moderator, Team, Founder or Community Manager) reacts **♦️** on a message in **😂│memes** → the author gets ♦ points.
- A staff member (Moderator, Team, Founder or Community Manager) reacts **♣️** on a post in the **💡│suggestions** or **🐞│bug-reports** forum → the author gets a ♣ card right away.
- **Staff pick:** in 💬│general, 🏆│big-wins, 🎉│giveaways-and-events and the 🔊│lounge voice chat (`staffPicks.channels`), a staff member reacts **♣️** → the author gets a ♣ card, or **♦️** → 1 ♦ point like an approved meme. Once per post, within each suit's limits. Staff never receive picks.
- Then set the forum tag (e.g. *Planned*, *Confirmed*, *Fixed*) so everyone sees what happened.
- If a meme approval unlocks no card yet, the bot adds its own ♦️ to confirm the points. It reacts ⏳ when a card was earned but the daily/weekly limit holds it (one card per suit waits and is paid automatically at 00:00 UTC), and 🔥 when a meme earns viral points.

## Staff: community stats

Moderator, Team, Founder, Community Manager and admins. `/slash` answers are only visible to you; `!` versions only work in 📋│mod-log or 🔒│team-chat. What each number means: [community-stats.md](community-stats.md).

| Command | Example | What it does |
|---|---|---|
| `/community-stats [days]` (`!cstats`) | `!cstats 30` | Members, joins/leaves, active members, messages, reactions, games, voice and Stage minutes, retention (next day, 7-day, 30-day, by invite), busiest days/hours/channels, most active members, Stage events. Default 7 days |
| `/member-stats @user [days]` (`!mstats`) | `!mstats @Ana 30` | One member: join date and invite, last active, came back in week 2, messages, reactions given/received, games, voice and Stage (speaking/listening), busiest hours, latest sessions with times. Default 30 days |
| `/top-active <type> [days]` | `!top-active voice 7` | Top 10 by `messages`, `reactions-given`, `reactions-received`, `commands`, `voice`, `stage` or `active-days` |
| `/voice-log [days] [@user]` | `!voice-log 7 @Ana` | Latest voice and Stage sessions with date, start → end, minutes and speaking time |
| `/stage-events [days]` | `!stage-events 30` | Each Stage: topic, start/end, people, peak at once, speakers, average stay |
| `/stats-export [days] [comma\|semicolon]` | `/stats-export days:30` | CSV files: members, voice sessions, hourly activity, Stage events |

The **weekly report** is posted automatically every Monday at 10:00 UTC in 📋│mod-log (`stats.weeklyReport` in `game.yml`).

## Admins

| Command | Notes |
|---|---|
| `/setup-server [lock:yes\|no]` | Builds roles, channels, forums, permissions and panels from `config/server-layout.yml`. Safe to run again. See [server-setup.md](server-setup.md) |
| `/post-text name:<welcome\|rules\|responsible-gaming> [version:<bot-on\|bot-off>]` | Posts a text from `config/texts/<name>.md` (bot-on, default) or `config/texts/bot-off/<name>.md` (bot-off: for when the bot is not running) in its channel. Run it again after editing the file or to switch version: the message is edited in place. See [server-texts.md](server-texts.md) |

`!reset-cards` can be limited to admins with `reset.adminOnly: true` in `game.yml`.
