# Database

The bot uses **Prisma** (ORM) with **SQLite by default**. The same code also runs on **PostgreSQL**.

## Which one?

| | SQLite (default) | PostgreSQL |
|---|---|---|
| Setup | Nothing: a file `data/bot.db` | A database server (company, Docker, or managed) |
| Cost | Free | Free (self-hosted / free tiers) or company infra |
| Good for | One server, up to tens of thousands of members | Several bot instances, company policies, central backups |
| Backups | Copy one file | `pg_dump`, managed snapshots |

**Recommendation:** start with SQLite. Move to PostgreSQL if the company requires it or you need more than one bot process.

## Data stored

| Table | Contains | Personal data? |
|---|---|---|
| `Member` | Discord id, username, display name, verified time, **email**, consent time | **Yes (email)** |
| `CardOwnership`, `MemberStats` | Season collection and cached best hand | No |
| `CardEvent` | Every card ever given (audit) | No |
| `AllTimeStats`, `AllTimeCardSeen` | All-time totals and interaction counters | No |
| `Drop`, `PointLedger`, `GameDaily`, `DailyActivity` | Game state | No |
| `ActivityFingerprint` | **Hash** of recent messages (to skip repeats). Not the text | No |
| `Season`, `SeasonSnapshot` | Seasons and Hall of Fame | No |
| `VerificationToken` | One-time links (15 min) | No |
| `GuildSetting` | Custom rules text, stats start date, last weekly report | No |
| `MemberJoin` | Join/leave dates and the invite used (community stats) | Activity data |
| `ActivityHour` | Per member, channel and hour: **counts** of messages, reactions given/received, commands | Activity data (no text) |
| `VoiceSession` | Voice/Stage stays: channel, start and end time, speaking minutes | Activity data |
| `StageEvent` | Stages started: topic, start and end | No |

Message content is **never stored**. Only a short hash is kept, and only for the last 20 counted messages per member. Community stats keep **counts** only (see [community-stats.md](community-stats.md)): staff-only commands, exports logged in `#mod-log`.

## What to ask the company (PostgreSQL)

Copy this list into the request:

1. **Engine:** PostgreSQL **15 or newer**.
2. **A dedicated database** (e.g. `cardbot`) and **a dedicated user** that owns it. The bot creates its own tables through migrations, so it needs `CREATE` on its schema. No superuser.
3. **A connection string**, delivered privately:
   `postgresql://cardbot:<password>@<host>:5432/cardbot?sslmode=require`
4. **TLS** enabled (`sslmode=require`).
5. **Network access** from wherever the bot runs (IP allow-list or the same private network).
6. **Size:** 1 GB is plenty (one server ≈ a few MB per thousand members). Light load: a handful of queries per message.
7. **Backups:** daily, kept at least 7 days, with a tested restore.
8. **Personal data:** the `Member.email` column holds emails. Tell them so the company's privacy rules (LGPD/GDPR) apply: who can access it, retention, and deletion requests.
9. **A contact** for maintenance windows and credential rotation.

What you give back: nothing to install on their side. The bot runs `prisma migrate deploy` on start and creates or updates its own tables.

## Free hosted PostgreSQL (if the company is not involved)

| Provider | Free tier (check current limits) | Notes |
|---|---|---|
| **Neon** | ~0.5 GB, autosuspend | Serverless Postgres, easy branching |
| **Supabase** | ~500 MB, pauses after inactivity on free | Includes dashboard |
| Self-hosted in Docker | Your disk | `docker compose --profile postgres up -d postgres` |

Emails are personal data: check the company's policy before storing them with a third party.

## Switching SQLite → PostgreSQL

1. In `prisma/schema.prisma` change `provider = "sqlite"` to `provider = "postgresql"`.
2. Move the SQLite migrations aside (they are SQLite-specific) and create a fresh baseline:
   ```bash
   mkdir -p prisma/migrations-sqlite && mv prisma/migrations/* prisma/migrations-sqlite/
   DATABASE_URL="postgresql://…" npx prisma migrate dev --name init
   ```
3. Set `DATABASE_URL=postgresql://…` in `.env` (and remove the `DATABASE_URL` override in `docker-compose.yml`).
4. Start the bot. `src/db/prisma.ts` picks the PostgreSQL driver automatically from the URL.

**Moving existing data:** for a small server, the simplest way is to start fresh on Postgres before launch. To keep data, export each table from SQLite (`sqlite3 data/bot.db .dump`, or Prisma Studio → export) and import it into Postgres in the same order as the schema (Member first).

## Backups (SQLite)

The database is one file. Safe online backup:

```bash
# on the host (Docker volume):
docker compose exec bot node -e "require('better-sqlite3')('/app/data/bot.db').backup('/app/data/backup-'+Date.now()+'.db')"
docker compose cp bot:/app/data/ ./backups/
```

Schedule it daily (cron / Task Scheduler) and keep copies off the machine.

## Changing the schema

1. Edit `prisma/schema.prisma`.
2. `npm run db:migrate -- --name what_changed`. This creates a migration in `prisma/migrations/`. Commit it.
3. Production applies it automatically on start (`prisma migrate deploy`).

## Privacy checklist (LGPD / GDPR)

- Registration is **optional** and the panel states what the email is used for: crediting rewards to the Flush.io account with that email and contacting the member about them (consent time is stored).
- `/unregister` deletes the email at any time.
- Emails are never shown in public; confirmations show a masked form (`b****@mail.com`).
- Only moderators can export the CSV. Exports are logged in `#mod-log`, and the CSV is sent privately.
- Formula injection is blocked in the CSV (cells starting with `=`, `+`, `-`, `@` are escaped).
- Keep exported CSVs out of public channels and delete them when done.
