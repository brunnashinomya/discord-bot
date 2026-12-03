# Local testing

Run the bot on your own PC against a **test Discord server**, with tiny thresholds (`config/game.local.yml`) so every feature can be tried in minutes.

## 1. Discord application (once)

1. <https://discord.com/developers/applications> → **New Application**.
2. **General Information** → copy **Application ID** → `DISCORD_CLIENT_ID` in `.env`.
3. **Bot** → **Reset Token** → copy → `DISCORD_TOKEN` in `.env`. Never paste it in chat or commit it.
4. **Bot** → Privileged Gateway Intents: turn on **Server Members Intent** and **Message Content Intent** → Save.
5. Invite to the test server (Administrator is fine for a test server):
   ```
   https://discord.com/oauth2/authorize?client_id=YOUR_APPLICATION_ID&scope=bot+applications.commands&permissions=8
   ```

## 2. `.env` for local testing

```
DISCORD_GUILD_ID=<test server id>
VERIFICATION_PROVIDER=turnstile
PUBLIC_URL=http://localhost:3000
TURNSTILE_SITE_KEY=1x00000000000000000000AA          # Cloudflare test key: always passes
TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA
GAME_CONFIG_PATH=config/game.local.yml
LOG_LEVEL=debug
```

## 3. Channels

Nothing to create by hand: `/setup-server` builds the whole structure from `config/server-layout.yml` (see [server-setup.md](server-setup.md)). The ones you test:

| Channel | Purpose |
|---|---|
| ✅│verify | Only channel unverified members see; Verify button |
| 👋│welcome | Your welcome text |
| 🎁│rewards-signup | **Register my email** button → Player |
| 💬│general | Chat + automatic drops |
| 😂│memes | Moderator ♦️ reaction → diamonds; reactions from 2 / 3 members → viral points (local tiers) |
| 🃏│cards | `!cards` works only here |
| 🎰│arcade | Mini-games |
| 🥇│hall-of-fame | Season results |
| 🐞│bug-reports · 💡│suggestions | Forums (need Community): moderator ♣️ reaction → clubs |
| 🔒│team-chat · 📋│mod-log | Staff chat · private bot log |

For forums and announcements, the test server needs **Community** on: Server Settings → Enable Community. Then run `/setup-server` again.

## 4. Run

From a terminal whose path starts with **upper-case** `C:\`:

```bash
npm run db:deploy
npm run dev
```

Expected log lines:

- `Database ready · Season 1 · verification: turnstile`
- `Verification page listening on :3000`
- `Logged in as …`
- `Registered 26 slash commands`
- `Ready in <server>`

## 5. Set up the server

In Discord: **`/setup-server lock:yes`**. It returns a report.

`lock:yes` removes *View Channels* from `@everyone` in that server. That is fine on a test server; use `lock:no` on a server where you don't want that.

## 6. Test checklist

You (owner/admin) are automatically a moderator and always count as verified. To test as a normal member, use a **second Discord account** (alt).

| # | Test | Who | Expected |
|---|---|---|---|
| 1 | Alt joins the server | alt | Sees only ✅│verify |
| 2 | Click **Verify I'm human** → open link → Verify | alt | Page says verified; 16 channels appear (no VIP, creator or staff channels); welcome DM; 📋│mod-log entry |
| 3 | 🎁│rewards-signup → **Register my email** → email | alt | Ephemeral confirmation (masked email), Player role |
| 4 | `/export-players` | you | Private CSV with the alt's email |
| 5 | Send 3+ messages in 💬│general | both | A card drops (50% per message after 3) |
| 6 | Both react 🃏 quickly | both | Exactly one winner, embed says "claimed" |
| 7 | `!give-card @alt 34` and `!give-card @alt Q♥` | you | 8♦ and Q♥ announced |
| 8 | `!drop-card` | you | Drop in the current channel |
| 9 | Write 3 real sentences (2+ words) 3+ s apart in 💬│general | alt | ♥ card after 3 points |
| 10 | Alt posts in 😂│memes, you react ♦️ | both | ♦ card to the alt |
| 11 | Alt creates a post in 💡│suggestions and one in 🐞│bug-reports, you react ♣️ on each | both | ♣ card right away ("approved your suggestion" / "approved your bug report") |
| 12 | `!roulette red`, `!slots`, `!blackjack`, `!rps rock`, `!coinflip heads`, `!highcard @you` | alt in 🎰│arcade | Results; ♠ card every 2 points |
| 13 | `!cards` in 🃏│cards / `!cards @alt` | both | Collection image + top 3 hands |
| 14 | `!cards-table` (in 🃏│cards; elsewhere a member gets "Use this command in 🃏│cards") | any | Members with 5+ cards, with timestamps |
| 15 | `!cards-alltime variety` / `!profile` | any | All-time numbers |
| 16 | `!cards-rules`, then `/cards-rules-edit`, then `!cards-rules-reset` | you | Text changes and comes back, in the reply and in the pinned copy in 🃏│cards |
| 17 | `!reset-cards` → Confirm | you | Season 2; `!cards` empty; `!cards-alltime` unchanged; 🥇│hall-of-fame post |
| 18 | `/unregister` | alt | Email deleted, Player role removed |
| 19 | Alt passes verification | alt | Gets the Alpha Tester role automatically, and the welcome DM mentions it. Restart the bot: verified members without the role get it |
| 20 | Give the alt **VIP**, then **Creator** | you | 💎│vip-lounge appears, then 🎥│creator-hub; 🔒│team-chat never does |

## Reset the test data

Stop the bot, delete `data/bot.db`, run `npm run db:deploy` again.

## Going to production

1. Switch `GAME_CONFIG_PATH` back to `config/game.yml`.
2. Set `VERIFICATION_PROVIDER` to `captchabot`, or to `turnstile` with real keys and a public URL ([verification.md](verification.md)).
3. Set `LOG_LEVEL=info`.
