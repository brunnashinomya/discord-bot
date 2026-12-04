# Configuration

Two places:

- **`.env`:** secrets and deployment settings (never commit it). Start from `.env.example`.
- **`config/game.yml`:** gameplay (channels, roles, every number). Safe to commit. Restart the bot after editing (`docker compose restart bot`).

Both are validated at startup; a typo stops the bot with a message saying which key is wrong.

## `.env`

| Key | Required | Default | Meaning |
|---|---|---|---|
| `DISCORD_TOKEN` | ✅ | | Bot token |
| `DISCORD_CLIENT_ID` | ✅ | | Application ID |
| `DISCORD_GUILD_ID` | ✅ | | Your server's ID. The bot only works in this server |
| `DATABASE_URL` | | `file:./data/bot.db` | SQLite file or `postgresql://…` (see [database.md](database.md)) |
| `VERIFICATION_PROVIDER` | | `captchabot` | `external` (another bot such as Security), `captchabot`, `turnstile` or `both` |
| `PUBLIC_URL` | for turnstile | | Public base URL of the verification page, no trailing `/` |
| `WEB_PORT` | | `3000` | Port of the verification page |
| `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY` | for turnstile | | From Cloudflare → Turnstile |
| `AUTO_REGISTER_COMMANDS` | | `true` | Push slash commands to the server on startup |
| `GAME_CONFIG_PATH` | | `config/game.yml` | Alternate config file |
| `SERVER_LAYOUT_PATH` | | `config/server-layout.yml` | Server structure used by `/setup-server` |
| `LOG_LEVEL` | | `info` | `debug` for more detail |
| `NODE_ENV` | | `development` | `production` → JSON logs |
| `CLOUDFLARE_TUNNEL_TOKEN` | | | Only for `docker compose --profile tunnel` |

## `config/game.yml`

Channels and roles accept a **name** (as shown in Discord, without `#`) or an **ID**. Names are matched without case and emoji variation, and a name without its emoji also works if only one channel matches (`verify` finds `✅│verify`). IDs are safest if you rename channels often.

| Key | Default | Meaning |
|---|---|---|
| `prefix` | `!` | Prefix for text commands |
| `timezone` | `UTC` | When "a day" and "a week" start for caps ([IANA names](https://en.wikipedia.org/wiki/List_of_tz_database_time_zones)) |
| `brand.name` | `Flush.io` | Casino name used in the panels, consent text and tickets |
| `brand.websiteUrl` | `""` | Website where players message support (account, deposit, withdrawal); shown in tickets (empty = not shown) |
| `brand.helpCentreUrl` | `""` | Help Centre (guides) link shown in tickets (empty = not shown) |
| `channels.*` | `verify`, `welcome`, `registration`, `cards`, `arcade`, `memes`, `suggestions`, `bugReports`, `support`, `teamChat`, `modLog`, `hallOfFame` | Channel for each bot feature (see the comments in `game.yml`). `support: ""` switches support tickets off (the current setting) |
| `roles.*` | `verified`, `player`, `moderator`, `team`, `founder`, `communityManager`, `creator`, `vip`, `alphaTester` | Role names or IDs |
| `alphaTester.autoAssign` | `true` | Every verified member gets the Alpha Tester role. Set `false` at launch, then rename the role to OG in Discord and in `roles.alphaTester` |
| `roles.unverified` | `""` | Role a verification bot (Security) gives on join and removes after the captcha. When it is removed, the bot gives `verified`. Empty = not used |
| `announceRewardsIn` | `cards` | Where card rewards are announced: `cards` = every reward in the cards channel (a live feed), `same` = the channel where it was earned |
| `drops.*` | see [economy.md](economy.md#-drops-any-suit) | Automatic drops |
| `drops.claimEmoji` | 🃏 | Emoji to claim. Unicode or a custom emoji (`<:name:id>`) |
| `leaderboard.size` | 20 | Rows in the boards (max 25) |
| `leaderboard.minUniqueCards` | 5 | Cards needed to enter `!cards-table` (a hand needs 5) |
| `leaderboard.minAllTimeCards` | 5 | Cards needed to enter `!cards-alltime` (cards/variety) |
| `hearts.*` | see [economy.md](economy.md#-hearts-chat-activity) | Chat activity rewards. `channels: []` = all channels except `excludedChannels`. `pointsPerReactionGiven`, `maxReactionsGivenPerMessage`, `reactionGivenMaxAgeHours`, `maxReactionGivenPointsPerDay` control the reward for reacting to other posts |
| `diamonds.*` | see [economy.md](economy.md#-diamonds-memes) | Meme and ♦ staff-pick rewards (`approveEmoji` ♦️). `maxCardsPerDay` covers every ♦ card. `viralTiers` (e.g. `[5, 10]`) and `pointsPerViralTier` control the viral bonus, which works without an approval |
| `clubs.*` | see [economy.md](economy.md#-clubs-suggestions-and-bug-reports) | Suggestion and bug report rewards (`approveEmoji` ♣️) |
| `staffPicks.*` | see [economy.md](economy.md#-staff-picks-great-posts-in-community-channels) | Staff ♣️ = one ♣ card, ♦️ = a meme approval's ♦ points, within each suit's limits. `channels`: where picks work (general, big-wins, giveaways-and-events, lounge voice chat); `[]` = every channel except `excludedChannels` |
| `spades.*` | see [economy.md](economy.md#-spades-arcade-mini-games) | Arcade mini-games |
| `reset.adminOnly` | `false` | `true` = only Administrators can `!reset-cards` |
| `stats.enabled` | `true` | Community stats (see [community-stats.md](community-stats.md)). `false` = nothing recorded, no report |
| `stats.excludedChannels` | team-chat, mod-log | Messages in these channels are not counted |
| `stats.excludeStaff` | `true` | Leave staff out of the community numbers (`/member-stats` still works for them) |
| `stats.inviteLabels` | `{}` | Names for invite codes in the reports, e.g. `aB3dE9: "X bio"`; `vanity` = custom URL |
| `stats.weeklyReport.*` | `enabled: true`, `channel: ""`, `day: monday`, `hour: 10` | Weekly report: `channel: ""` = mod-log; `hour` in `timezone` |

**Brand images** live in `assets/brand/`: `flush-f-white.png` (the white Flush "F", transparent background) is used on the card backs, the roulette wheel and the tails side of the coin; `fox-mascot.png` is the heads side of the coin. Replace a file with another of the same name to change the art (restart the bot). If a file is missing, the images fall back to the plain design. Brand red: `#EC001F`.

Each block has `enabled: true|false` to switch a feature off.

## `config/server-layout.yml`

The full server structure: categories, channels, channel types (text, announcement, forum, voice, stage), who can see each one (`access`), topics and forum tags. Every option is explained at the top of the file. Bot channels are listed with `key:` and take their name from `game.yml`. See [server-setup.md](server-setup.md).

## Customising `!cards-rules`

- **Default text:** `config/cards-rules.md` (Markdown). `{placeholders}` are filled from `game.yml`, e.g. `{hearts.pointsPerCard}`, `{channels.memes}`, `{prefix}`, `{drops.claimEmoji}`. Any key path works.
- **Without touching files:** moderators use `/cards-rules-edit` (editor) or `!cards-rules-edit <text>`. That version is stored in the database and wins over the file. `!cards-rules-reset` goes back to the file. The pinned copy in 🃏│cards updates right away; after changing `cards-rules.md` or `game.yml`, it updates when the bot restarts.
