# Ticketly

Ticketly runs a React dashboard and one Discord bot for multiple servers. The API and bot share one Node.js process and PostgreSQL database. All existing and newly linked servers start on Free unless a grant is active.

## Upgrade an existing installation

1. Save your local changes, back up PostgreSQL, and stop the development server and bot. Extract the release separately. Keep your own `.env`, hosting configuration, domain and database connection.
2. From the root of an existing Discord-Tickets checkout with Node.js 24, run `bash /path/to/Discord-Tickets/upgrade.sh` using the script in the **extracted release**. It backs up the source files it replaces and the package files in a temporary folder, installs dependencies, builds and runs tests. Save that backup elsewhere before deleting a Codespace. It leaves your environment and hosting files unchanged.
3. For a manual upgrade, merge `src/`, `server/`, **`shared/`**, `test/`, `public/`, `index.html` and the package files into the project root. Keep your own deployment settings. Run `npm ci` and `npm run build`. Compare `.env.example` with your existing environment.
4. Restart the backend with `npm start`. The startup schema in `server/store.js` and `server/plans.js` adds the subscription, redemption, XP and staff note tables, plus ticket priority. Existing ticket tables stay in place. Deploy the dashboard and backend together or run `npm run dev` in a second terminal.

Keep `shared/features.js` in the same relative location in both builds. The dashboard and backend read its feature definitions. No new paid service or payment provider is required.

## Manage a server plan

A server manager can open **Subscriptions**, choose a linked server, select Plus or Premium, enter a discount code and choose **Apply code**. The API rechecks Discord membership and Manage Server permissions. A plan belongs to one Discord server ID. Members keep access to the base ticket system on every tier.

| Plan | Included |
| --- | --- |
| Free | Ticket creation, private conversations, support assignments, Discord panels, staff replies and closure, role controls and activity history |
| Plus | Free, anti-nuke, anti-phishing, anti-bot and message XP with `/rank` |
| Premium | Plus and the 20 additional features below |

Paid checkout is disabled. The page reads “Subscriptions Unavailable. Trying Using a Discount Code for a Free Trial”. No card details are collected and no charge or automatic renewal takes place.

### Codes and expiry

- The supplied permanent code is already configured for both Plus and Premium. Only its SHA-256 digest is in the backend. Select Premium to activate the entire feature set indefinitely. A permanent Plus server can use the same code again to upgrade. A monthly code cannot shorten a permanent grant.
- Anyone who has the code and manages a linked server can activate it there. Keep it private. Set `TICKETLY_LIFETIME_SHA256=disabled` to block future permanent grants or set a replacement 64-character lowercase SHA-256 digest to rotate it. This leaves existing grants intact.
- To issue trials, generate separate private codes. Set `TICKETLY_TRIAL_CODES` on the backend to a JSON array, then restart. The default list is empty. Replace **both** placeholders before using this example. In a host environment editor, use just the JSON value without the outer single quotes.

```dotenv
TICKETLY_TRIAL_CODES='[{"plan":"Plus","code":"REPLACE_WITH_RANDOM_PLUS_CODE"},{"plan":"Premium","code":"REPLACE_WITH_RANDOM_PREMIUM_CODE"}]'
```

Generate a random code locally with `node -e "console.log(require('node:crypto').randomBytes(24).toString('hex'))"`. Use distinct 8–180 character strings. Never put codes in `VITE_` variables, public files, query strings or logs.

- Each trial code works once per server. A second distinct code for the same tier adds one calendar month. An upgrade from monthly Plus to monthly Premium starts a fresh month. An active Premium grant cannot be downgraded with a Plus trial.
- Expiry restores Free automatically. Existing tickets remain usable. Stored XP and private notes remain in PostgreSQL. A new grant after expiry starts with the optional rules disabled. Redemptions are rate limited by user and server.

## Configure features

Use **Features** in the server workspace, choose a section, enable individual features and save. All features start off. Settings are validated on the server. If another manager saves first, reload and review their changes before saving.

| Plus feature | Behavior |
| --- | --- |
| Anti-nuke | Watches audit events for rapid deletions of channels or roles, bans, kicks and webhook creation by the same account. Set a threshold, time window and exempt IDs. The owner and Ticketly are exempt. |
| Anti-phishing | Flags configured blocked domains, some Discord lookalikes and disguised links. Trusted domains are configurable. No links are fetched. |
| Anti-bot | Checks bot additions against allowed bot IDs. Choose logging or removal of unapproved bots. |
| Message XP | Configure XP per eligible message, cooldown and ignored channel IDs. Each 100 XP earns one level. Check `/rank`. |

