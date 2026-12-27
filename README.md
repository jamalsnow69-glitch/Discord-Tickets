# Ticketly v3

Run one React website and one discord.js bot for multiple Discord servers. Tickets, private conversations, settings and activity logs live in PostgreSQL. Discord and the website use the same access rules. There is no sample account or demo mode.

## Upgrade an existing Ticketly Codespace

1. Stop the Vite and bot processes. Save your changes and back up your PostgreSQL database before the first v3 start.
2. Upload `Ticketly-v3.zip` to your existing project root. Run the following from that root with Node 24.

```bash
cd /workspaces/Discord-Tickets
stage=$(mktemp -d)
unzip -q Ticketly-v3.zip -d "$stage" &&
  bash "$stage/Ticketly-v3/upgrade.sh"
```

3. Check the backup location printed by the script. It saves overwritten source and package files under a private temporary directory. This source backup does not include your database. Move it to durable private storage if you need it later. Do not commit the downloaded ZIP or a backup.
4. Start `npm start` in one terminal, then `npm run dev` in another. The first backend start adds tables, columns and indexes to the original Ticketly schema. Existing tickets retain their previous access. The bot registers the commands per server.
5. **Existing bots need Administrator (8).** An authorized admin must enable it for the Ticketly bot in Discord. Go to **Server List → Update access**, review the permission, then refresh the connections. If needed, check the bot’s role under Discord **Server Settings → Roles**. Without that permission Ticketly refuses to open the workspace and rejects commands.
6. Existing connected servers stay linked. For each new connection, use the two Discord commands below. Open **Connected Servers** and click a linked server name to open **Settings**. Configure the roles for the website and `/ticket`. Then publish a panel under **Panels**, or use the Discord command below. Verify one eligible account and one account without the usage role in a test server first.

The installer updates the React source, server modules, tests, illustration, dependencies and lockfile. It keeps your `.env`, `vite.config.js`, `vercel.json` and `render.yaml`. It retains a modular `server/index.js` that already references app, store and bot modules. For a single-file server it backs up and replaces the entry point. Review custom environment variable names and database options against `.env.example` before starting it. The script does not deploy anything.

### Manual upgrade

If the existing project has a different layout, extract the ZIP separately. Compare the old code and copy the new `src`, `public/night.png`, `server` and `test` files. Merge the dependencies and scripts from `package.json`, keep working deployment settings and run `npm install` followed by `npm run build`. The built-in database upgrade targets the previous Ticketly tables `accounts`, `servers`, `tickets`, `messages` and `events`. Compare `server/store.js` with any custom schema first. A fresh database works as well.

## How the website works

| Sidebar page | Contents |
| --- | --- |
| Connected Servers | Linked workspaces, inboxes, settings shortcuts and bot access status |
| Server List | Your Discord memberships, search, filters, installation, access updates and connection |
| Documentation | Setup guides, searchable command reference, role filters and frequently asked questions |
| API Information | Live health check, authentication details, endpoints, example requests and response codes |

Within a connected server, **Overview** shows ticket counts and recent requests. **Tickets** supports search, status filters, private conversations, claims and closing. Managers also have **Activity**, **Panels** and **Settings**. Sign out and back in to refresh your memberships after joining a server. Ticketly checks current Discord membership and roles on protected requests.

### Connect a Discord server

1. Sign in on the website and keep it open. In **Server List**, add the bot to a server where you have Manage Server. Installing the bot alone leaves the server unlinked.
2. Run `/get-key` in that server. With the same Discord account signed in, bring the website tab to the foreground. The website checks for a pending code on every page at three-second intervals. The prompt shows the server name, an eight-digit code, a copy button and the time remaining. The bot replies privately with instructions and does not echo the code.
3. Select **Copy code**. In Discord, select `/link-bot` and paste the digits into the `key` option. Keep any leading zeros. Do not post the digits in a normal message.
4. The code works only in the same server and for the same Discord user with Manage Server. After success, **Connected Servers** updates automatically. Click the server row or **Configure** to open Settings. **Open inbox** remains available, including for ordinary members.
5. If you close the prompt early, select **Show server code**. Only the newest code per account is valid. A replacement can be requested after 15 seconds. An unused code expires after five minutes or five failed attempts. Successful verification consumes the code once. Temporary codes stay only in the single Node process running both the bot and API. After a restart, request a new code. Completed connections persist in Postgres.

