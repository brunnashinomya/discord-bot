# Community stats

Discord's own Server Insights needs 500+ members. Until then (and afterwards too), the bot keeps its own stats: activity, retention, voice and Stage time, busiest days and hours, per member and for the whole community.

**Staff only.** Moderator, Team, Founder, Community Manager and admins. `/slash` answers are only visible to you. `!` versions only work in 📋│mod-log, 🔒│team-chat (or the weekly report channel), so numbers never land in a public channel.

## Commands

| Command | What you get |
|---|---|
| `/community-stats [days]` (`!cstats`) | Whole community, default last 7 days: members, joins/leaves, verification, active members (daily, weekly, monthly), messages, reactions, commands/games, voice and Stage minutes, retention (next day, 7-day, 30-day, by invite), busiest days and hours, busiest channels, most active members, Stage events |
| `/member-stats @user [days]` (`!mstats`) | One member, default last 30 days: join date and invite, verified, last active (date and time), came back in week 2 or not, messages, reactions given and received, commands/games, voice and Stage minutes (speaking/listening), where they are active, their busiest days and hours, latest voice/Stage sessions with times |
| `/top-active <type> [days]` | Top 10 for `messages`, `reactions-given`, `reactions-received`, `commands`, `voice`, `stage` or `active-days` |
| `/voice-log [days] [@user]` | Latest voice and Stage sessions: date, start → end time, minutes, speaking time, channel |
| `/stage-events [days]` | Every Stage that was started: topic, start/end, how many people, peak at once, speakers, average stay |
| `/stats-export [days] [separator]` | 4 CSV files for Sheets/Excel: `members` (one row per member), `voice-sessions`, `activity-hourly`, `stage-events` |

Every Monday at 10:00 UTC the bot posts the **weekly report** (same as `/community-stats` for 7 days) in 📋│mod-log. Day, hour and channel: `stats.weeklyReport` in `game.yml`.

## What the numbers mean

- **Active** = sent a message, reacted, used a command or game, or spent at least a minute in voice or on a Stage. Receiving reactions doesn't count. **Bots can't see members who only read**, so readers never count as active (Discord's Insights can, the bot can't).
- **Daily active (average)**: members active per day, averaged over the period. **Monthly active**: different members active in the last 30 days. **Stickiness** = daily ÷ monthly (how often regulars come back).
- **Quiet 30+ days**: members in the server with no activity in the last 30 days.
- **7-day retention** (same as Discord's): of the members who joined 14–20 days ago, how many were active again **7 to 13 days** after joining. "Last 4 weeks" uses everyone who joined 14–41 days ago, steadier while the server is small.
- **Next day**: active the day after joining. **30-day**: active 30–36 days after joining. **First steps**: new members of the period who did anything at all.
- **Retention by invite**: 7-day retention per invite link. Give each place you share the server its own invite and name it in `stats.inviteLabels`.
- **Voice vs Stage**: separate counters. On a Stage, **speaking** = time as a speaker, **listening** = time in the audience. The AFK channel never counts. A visit shorter than a minute is not kept.
- **Stage events** start when someone clicks *Start Stage* and end when it closes. Attendance includes staff (hosts and speakers are usually the team). **Peak** = most people there at the same moment.
- **Busiest days and hours** are in UTC (`timezone` in `game.yml`). Voice time is spread over the hours it lasted.
- **Staff are left out** of the community numbers (`stats.excludeStaff`), so the team doesn't inflate them. `/member-stats` still works for a staff member.

## When the numbers start

Tracking starts the first time the bot runs with this feature ("Tracking since" in the footer). Members already in the server get their **real Discord join date**, so retention for people who joined in the last two weeks shows up soon. The first full 7-day retention number appears about **two weeks** after the start. Before that you see `– (no one to measure yet)`.

**Reports count whole days only.** `/community-stats`, the weekly report, `/member-stats`, `/top-active` and `/stats-export` cover the days up to **yesterday**: today's activity is saved as it happens but joins the totals after **00:00** in `timezone` (UTC), so every period is made of complete days and comparisons stay fair. Each report says so in its footer. `/voice-log` and `/stage-events` list sessions and events as they happen, today included.

## Invite tracking

Discord doesn't tell bots which invite someone used. The bot compares invite use counts before and after each join (the standard method), which needs the **Manage Server** permission. Without it, everything else still works and invites show as *Unknown*. If two people join in the same second through different invites, that join is marked *Unknown*.

## What is stored (privacy)

- **No message text, ever.** Only counts per member, channel and hour.
- Voice and Stage sessions: member, channel, start and end time, speaking minutes.
- Joins: date, invite code, date left.
- This is member activity data: keep exports in staff channels, and mention in the server rules that activity is counted for community stats.

Storage stays small: a row exists only for a member, channel and hour **when something happened** (about 200 bytes). 50 members active a day ≈ 10 MB a year; 300 a day ≈ 60 MB a year. Voice sessions add very little.

## Settings (`config/game.yml`)

```yaml
stats:
  enabled: true
  excludedChannels: ["🔒│team-chat", "📋│mod-log"]   # messages here are not counted
  excludeStaff: true
  inviteLabels:
    aB3dE9: "X bio"          # code after discord.gg/
    vanity: "Custom URL"
  weeklyReport:
    enabled: true
    channel: ""              # "" = mod-log
    day: monday
    hour: 10                 # UTC
```

## Letting Team, Founder and Community Manager see the slash commands

Stats commands are hidden from members by default. Staff roles without the *Manage Messages* permission don't see them in the `/` menu either: **Server Settings → Integrations → (the bot) → each stats command → Add roles or members** → add Team, Founder and Community Manager. The `!` versions work for all staff roles in staff channels without this step.
