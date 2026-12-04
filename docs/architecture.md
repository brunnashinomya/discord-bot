# Architecture

TypeScript (ESM) on Node.js, **discord.js v14**, **Prisma 7** (SQLite via better-sqlite3 or PostgreSQL via pg), **@napi-rs/canvas** for images (no native build tools needed), **zod** for config validation, **pino** for logs, **Express** only for the Turnstile page.

## Code map

```
src/
  index.ts                 boot: env → game config → database → Discord client → (verification page)
  config/
    env.ts                 .env schema (zod), fails fast with readable errors
    game.ts                config/game.yml schema + loader
  db/
    prisma.ts              Prisma client factory (SQLite or Postgres by URL)
    types.ts               allowed values for string "enum" columns
  bot/
    client.ts              intents, event wiring, slash command registration
    commands.ts            ONE command definition → !prefix parser + /slash builder; buttons/modals router
    permissions.ts         isAdmin / isModerator / isVerified
    resolve.ts             find roles/channels/members by name, ID or mention
    modlog.ts              mod-log channel helper
  commands/                every command (cards, leaderboards, player, moderation, games, info) + index
  cards/
    deck.ts                52-card model, numbering, parsing "Q♥"/"34"/"qh"
    service.ts             grantCard() (single source of truth), currentSeason(), recordInteraction()
    drops.ts               auto/mod drops, atomic claim, expiry, resume after restart
    announce.ts            reward announcement embeds (all in #cards by default)
    rulesPanel.ts          card rules pinned in #cards, kept in sync with !cards-rules
  poker/evaluator.ts       5-card scoring + best distinct hands from any collection
  economy/
    ledger.ts              applyPoints() (pure math) + awardPoints() (DB + grant)
    hearts.ts              ♥ chat-activity rules (messages, reactions received and given)
    approvals.ts           ♦ meme / ♣ suggestion + bug report staff approvals (forum posts too)
    memeViral.ts           ♦ viral meme tiers (distinct members reacting, no approval needed)
    stats.ts               /economy-stats numbers
    rulesText.ts           !cards-rules template, placeholders, overrides
  games/
    logic.ts               pure game rules (roulette, rps, coinflip, slots, high card, blackjack)
    service.ts             daily play limits, ♠ rewards
  seasons/service.ts       season + all-time leaderboards, reset, hall of fame, profile
  members/
    registration.ts        email validation, Player role, rewards sign-up panel + modal
    alphaTester.ts         Alpha Tester role given automatically on verification (OG badge after launch)
  support/tickets.ts       ticket panel, private ticket threads, close button
  export/csv.ts            safe CSV builder, players export
  verification/
    onVerified.ts          "Verified role added" → welcome DM + mod-log (all providers)
    panel.ts               verify panel, one-time link creation
    turnstile/server.ts    Express page + Cloudflare siteverify
  setup/
    layout.ts              server-layout.yml schema + permission overwrites per access level (pure)
    serverSetup.ts         /setup-server: roles, categories, channels, forums, lock, panels
    postedTexts.ts         /post-text: team texts from config/texts posted and edited in place
  render/
    cardArt.ts             vector card faces, suits, felt background
    collectionImage.ts     the !cards image
    singleCard.ts          drop / reward images
  stats/                   community stats (staff only, docs/community-stats.md)
    tracker.ts             records joins/leaves, hourly activity, voice/Stage sessions, Stage events
    invites.ts             invite use counts → which invite a new member used
    sync.ts                start-up: tracking start date, members already in the server, members who left
    metrics.ts             pure math: retention, activity totals, time patterns, Stage attendance
    report.ts              loads data → community / member / top / voice-log / Stage reports
    embeds.ts              report embeds;  export.ts  CSV export;  schedule.ts  weekly report
  util/                    logger, time zones, crypto RNG, emoji matching
prisma/schema.prisma       data model (see database.md)
config/game.yml            tunables, channel and role names;  config/cards-rules.md  rules template
config/server-layout.yml   server structure for /setup-server
tests/                     vitest: evaluator vs brute force, DB flows, economy, games odds, CSV, Turnstile page, server layout + permissions, community stats
```

## Key flows

### Verification → unlock

```
member joins ──► sees only ✅│verify (Discord permissions: @everyone has no View Channels)
   │
   ├─ Captcha.bot ─────────────────────────────┐
   └─ our button → one-time link → Turnstile ──┤──► "Verified" role added
                                               ▼
                         guildMemberUpdate → onMemberUpdate() → handleMemberVerified()
                         (welcome DM, Member.verifiedAt, 📋│mod-log)
                         Discord shows all channels (Verified has View Channels)
```

### Drop → claim

```
message in drop channel → shouldAutoDrop(counter, cooldown, hourly cap, chance)
   → spawnDrop(): render card → send embed → Drop row (OPEN) → add 🃏 → expiry timer
reaction 🃏 → onReactionForDrops(): verified? → claimDropAtomic():
     UPDATE Drop SET status='CLAIMED' WHERE id=? AND status='OPEN' AND expiresAt>now
     (exactly one winner, even with simultaneous reactions)
   → grantCard() → recordInteraction(dropsClaimed) → edit embed "claimed by …"
```

### Reward pipeline (♥ ♦ ♣ ♠)

```
event (qualifying message / reaction received / mod ♦️ / mod ♣️ / game win)
  → awardPoints(member, suit, points, caps)
       applyPoints(): add points, convert per pointsPerCard, apply daily/weekly caps   (pure, tested)
  → pickRewardCard(suit, preferMissing)  → grantCard()  → announceGrants()
```

### grantCard (one transaction)

1. Upsert the member.
2. Add to `CardOwnership` (or `count + 1`).
3. Write a `CardEvent`.
4. Update all-time: `AllTimeStats.totalCardsReceived`; `distinctCardsEver` only if never seen (`AllTimeCardSeen`).
5. If the card is new this season: recompute the best hand and set `MemberStats.uniqueCount` / `uniqueCountAt` (the tie-break time).

### Season reset

In one transaction:

1. Snapshot the top 20 → `SeasonSnapshot`.
2. Close the season and open the next.
3. Clear `CardOwnership`, `MemberStats` and point balances.
4. Expire open drops.

`AllTimeStats`, `AllTimeCardSeen`, `CardEvent` and members are untouched.

## Design choices

- **One command definition for `!` and `/`**: options are declared once (`OptionSpec`), so both stay in sync.
- **Single guild**: the bot serves `DISCORD_GUILD_ID` only, which keeps data and permissions simple. Multi-server would need a `guildId` column on the tables.
- **Plain-string enums** in the schema: the same schema works on SQLite and Postgres.
- **Pure logic separated from Discord** (`poker`, `games/logic`, `economy/ledger.applyPoints`, `seasons.rankAllTime`), so the parts that matter are unit-tested.
- **crypto RNG** (`crypto.randomInt`) for drops and games.
- **Vector card art**: no image assets, no licensing questions, crisp at any size.