The website reads the session-specific `GET /api/link-status` response with caching disabled. The old `POST /api/g/:gid/connect` returns 410. Ticketly records requests, failed attempts and successful links without including codes. Never log slash command option values or link-status response bodies.

### Publish a ticket panel

Use Discord’s slash-command picker to select actual channels and roles. For example, a member with Manage Server can use

```text
/panel channel:#support support_role:@Support usage_role:@Members
```

- `channel` is a server text channel where the publisher can see and send messages. Ensure the intended members can see it.
- `support_role` can read, reply to, claim and close tickets created through this panel. Choose a trusted role. @everyone and integration-managed roles cannot be support roles.
- `usage_role` can open this panel’s form. Select @everyone only if all server members should be eligible. The bot checks the required role on both click and submission.
- The public panel shows a button. An eligible member provides a subject and description privately. They receive a private confirmation and a link to the website conversation. Ticketly does not create an extra Discord channel for each ticket.
- Members can read, reply to and close their own tickets. Server managers have access to every ticket in that server. Other support staff see tickets assigned to their current roles. Changing defaults does not reassign old tickets.
- **Settings → Default roles** covers the website and `/ticket`. These initially permit all members to open requests, with access for managers and the requester. To restrict every entry point, set the same usage role there and on each panel.
- **Settings → Ticket intake** pauses new tickets everywhere and limits active tickets per member. The limit counts Open and In progress across all panels, commands and the website. Zero means unlimited. Existing conversations remain accessible.
- **Settings → Panel appearance** changes the title, description, button and embed color for future panels. **Panels** previews, publishes, links to and disables active panels. Disable an old panel and publish its replacement to change the roles or message. Disabling rejects outstanding submissions, including when Discord can no longer edit the message.

### Discord commands

| Command | Purpose |
| --- | --- |
| `/get-key` | Display an eight-digit code on the signed-in website |
| `/link-bot key` | Verify the code and activate the server |
| `/panel channel support_role usage_role` | Publish a ticket panel as a server manager |
| `/ticket subject message` | Open a request using the server defaults |
| `/tickets` | List the ten newest accessible tickets |
| `/thread id` | Read the latest part of a conversation |
| `/reply id message` | Send a private reply |
| `/claim id` | Claim an unassigned ticket as a manager or matching support member |
| `/close id` | Close a ticket and keep the history |

The app updates commands of the same names and preserves unrelated commands. Command responses are ephemeral. The published panel itself is visible to the chosen channel.

## Fresh installation

Open the extracted project in GitHub Codespaces with Node 24. Run `npm ci`. If needed, use `nvm install 24 && nvm use 24` first.

| Component | Development | Production |
| --- | --- | --- |
| React and Vite | Port 5173 | Vercel builds `dist` |
| Express and Discord bot | Port 8356 | One Render web service using `PORT=8356` |
| Database | Reachable PostgreSQL database | Render Postgres internal URL in the same region |

Vite proxies relative `/api` requests from 5173 to 8356. In production Vercel forwards those requests to Render over HTTPS. The bot uses an outbound Discord Gateway connection. Leave the Discord Interactions Endpoint URL blank.

