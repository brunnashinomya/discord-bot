# Human verification

**Goal:** a new member sees only `#verify` → proves they are human through a link → gets the **Verified** role → every channel unlocks and the bot sends a welcome DM.

Every provider ends the same way: **something gives the `Verified` role**. The bot watches for that role being added (`guildMemberUpdate`), so the rest (welcome DM, mod-log entry) is identical for all providers.

Some bots (e.g. **Security**) work the other way round: they give an **Unverified** role on join and **remove** it after the captcha. Set `roles.unverified` in `game.yml` to that role's name: when it is removed, our bot gives `Verified` itself, which then triggers the welcome DM and the mod-log entry.

Choose with `VERIFICATION_PROVIDER` in `.env`:

| Value | What happens | Needs |
|---|---|---|
| `external` | Another verification bot (Security, Double Counter…) posts its own panel and either gives `Verified` or removes `Unverified`. Our bot posts no panel | That bot invited and configured |
| `captchabot` (default) | Captcha.bot shows a link, the user solves a web captcha, Captcha.bot gives `Verified` | Captcha.bot invited and configured |
| `turnstile` | Our **Verify** button gives the user a private one-time link to our page with Cloudflare Turnstile; the bot gives `Verified` | `PUBLIC_URL`, Turnstile keys, port 3000 reachable |
| `both` | Both options are shown in `#verify`; whichever completes first wins | Both of the above |

After changing the provider, run `/setup-server lock:no` to refresh the `#verify` panel.

## Option: Security bot (what the Flush.io server uses)

`VERIFICATION_PROVIDER=external` and `roles.unverified: Unverified` in `game.yml`.

1. Security gives **Unverified** on join. That role is denied every channel except Security's own **✅│verify**, where its **Verify** button is.
2. The member presses **Verify** and opens the personal link. Security removes **Unverified** (and gives **Verified** if you set it as its verified role).
3. Our bot sees **Unverified** removed and gives **Verified** if Security did not. Then it sends the welcome DM and posts "✅ … passed human verification" in 📋│mod-log.
4. Keep the **Flush.io bot role above Verified** (it gives the role) and **Security's role above Unverified**.
5. Have only **one** ✅│verify channel (Security's). If an old one exists, delete it: two channels with the same name confuse `/setup-server`.

## Option A: Captcha.bot (free, nothing to host)

1. Invite it from <https://captcha.bot> (log in with Discord → add to your server).
2. In its dashboard:
   - **Verified role** → select our `Verified` role (the one in `game.yml`).
   - **Verification channel** → `#verify`.
   - Optional extras: an account-age minimum and VPN/alt detection (some are premium).
3. Drag **Captcha.bot's role above `Verified`** in Server Settings → Roles.
4. Join with a test account: you should only see `#verify` → solve the captcha → channels appear → our bot sends the welcome DM.

## Option B: our own page with Cloudflare Turnstile (free, under your control)

Turnstile is Cloudflare's free, privacy-friendly captcha. Usually invisible, sometimes a checkbox.

1. Cloudflare dashboard → **Turnstile** → **Add widget**:
   - Domain: the host of your `PUBLIC_URL` (e.g. `verify.example.com`).
   - Mode: *Managed*.
   - Copy the **Site key** → `TURNSTILE_SITE_KEY` and the **Secret key** → `TURNSTILE_SECRET_KEY`.
2. Make the page reachable from the internet. Easiest free way is a **Cloudflare Tunnel** (no open ports):
   - Zero Trust → Networks → Tunnels → **Create tunnel** → copy the token → `CLOUDFLARE_TUNNEL_TOKEN` in `.env`.
   - **Public hostname**: `verify.example.com` → service `http://bot:3000` (with Docker compose) or `http://localhost:3000` (bot running directly).
   - Start it with `docker compose --profile tunnel up -d`.
3. `.env`:
   ```
   VERIFICATION_PROVIDER=turnstile
   PUBLIC_URL=https://verify.example.com
   WEB_PORT=3000
   ```
4. Restart the bot and run `/setup-server lock:no` to post the panel with the **Verify** button.

**How it works:**

1. The button creates a random one-time token (valid 15 min) and shows a private link.
2. `GET /verify/<token>` shows the widget.
3. `POST` checks the answer with Cloudflare's `siteverify`, marks the token used, then adds the role.
4. There is a simple per-IP rate limit, and `/health` for monitoring.

**Testing without a domain:** Cloudflare publishes test keys. Site key `1x00000000000000000000AA` with secret `1x0000000000000000000000000000000AA` always passes, and `PUBLIC_URL=http://localhost:3000` works for clicking the link on the same PC.

## Other free options (compared)

| Option | Cost | Strength | Notes |
|---|---|---|---|
| **Captcha.bot** | Free (premium extras) | Good | Web captcha, very common, nothing to host |
| **Own Turnstile page** (this bot) | Free | Good | Full control, no third-party bot, needs a public URL |
| **Wick** | Free tier | Good + anti-raid/anti-nuke | Heavier, many features; can give the Verified role too |
| **Double Counter** | Free tier | Good against alts/VPNs | Verifies via web page, detects alt accounts |
| **Discord Onboarding / Rules screening** | Free, built-in | Weak | Only "accept the rules"; stops very simple bots |
| **Discord verification level** (Server Settings → Safety) | Free, built-in | Weak/medium | Requires verified email/phone on the Discord account; combine with any of the above |
| hCaptcha page | Free tier | Good | Same idea as Turnstile; swap `checkTurnstile()` in `src/verification/turnstile/server.ts` |

Recommendation: keep Discord's verification level at **Medium** (account older than 5 minutes) **plus** Captcha.bot or the Turnstile page.

## Troubleshooting

| Symptom | Fix |
|---|---|
| New members see every channel | `@everyone` still has View Channels, or a channel explicitly allows it. Run `/setup-server` and read the warnings |
| Verified but channels still hidden | The `Verified` role lacks View Channels (Server Settings → Roles) |
| "Could not give the Verified role" on the page | The bot's role is below `Verified`, or the bot lacks Manage Roles |
| No welcome DM | The member has DMs from server members closed. Harmless |
