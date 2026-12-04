# Server setup

The Flush.io server is global and in English. It shows a short, familiar structure: a new verified member sees **16 channels**. Private areas (VIP, creators, staff) only appear for people with the right role.

Everything below is created by **`/setup-server`** from [`config/server-layout.yml`](../config/server-layout.yml). Channel names for bot features come from [`config/game.yml`](../config/game.yml) → `channels`.

## Structure

```
✅│verify                       only before the captcha

📌 START HERE                   read-only (Team and Moderators can post)
  👋│welcome                    welcome text
  📜│rules
  📢│announcements              announcement channel (needs Community)
  🎁│rewards-signup             bot panel: register your Flush.io email → Player
  🛟│responsible-gaming

💬 COMMUNITY
  💬│general                    card drops happen here
  🏆│big-wins
  😂│memes                      moderator ♦️ = diamonds
  🎉│giveaways-and-events
  🔊│lounge                     voice

♠️ THE TABLE                "play money" only
  🃏│cards                      reward feed, pinned card rules, !cards, !profile, leaderboards
  🎰│arcade                     mini-games
  🥇│hall-of-fame               read-only, season winners

🧪 FEEDBACK & SUPPORT
  🐞│bug-reports                forum · moderator ♣️ = clubs card
  💡│suggestions                forum · moderator ♣️ = clubs card
  (support tickets are switched off: see "Support" below)

Hidden unless you have the role:
💎 VIP          💎│vip-lounge       VIP, Team, Founder
🎥 CREATORS     🎥│creator-hub      Creator, Team, Founder
🔒 STAFF        🔒│team-chat        Team, Founder
                📋│mod-log          Moderator, Founder (bot log)
```

## Roles

Top to bottom, which is also the order `/setup-server` creates them in:

| Role | For | How they get it | What it gives |
|---|---|---|---|
| **Founder** | Founders | Manual | Administrator. Turn it on by hand if the bot cannot (see report) |
| **Moderator** | Team members who moderate | Manual | Manage messages/threads, timeouts, nicknames, @mention roles. The bot's mod commands and ♦️/♣️ approvals (Founder, Community Manager and Team can approve too). 📋│mod-log |
| **Community Manager** | Community managers | Manual | Counts as staff: ♦️/♣️ approvals and staff picks |
| **Team** | All employees: the "official" badge | Manual | Post in read-only channels, 🔒│team-chat, VIP and creator areas |
| **Creator** | Streamers and creators (later) | Manual | 🎥│creator-hub |
| **VIP** | VIP players on Flush.io | Manual (see below) | 💎│vip-lounge |
| **Alpha Tester** | Every member during alpha | Automatically on verification (`alphaTester.autoAssign`) | Badge: was here during alpha. Renamed to **OG** at launch |
| **Player** | Registered the email of their Flush.io account | Bot, from 🎁│rewards-signup | No extra channels: it marks who can receive rewards |
| **Verified** | Passed the captcha | Bot / Captcha.bot | Every public channel |

- **Founder, Moderator, Community Manager, Team, Creator and VIP** are shown separately in the member list.
- **Team** has its own colour so members can recognise real staff. Anyone else claiming to be staff is a scammer.
- Moderators can also be Team members: give both roles.

**Giving VIP:** the member asks through the messenger in the [Help Centre](https://help.flush.io/). The team checks that the email they registered (`/export-players`) belongs to a VIP account on Flush.io, then gives the role (right-click the member → Roles).

**Test requests:** everyone is a tester during alpha, so post them in 📢│announcements (with @here or @everyone).

## First-time setup, step by step

1. **Invite the bot** with the permissions in [discord-developer-setup.md](discord-developer-setup.md). The easiest way is to give it **Administrator** during setup and remove it afterwards.
2. **Run `/setup-server`.** It creates the roles, categories, channels and permissions, locks the server (new members only see ✅│verify), and posts the panels.
   - Announcements and forums need **Community**. If it is already on, everything is created now: skip to step 5. Otherwise they are skipped on this first run, and the report says so.
3. **Enable Community:** Server Settings → **Enable Community**.
   - Rules channel → **📜│rules**.
   - Community updates channel → **🔒│team-chat**.
4. **Run `/setup-server` again.** It creates 📢│announcements and the two forums (with tags and 👍 as the default reaction).
   - New channels go to the bottom of their category. Drag 📢│announcements up under 📜│rules.
5. **Role order** (Server Settings → Roles): drag **Founder** to the top, then the **bot's role** right under it (above all the other roles).
6. **Give staff their roles:** Founder, Team, Moderator.
7. **Post the texts** from [server-texts.md](server-texts.md) in 👋│welcome, 📜│rules and 🛟│responsible-gaming.
8. **Test with a second account:** you should see only ✅│verify. After the captcha, 15 channels appear, and none of the VIP, creator or staff channels do.

### Recommended Discord settings

- **AutoMod** (Server Settings → AutoMod):
  - block spam and mention spam;
  - add a keyword rule for scam words (`free nitro`, `airdrop`, `wallet connect`, `dm me`);
  - turn on **Block words in member profile names** for `admin`, `support`, `flush team`, `moderator`, so scammers can't pose as staff.
  - Send alerts to 📋│mod-log.
- **Onboarding:** Discord's Onboarding expects new members to see its default channels. With the verification lock they see nothing until the captcha, so we don't use Onboarding questions.

## What `/setup-server` does (and running it again)

It is safe to run again. Each run:

1. **Roles:** creates missing roles (colour, shown separately, permissions).
   - Existing roles keep their name, colour and settings. They only **gain** the permissions listed in the roles table if they lack them (e.g. an old **Moderator** role).
   - All these roles are put in the order of the table, below the bot's role. Other roles (e.g. another bot's role) stay where they are.