Start protection rules in **Log only** and review **Activity**. Automatic actions are opt-in. Anti-nuke reacts after Discord reports events and cannot undo damage. It can remove only editable, unmanaged roles carrying dangerous permissions. It cannot remove an owner or act above Ticketly’s role. Anti-bot can only kick a kickable bot after it joins. Link detection is heuristic. Short detection windows reset on restart.

### Premium additions

| Section | Features |
| --- | --- |
| Ticket tools (8) | Automatic receipt, per-member ticket cooldown, custom website categories, saved replies, urgent priority, private staff notes, reopen, plain text transcript downloads |
| Message rules (7) | Message flood, repeated text, mention limits, Discord invite filtering, blocked phrases, attachment extensions, excessive capitals |
| Community (5) | Welcome messages, farewell messages, exact-phrase automatic answers, `/leaderboard`, level announcements |

Use the server’s **Tickets** tab for priority sorting and staff tools. Select a ticket to use notes, saved replies or exports. Only the assigned support role has staff access. Notes are excluded from conversations and transcripts. Reopening respects intake and active ticket limits. XP announcements and the leaderboard require Message XP. Channel messages suppress mentions. Put each ID, domain, category, extension, phrase or saved reply on a separate line in list fields.

### Discord setup for optional features

Enable each required privileged intent under **Bot → Privileged Gateway Intents** in the [Discord Developer Portal](https://discord.com/developers/applications) before turning on its backend flag. Restart the backend after changing flags. Enabling an unavailable intent can prevent login.

| Backend setting | Discord intent | Used by |
| --- | --- | --- |
| `TICKETLY_MESSAGE_CONTENT=true` | Message Content | Anti-phishing, repeated text, invite, phrase, file and capitals rules, automatic answers |
| `TICKETLY_MEMBERS=true` | Server Members | Welcome and farewell messages |

These flags default to false so existing installs can start. The client also requests Guilds, Guild Messages and Guild Moderation. Keep one running backend instance. Pending server link codes and short moderation windows live in memory. Sidebar **Bot uptime** measures elapsed time for this bot/API process and resets at restart. Gateway reconnects do not reset it. There are no service availability badges.

## Fresh installation

1. Use Node.js 24 and PostgreSQL. From this folder run `npm ci`. Copy `.env.example` to a local, ignored `.env` and replace its placeholders. Generate a session secret with `node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"`.
2. In the Discord Developer Portal, configure a bot with Guild Install, `bot` and `applications.commands`. This project checks for Administrator (8), which is broad access. Install only in a server where you trust the operator. Enable Public Bot if other servers should install it.
3. Set `APP_URL` to the website origin without a path. Register that exact origin followed by `/api/callback` under OAuth2. For local development use `http://localhost:5173/api/callback`. For Codespaces use `https://YOUR-CODESPACE-5173.app.github.dev/api/callback` and the corresponding HTTPS origin.
4. Set `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` and `DISCORD_BOT_TOKEN` for the same application. Use a random `SESSION_SECRET` of at least 32 characters. Set `DATABASE_URL` to a reachable PostgreSQL connection string. `ALLOWED_ORIGINS` accepts additional trusted website origins separated by commas.
5. Run `npm start` and `npm run dev` in separate terminals. Open port 5173. Vite proxies `/api` to port 8356. Sign in with Discord, open **Server List** and add Ticketly to your server.
6. Use `/get-key` in Discord with the same account. Enter the website’s eight-digit code with `/link-bot key` in that server within five minutes. These connection codes are separate from plan codes.
7. In **Connected Servers → Configure**, choose a default support role for website and `/ticket` requests. The optional usage role limits who can open tickets. Configure panels independently in **Panels** or via `/panel`. Role changes apply to new tickets. Managers also need the appropriate support role to read other users’ private tickets.
8. Use `/tickets` and `/thread` to reach a conversation. Owners and assigned staff can reply using `/reply`. Support staff can use `/claim` and `/close`. Website support staff can use **Access Tickets** to find assigned open conversations.

## Hosting

Build the frontend with `npm run build` and serve `dist`. The repository’s `vercel.json` contains its existing Render destination. Check that this is your trusted API host before deployment. Use the same website origin for OAuth and `APP_URL`. Keep the bot, session, database and promotion secrets on the backend only. The Render service uses `npm ci --omit=dev`, `npm start` and the generic `/api/health` check. A sleeping backend cannot process Discord events. The Vite proxy is for development.

## Verification

Run `npm test` and `npm run build`. To include PostgreSQL integration tests, set `TICKETLY_TEST_DATABASE_URL` to a disposable database where the test account can create a schema. The suite creates and drops its own randomly named schema. Without this variable, database tests are skipped. Discord event tests use simulated events. Validate role hierarchy and moderation behavior in a private test guild before enabling enforcement.