1. In the [Discord Developer Portal](https://discord.com/developers/applications), create one application with a bot. Enable Guild Install for `bot` and `applications.commands` and select Administrator. Enable Public Bot for other communities to install it. Leave Requires OAuth2 Code Grant off for the bot install. The only Gateway intent used is Guilds.
2. The invite requests Administrator, integer 8. This grants all permissions and bypasses channel restrictions. Install only a bot you trust. Keep the token private.
3. Under OAuth2, register the website origin plus `/api/callback`. For a Codespace use the URL printed below. For localhost use `http://localhost:5173/api/callback`. The sign-in scopes are `identify guilds`. First sign-in creates the account.
4. Use the Render **external** Postgres URL for Codespaces with the full hostname, approved network access and TLS. A Render internal hostname is only reachable within the appropriate Render private network. Set `sslmode=verify-full` for a TLS database with a trusted server certificate if the provider URL omits TLS settings. Preserve any existing connection parameters.

```bash
cp -n .env.example .env
echo "https://${CODESPACE_NAME}-5173.app.github.dev/api/callback"
node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
```

Replace every placeholder in `.env`, including `SESSION_SECRET` with the generated random value. Use Codespaces secrets or a local ignored `.env`. Keep credentials out of browser code and variables beginning with `VITE_`.

| Variable | Value |
| --- | --- |
| APP_URL | Exact website origin, such as `https://YOUR-CODESPACE-5173.app.github.dev` |
| ALLOWED_ORIGINS | Optional comma-separated list of additional trusted website origins |
| DISCORD_CLIENT_ID | Discord application ID |
| DISCORD_CLIENT_SECRET | OAuth2 client secret |
| DISCORD_BOT_TOKEN | Bot token for the same application |
| SESSION_SECRET | Random string from the command above |
| DATABASE_URL | PostgreSQL connection string |
| PORT | Optional API port; defaults to `8356` |

Run `npm start` and `npm run dev` in separate terminals. Open port 5173 in your browser. You can keep port 8356 unforwarded. Open **API Information** to check the database and bot. Sign in, select **Server List → Add bot**, authorize the installation and run `/get-key` in Discord. Copy the code on the website and submit it to `/link-bot` in the same server. Sign out and back in if Discord membership changed. A private Codespace is suitable for your own testing. Other Discord members need a website they can access.

## Deploy to Vercel and Render

1. Put the project contents in your repository root. Include the lockfile and dotfiles. Keep `.env` and local backups private.
2. Import the repo into [Vercel](https://vercel.com/new). Choose Vite with `npm run build` and `dist` as the output directory. Obtain the production website origin.
3. In [Render](https://dashboard.render.com/) use a Blueprint from `render.yaml`, or create one Node web service with `npm ci --omit=dev` and `npm start`. Set `PORT=8356`, supply the environment values above, use the internal database URL and set APP_URL to the Vercel origin. Use one bot process per Discord application. The included free plan settings are for development. Use an always-on service and persistent database with backups for continuous support.
4. Replace `https://YOUR-SERVICE.onrender.com` in `vercel.json` with the real Render HTTPS origin. Preserve the `/api/:path*` rewrite. Do not append `:8356` to the public domain. Deploy Vercel after this change.
5. Register `https://YOUR-VERCEL-DOMAIN/api/callback` in Discord OAuth2. The Vercel origin, APP_URL and Discord redirect must agree. Verify `/api/health` and Discord sign-in. Stop the development bot or give it a separate application before starting production.

## Logs, privacy and testing

- Each ticket creation, reply, claim and closure records the actor, time, server, source and ticket ID. Message contents live in the conversation. Server connections, changed settings, panel publication and disablement, exports, bot install/removal events received by the process and selected failures are logged.
- Managers see the latest 500 server events under **Activity** and can export that server’s full event history as JSON. Click the sidebar profile to see the latest 50 personal account events. Ordinary Discord chat, unrelated DMs, passwords, OAuth tokens, bot tokens and cookies are excluded from these logs.
- The optional notification channel must be hidden from @everyone. Review all roles that can read it. Notifications contain only the action, ticket ID and link. The inbox polls for updates every 15 seconds while visible. Removing the bot disconnects the server when the removal event is received. History remains in PostgreSQL. Set a data retention policy before accepting real support requests.
- `npm test` runs offline checks for the API's same-origin JSON mutation gate. It does not connect to Discord or PostgreSQL.

## Source map

- `src/App.jsx` handles navigation. `src/components` contains the sidebar, header, inbox, activity, conversation, metrics and shared controls. `src/pages` contains server discovery, workspaces, settings, panels, documentation and API information.
- `src/style.css`, `src/workspace.css` and `public/night.png` provide the theme. Icons are from Lucide, the font is Inter and fallback avatars use [DiceBear Pixel Art](https://www.dicebear.com/styles/pixel-art/) under CC0.
- `server/index.js` starts Express, Postgres and discord.js. `server/app.js` handles OAuth, sessions and routes. `server/access.js` checks permissions. `server/store.js` defines the schema and transactions. `server/bot.js` registers Discord commands, `server/linking.js` handles server linking and `server/panels.js` implements the panel, button and modal.

[Discord permissions](https://docs.discord.com/developers/topics/permissions) · [Discord OAuth2](https://docs.discord.com/developers/topics/oauth2) · [Codespaces port forwarding](https://docs.github.com/en/codespaces/developing-in-a-codespace/forwarding-ports-in-your-codespace) · [Vercel rewrites](https://vercel.com/docs/routing/rewrites) · [Render web services](https://render.com/docs/web-services)
