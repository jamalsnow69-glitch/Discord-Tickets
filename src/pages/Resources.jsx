import { useEffect, useRef, useState } from 'react'
import {
  BookOpen,
  Search,
  PanelsTopLeft,
  ShieldCheck,
  ChevronRight,
  Link2,
  Terminal,
} from 'lucide-react'
import { Copy } from '../components/Chrome'
import { Modal } from '../components/Widgets'

const guides = [
  [
    'Connect a server',
    'Install the bot and link a community.',
    Link2,
    [
      [
        'Sign in with Discord',
        'The first sign-in registers your account. Open Server List and select a community you manage.',
      ],
      [
        'Authorize the bot',
        'Choose Add bot. Administrator (8) grants access across the server, including private channels. Approve only if you trust the installation.',
      ],
      [
        'Finish linking',
        'Run /get-key in your Discord server. A private eight-digit code appears on this website. Run /link-bot in that same server and paste the code into the key field within five minutes. Select the server in Connected Servers to open Settings.',
      ],
    ],
  ],
  [
    'Create a panel',
    'Set roles and publish a Discord button.',
    PanelsTopLeft,
    [
      [
        'Choose a destination',
        'Open Connected Servers, open the inbox, then choose Panels. Select a text channel where you can send messages.',
      ],
      [
        'Choose the two roles',
        'The usage role can press the button and submit a request. The support role can read, reply to, claim and close the resulting tickets. Managers who need to handle tickets also need the support role.',
      ],
      [
        'Publish',
        'Preview the panel and click Publish to Discord. You can also run /panel in Discord. The ticket form asks for a subject and a description.',
      ],
      [
        'Manage changes',
        'To change the roles or message on an existing panel, disable it and publish a replacement. Previous tickets keep their original access rules.',
      ],
    ],
  ],
  [
    'Roles & access',
    'Control who can open and answer tickets.',
    ShieldCheck,
    [
      [
        'Members',
        'Members can view and reply to their own tickets. Support staff can close them. The usage role alone never gives access to another member’s conversation.',
      ],
      [
        'Support',
        'Support is assigned per ticket when it opens. A member with that support role can handle that ticket. Only managers can edit configuration or export the activity log.',
      ],
      [
        'Separate entry points',
        'The website and /ticket use the default roles in Settings. A panel uses the two roles chosen when it was published. To restrict all entry points, configure both.',
      ],
      [
        'Privacy',
        'Responses to commands are private. The optional Discord log channel gets action names, ticket numbers and links. Conversation text stays in the ticket.',
      ],
    ],
  ],
]
const commands = [
  ['rank', '', 'Check your message XP and level with Plus or Premium.', 'Member'],
  ['leaderboard', '', 'Show the top ten scores if enabled with Premium.', 'Member'],
  ['get-key', '', 'Show a private eight-digit code on the signed-in website.', 'Manager'],
  ['link-bot', 'key', 'Use the code in the same server within five minutes.', 'Manager'],
  ['panel', 'channel support_role usage_role', 'Publish a ticket button in a text channel.', 'Manager'],
  ['ticket', 'subject message', 'Open a private ticket using the server defaults.', 'Member'],
  ['tickets', '', 'List your ten most recent accessible tickets.', 'Member'],
  ['thread', 'id', 'Read the latest part of a ticket conversation.', 'Participant'],
  ['reply', 'id message', 'Reply to an active ticket.', 'Participant'],
  ['claim', 'id', 'Assign an unclaimed ticket to yourself.', 'Support'],
  ['close', 'id', 'Close a ticket and keep its history.', 'Support'],
]
const faq = [
  [
    'How do I use a discount code?',
    'Open Subscriptions and select a linked server you manage. Choose a plan, apply your code and open Features. Each feature is off until you enable and save it.',
  ],
  [
    'Why are some features disabled?',
    'Some rules need additional Discord intents. Ask the host to enable the intent indicated under that rule. Leaderboards and level announcements need Message XP.',
  ],
  [
    'Where is my link code?',
    'Use the same Discord account in Ticketly and Discord. Bring the website tab to the foreground. Select Show server code if you hid the dialog. Run /get-key again if the code expired or the bot restarted. Only the latest code for your account is valid.',
  ],
  [
    'Why is my server missing?',
    'Sign out and sign in again after joining a server. Only its managers can connect it. If Ticketly was installed before the Administrator upgrade, grant its bot role Administrator in Discord, then refresh connections.',
  ],
  [
    'Where do panel tickets appear?',
    'The website inbox and Discord commands share one private conversation. Check /tickets, then /thread with the ticket number. No separate public channel is created.',
  ],
  [
    'Why can’t I open a ticket?',
    'Check the required role, whether intake is paused, and your open-ticket limit. Closing an old ticket frees a slot.',
  ],
  [
    'How do I export my logs?',
    'Open the server inbox and choose Activity, then Export. The download contains server events. Account sign-ins are visible separately from your profile.',
  ],
  [
    'How quickly do replies appear?',
    'Your own website actions refresh immediately. The open inbox checks for Discord updates every 15 seconds while the tab is visible.',
  ],
]
export function Documentation() {
  const [q, search] = useState(''),
    [guide, show] = useState(null),
    [filter, select] = useState('')
  const ref = useRef()
  useEffect(() => {
    const key = (e) => {
      if (
        e.key === '/' &&
        !document.querySelector('dialog[open]') &&
        document.activeElement !== ref.current
      ) {
        e.preventDefault()
        ref.current.focus()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  const matches = (row) =>
    JSON.stringify(row).toLowerCase().includes(q.trim().toLowerCase().replace(/^\//, ''))
  const topics = guides.filter(([name, sub, , info]) => matches([name, sub, info]))
  const list = commands.filter((r) => matches(r) && (!filter || filter === r[3]))
  const questions = faq.filter(matches)
  return (
    <>
      <div className="hero docsHero">
        <h1>Documentation</h1>
        <p>Find a guide, a Discord command, or a quick answer.</p>
        <label className="search">
          <Search size={18} />
          <input
            ref={ref}
            type="search"
            aria-label="Search documentation"
            placeholder="Search documentation…"
            value={q}
            onChange={(e) => search(e.target.value)}
          />
          <kbd>/</kbd>
        </label>
      </div>
      {!!topics.length && (
        <section className="guides">
          {topics.map(([name, sub, Icon, info]) => (
            <button
              className={'card guide s' + guides.findIndex((t) => t[0] === name)}
              key={name}
              onClick={() => show({ name, info })}
            >
              <span className="tile">
                <Icon />
              </span>
              <ChevronRight size={17} />
              <h2>{name}</h2>
              <p>{sub}</p>
            </button>
          ))}
        </section>
      )}
      {(!!list.length || !q || filter) && (
        <section className="card">
          <div className="bar tools">
            <h2 className="row">
              <Terminal size={20} />
              Command reference
            </h2>
            <select aria-label="Filter by role" value={filter} onChange={(e) => select(e.target.value)}>
              <option value="">All roles</option>
              {['Manager', 'Member', 'Participant', 'Support'].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </div>
          {list.map(([name, params, desc, role]) => (
            <div className="command" key={name}>
              <div className="cmd">
                <code>/{name}</code>
                {params && params.split(' ').map((s) => <kbd key={s}>{s}</kbd>)}
              </div>
              <p>{desc}</p>
              <span
                className={'badge ' + (role === 'Manager' ? 's0' : role === 'Support' ? 's2' : 's1')}
              >
                {role}
              </span>
            </div>
          ))}
          {!list.length && <p className="empty">No matching commands.</p>}
        </section>
      )}
      {!!questions.length && (
        <section className="card">
          <div className="bar row">
            <h2>Common questions</h2>
          </div>
          {questions.map(([title, text]) => (
            <details key={title}>
              <summary>
                {title}
                <ChevronRight size={18} />
              </summary>
              <p>{text}</p>
            </details>
          ))}
        </section>
      )}
      {!questions.length && !topics.length && !list.length && (
        <div className="blank">
          <BookOpen />
          <h2>No results found</h2>
          <button
            onClick={() => {
              search('')
              select('')
            }}
          >
            Clear filters
          </button>
        </div>
      )}
      {guide && (
        <Modal title={guide.name} close={() => show(null)}>
          <div className="stack">
            {guide.info.map(([title, body]) => (
              <div key={title} className="step">
                <h3>{title}</h3>
                <p>{body}</p>
              </div>
            ))}
            <a className="btn primary" href="/#servers" onClick={() => show(null)}>
              Open Server List
            </a>
          </div>
        </Modal>
      )}
    </>
  )
}

const endpoints = [
  ['GET', '/uptime', 'Public', 'Elapsed time for this Ticketly worker in seconds.'],
  [
    'GET',
    '/login',
    'Public',
    'Begin Discord authorization in a browser. The optional server query parameter preserves your destination.',
  ],
  [
    'GET',
    '/callback',
    'OAuth',
    'Discord redirect target. A matching one-time state and authorization code are required.',
  ],
  [
    'GET',
    '/me',
    'Session',
    'Your Discord profile, memberships and linked servers. Signed-out visitors receive a null user.',
  ],
  ['GET', '/account', 'Member', 'Your last 50 private account events.'],
  ['POST', '/logout', 'Member', 'End this browser session.', {}],
  [
    'GET',
    '/link-status',
    'Member',
    'Your own pending link or recent confirmation. Treat the response as private.',
  ],
  [
    'GET',
    '/g/:guild',
    'Member',
    'Visible tickets, access flags and, for managers, the 500 latest events.',
  ],
  [
    'GET',
    '/g/:guild/subscription',
    'Manager',
    'Read the current plan, expiry, feature settings and revision.',
  ],
  [
    'POST',
    '/g/:guild/subscription/redeem',
    'Manager',
    'Redeem a code for this server. Keep real codes private.',
    { plan: 'Plus', code: 'YOUR_CODE' },
  ],
  [
    'POST',
    '/g/:guild/subscription/features',
    'Manager',
    'Replace all enabled modules using the current revision. Omitted modules are disabled.',
    { revision: 1, settings: { leveling: { enabled: true } } },
  ],
  ['GET', '/g/:guild/tools/:id/transcript', 'Support', 'Download the conversation without staff notes.'],
  ['GET', '/g/:guild/tools/:id/notes', 'Support', 'List the latest private staff notes.'],
  [
    'POST',
    '/g/:guild/tools/:id/notes',
    'Support',
    'Add a private note.',
    { text: 'Follow up tomorrow.' },
  ],
  [
    'POST',
    '/g/:guild/tools/:id/priority',
    'Support',
    'Change the priority of an open ticket.',
    { urgent: true },
  ],
  ['POST', '/g/:guild/tools/:id/reopen', 'Support', 'Move a closed ticket back into the queue.', {}],
  ['GET', '/g/:guild/messages/:id', 'Participant', 'Read a conversation you own or support.'],
  [
    'POST',
    '/g/:guild/open',
    'Member',
    'Open a ticket under the website access rules.',
    { category: 'Technical', subject: 'Unable to verify', text: 'My verification link expired.' },
  ],
  ['POST', '/g/:guild/reply', 'Participant', 'Reply to a ticket.', { id: 42, text: 'I can help.' }],
  ['POST', '/g/:guild/claim', 'Support', 'Claim an unassigned ticket you support.', { id: 42 }],
  ['POST', '/g/:guild/close', 'Support', 'Lock the ticket and retain its history.', { id: 42 }],
  [
    'GET',
    '/g/:guild/events',
    'Manager',
    'Export the complete server activity log. The export is recorded.',
  ],
  [
    'GET',
    '/g/:guild/config',
    'Manager',
    'Read settings, available roles, channel choices and active panels.',
  ],
  [
    'POST',
    '/g/:guild/settings',
    'Manager',
    'Replace the server defaults. Use Discord snowflakes as strings. An open limit of 0 is unlimited.',
    {
      channel: null,
      support_role: null,
      usage_role: null,
      intake: true,
      open_limit: 3,
      title: 'Support',
      description: 'Open a private ticket.',
      button: 'Create ticket',
      color: '#875BFA',
    },
  ],
  [
    'POST',
    '/g/:guild/panels',
    'Manager',
    'Publish a panel to a Discord text channel using saved defaults.',
    { channel: 'CHANNEL_ID', support_role: 'SUPPORT_ROLE_ID', usage_role: 'USAGE_ROLE_ID' },
  ],
  [
    'POST',
    '/g/:guild/panels/:panel/disable',
    'Manager',
    'Stop new submissions from this panel. Existing conversations stay accessible.',
    {},
  ],
]
export function ApiInformation() {
  const [filter, select] = useState('')
  const [q, search] = useState('')
  const list = endpoints.filter(
    ([method, path, role, desc]) =>
      (!filter || method === filter) &&
      [path, role, desc].join(' ').toLowerCase().includes(q.trim().toLowerCase()),
  )
  return (
    <>
      <h1>API Information</h1>
      <div className="apiCards">
        <section className="card inner stack">
          <h2>Base URL</h2>
          <div className="between wrap">
            <code>{location.origin}/api</code>
            <Copy value={location.origin + '/api'} />
          </div>
        </section>
        <section className="card inner stack">
          <h2>Authentication</h2>
          <p>
            This is the website’s same-origin API. Sign in with Discord for a session cookie. POST
            requests require JSON and the configured website origin.
          </p>
          <small>Never send the bot token from a browser. There are no public API keys.</small>
        </section>
      </div>
      <section className="card">
        <div className="bar tools">
          <h2>
            Endpoints <span className="num">{list.length}</span>
          </h2>
          <label className="search">
            <Search size={17} />
            <input
              placeholder="Find an endpoint…"
              type="search"
              aria-label="Search endpoints"
              value={q}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          <select aria-label="HTTP method" value={filter} onChange={(e) => select(e.target.value)}>
            <option value="">All methods</option>
            <option>GET</option>
            <option>POST</option>
          </select>
        </div>
        {list.map(([method, path, role, desc, body]) => {
          const code =
            method === 'GET'
              ? "fetch('/api" + path + "')"
              : "fetch('/api" +
                path +
                "', {\n  method: 'POST',\n  headers: { 'Content-Type': 'application/json' },\n  body: JSON.stringify(" +
                JSON.stringify(body, null, 2) +
                ')\n})'
          return (
            <details className="endpoint" key={method + path}>
              <summary>
                <span className={'badge ' + (method === 'GET' ? 's3' : 's1')}>{method}</span>
                <code>/api{path}</code>
                <small>{role}</small>
                <ChevronRight size={17} />
              </summary>
              <p>{desc}</p>
              {!['/callback', '/login', '/link-status'].includes(path) && (
                <div className="snippet">
                  <Copy value={code} />
                  <pre>{code}</pre>
                </div>
              )}
            </details>
          )
        })}
        {!list.length && <p className="empty">No matching endpoints.</p>}
      </section>
      <section className="card inner stack">
        <h2>Response codes</h2>
        <p>
          400 · Check input fields. 401 · Sign in again. 403 · Check permissions. 404 · The ticket or
          panel is unavailable. 409 · Refresh to see the latest state. 503 · Try again later.
        </p>
        <small>
          Replace :guild and :panel with their IDs and :id with a ticket number. Requests are relative to
          the website, including when Vite proxies port 5173 to 8356.
        </small>
      </section>
    </>
  )
}