2. **Categories and channels:** creates what is missing and puts each category's channels in layout order.
   - Existing channels are found by name. A name without the emoji also matches if it is the same type of channel. For example, an old `verify` channel becomes `✅│verify`: the bot **renames it and moves it** into its category. Messages and the channel ID are kept, so Captcha.bot keeps working.
   - An old channel of the wrong type is not reused: an old text channel `suggestions` cannot become a forum, so a new 💡│suggestions forum is created next to it.
   - Permissions are re-applied, but the topic is not changed.
   - Missing forum tags are added.
   - Anything that is **not** in `server-layout.yml` (old channels, Discord's default "Text Channels" category…) is listed at the end of the report. **The bot never deletes anything:** delete them yourself.
3. **Permissions** per access level (`public`, `readonly`, `verify`, `support`, `vip`, `creators`, `team`, `mods`, explained at the top of `server-layout.yml`).
   - If the bot lacks a permission, that part is skipped and the report lists what to give the bot.
4. **Lock** (`lock:yes`, default):
   - removes **View Channels** from @everyone;
   - gives it to Verified, Moderator, Team and Founder;
   - lists any channel that still lets @everyone in.
5. **Panels:**
   - verification in ✅│verify;
   - **Register for rewards** in 🎁│rewards-signup (pinned);
   - the **card rules** (same text as `!cards-rules`) in 🃏│cards (pinned, also refreshed when the bot starts and when a moderator edits the rules);
   - Existing panels are updated, never duplicated.

**Renaming or adding channels:**
- Edit `config/server-layout.yml` (and `game.yml` for bot channels), then run `/setup-server`.
- If you rename a channel only in Discord, the next run creates the old name again.
- To rename a **category**, change its `name` in `config/server-layout.yml` and add the old name under `formerly` (for example `formerly: ["OLD NAME"]`). The next run renames the existing category instead of creating a second one.
- If the old name only differs by emoji, the bot still finds it.

**Removing a channel:** delete it in Discord **and** remove it from `server-layout.yml`.

## Upgrading a server that already has the old bot

You do **not** need to kick the bot. It is the same Discord application, so its role, its database (cards, registered emails) and Captcha.bot setup are all kept.

1. **Stop the old bot** wherever it runs, then start the new version (`npm run dev`, or `npm run build` + `npm start`). On start it re-registers its slash commands. The database needs no migration.
2. **Give the bot's role more permissions** (Server Settings → Roles → the bot's role). The easiest way is **Administrator** while you run the setup, then go back to the list in [discord-developer-setup.md](discord-developer-setup.md). You don't need a new invite link.
3. **Run `/setup-server`.** With the old setup's channels, it:
   - renames and moves `verify`, `cards`, `memes`, `mod-log`, `hall-of-fame` (and Discord's `general`/`rules` channels) into the new structure;
   - creates the new channels, including the 💡│suggestions forum and 🎰│arcade;
   - lists the leftovers: usually `initial-rules`, `casino`, the old text `suggestions`, the "🃏 Card Casino" category and Discord's defaults.
4. **Read the report**, delete the leftovers you don't need, and run `/setup-server` once more to check the report is clean.
   - A channel set as the Community **rules** or **updates** channel can't be deleted. Switch it first in Server Settings → Community → Overview (rules → 📜│rules, updates → 🔒│team-chat).
   - If the old `suggestions` channel has ideas worth keeping, repost them in the forum before deleting it.
5. Continue with **step 5** of the first-time setup (role order, staff roles, texts).

## Support

**Discord tickets are switched off.** All support goes through the **messenger in the [Help Centre](https://help.flush.io/)**, which opens a ticket in Featurebase: account, deposits, withdrawals, rewards, VIP and scam reports. That keeps every case in one place and keeps account details out of Discord. The welcome and responsible gaming texts point there.

- If someone asks for help in a Discord channel, point them to the Help Centre messenger. Never ask for account details in Discord.
- **Bringing Discord tickets back** (the code is still in the bot): set `channels.support` in `game.yml` to `"🎫│support-ticket"`, uncomment the `support` lines in `server-layout.yml` and run `/setup-server`. It creates the channel and the **Open a ticket** panel: a member's ticket is a private thread only they, Team and Moderators see, announced in 🔒│team-chat and 📋│mod-log, with a **Close ticket** button.

## Rewards and the Player role

The **Player** role means "registered an email". It unlocks nothing, so nobody is excluded because of an email typed by hand. When you pay a reward:

1. `/export-players` (in 📋│mod-log) gives the username ↔ email list.
2. Find the winner's email in the Flush.io back office and credit the reward to that account.
3. No email, or no matching account? Ask the winner (via the Help Centre messenger) to register the right email with `/register`.

When Flush.io supports "Connect Discord" (OAuth), the same role can become a real account link without changing the server.
