# Server texts

The texts for **👋│welcome**, **📜│rules** and **🛟│responsible-gaming**.

All three are **posted by the bot**. Each text lives in a file in [`config/texts/`](../config/texts/):

| Channel | File | Command |
|---|---|---|
| 👋│welcome | `welcome.md` · `bot-off/welcome.md` | `/post-text name:welcome version:bot-on\|bot-off` |
| 📜│rules | `rules.md` · `bot-off/rules.md` | `/post-text name:rules version:bot-on\|bot-off` |
| 🛟│responsible-gaming | `responsible-gaming.md` (same for both) | `/post-text name:responsible-gaming` |

- Only admins can run `/post-text`.
- **Two versions of each text:** `version:bot-on` (default) is the full server with the card game and rewards sign-up. `version:bot-off` is for when the bot is not running 24/7 and its channels are hidden. The bot-off files are in [`config/texts/bot-off/`](../config/texts/bot-off/). A text without a bot-off file (responsible-gaming) uses the same text for both.
- **Switching version** edits the same message in place, e.g. `/post-text name:welcome version:bot-off`, and later `/post-text name:welcome version:bot-on` when the bot is back. The bot only needs to be running while you post.
- **To change a text:** edit its file and run the command again. The bot edits its own message in place (no new message, no code change, no restart).
- Channel names like `#📜│rules` become clickable links automatically, and `{prefix}` becomes the command prefix (`!`).
- A text longer than 2,000 characters (Discord's limit) is posted as several messages, split between paragraphs.
- Link previews are turned off, so links don't add big website cards.
- If you posted one of these texts by hand before, delete that message.
- **Banner image above a text:** put the image in [`config/texts/banners/`](../config/texts/banners/), named after the text: `welcome.png`, `rules.png`, `responsible-gaming.png` (`.jpg`, `.jpeg`, `.gif` and `.webp` work too). Then run `/post-text` for that text. The bot posts the banner first, with the text right below it. The same banner is used for bot-on and bot-off.
  - The first time you add (or remove) a banner, the bot deletes its old message(s) and posts banner + text again, because Discord can't put a message above one that is already there.
  - To change a banner, replace the file (same name) and run `/post-text` again: the image is swapped in place.
  - Use a wide image: the current banners are **2000 × 1000 px** (2:1). Max 10 MB.

The webhook method below is still useful for one-off posts, like announcements.

## Links used in the texts

| Link | URL |
|---|---|
| Help Centre | <https://help.flush.io/> |
| Terms | <https://alpha.flush.io/terms> |
| Restricted Territories | <https://alpha.flush.io/restricted-territories> |
| Responsible Gambling settings | <https://alpha.flush.io/users/settings/responsible-gambling> |
| X | <https://x.com/FlushCasinoIO> |

- Instagram and Facebook are not in the texts yet. When an account is ready, add it to **The only real links** line in `config/texts/welcome.md`.
- The website and Help Centre links are also in `config/game.yml` → `brand.websiteUrl` / `brand.helpCentreUrl`, which the ticket panel shows if tickets are switched back on.

## Other posts (announcements): as "Flush.io", not from a personal account

**Recommended: a webhook with [Discohook](https://discohook.app)** (free, widely used).

1. Channel → ✏️ Edit Channel → **Integrations → Webhooks → New Webhook**. Name it **Flush.io**, upload the logo, **Copy Webhook URL**.
2. Open discohook.app, paste the webhook URL, paste the text below in **Content** (or in an embed), check the preview, **Send**.
3. To change it later: in Discohook, use **Restore from message** with the message link, edit, then **Save/Edit**. Any admin with the webhook URL can do this, even if the person who posted it leaves.

**Why not post from the admin account?** It works, but the message shows that person's name and avatar, and **only that person can ever edit it**.

**Channel links:** in Discohook, write channels as `<#CHANNEL_ID>`. To get an ID, turn on Developer Mode, then right-click the channel → Copy Channel ID. When posting by hand in Discord, type `#` and pick the channel. In the texts below, `#📜│rules` etc. mark where a channel link goes.

---

## 👋│welcome

Posted by the bot: see [`config/texts/welcome.md`](../config/texts/welcome.md) and `/post-text name:welcome`.

---

## 📜│rules

Posted by the bot: see [`config/texts/rules.md`](../config/texts/rules.md) and `/post-text name:rules`.

---

## 🛟│responsible-gaming

Posted by the bot: see [`config/texts/responsible-gaming.md`](../config/texts/responsible-gaming.md) and `/post-text name:responsible-gaming`.

---

## Ideas for the first posts

- **📢│announcements:** "The Flush.io community is open!", with what members can do here and a link to #👋│welcome.
- **🎉│giveaways-and-events:** a launch giveaway. Remind people that rewards need the email registration (rule 7).
- **🐞│bug-reports / 💡│suggestions:** a pinned post by the team with an example of a good post. The posting guidelines are already set by `/setup-server`.
