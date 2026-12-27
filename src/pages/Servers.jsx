import { useState } from 'react'
import { Search, Plus, RefreshCw, Server, Settings, ExternalLink, ShieldCheck } from 'lucide-react'
import { deskURL } from '../api'
import { SignIn, ServerIcon } from '../components/Chrome'

export default function Servers({ connected, me, busy, refresh, requested }) {
  const [q, search] = useState('')
  const [filter, setFilter] = useState('')
  if (!me?.user)
    return (
      <section className="hero">
        <h1>{connected ? 'Connected Servers' : 'Server List'}</h1>
        <p>Sign in to find your Discord communities and manage tickets.</p>
        <SignIn />
      </section>
    )
  const list = me.guilds.filter((g) => !connected || g.connected)
  const items = list.filter(
    (g) =>
      g.name.toLowerCase().includes(q.toLowerCase()) &&
      (!filter ||
        (filter === 'manage'
          ? g.manage
          : filter === 'joined'
            ? g.connected
            : g.manage && g.admin && !g.connected)),
  )
  return (
    <>
      <div className="hero">
        <h1>{connected ? 'Connected Servers' : 'Server List'}</h1>
        <p>
          {connected
            ? 'Choose a server to open its settings or view its tickets.'
            : 'Add the bot, then link your server with a private code.'}
        </p>
        {connected ? (
          <a className="btn primary" href="/#servers">
            <Plus size={18} />
            Connect server
          </a>
        ) : (
          <button disabled={busy} className="primary" onClick={refresh}>
            <RefreshCw />
            Refresh connections
          </button>
        )}
      </div>
      {requested && (
        <div className="note">
          This server isn’t available yet. Check membership, installation, and the bot’s Administrator
          permission.
        </div>
      )}
      {!connected && (
        <div className="note linkSteps">
          <strong className="row">
            <ShieldCheck /> Link a server
          </strong>
          <span>
            1. Add the bot with Administrator (8). Keep Ticketly open and use the same Discord account.
          </span>
          <span>
            2. Run <code>/get-key</code> in the server. Your eight-digit code will appear here.
          </span>
          <span>
            3. Run <code>/link-bot</code> in that server and enter the code as <code>key</code> within
            five minutes.
          </span>
        </div>
      )}
      <section className="card">
        <div className="bar tools">
          <h2>
            {connected ? 'Your workspaces' : 'Discord servers'}{' '}
            <span className="num">{items.length}</span>
          </h2>
          <label className="search">
            <Search size={17} />
            <input
              aria-label="Find a server"
              value={q}
              onChange={(e) => search(e.target.value)}
              placeholder="Find a server…"
              type="search"
            />
          </label>
          <select aria-label="Filter servers" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="">All servers</option>
            <option value="manage">I manage</option>
            {!connected && (
              <>
                <option value="joined">Connected</option>
                <option value="available">Ready to connect</option>
              </>
            )}
          </select>
        </div>
        {items.map((g) => (
          <div key={g.id} className={'serverRow' + (g.connected && g.admin ? ' linkedRow' : '')}>
            <ServerIcon guild={g} />
            <div className="serverName">
              <h3>
                {g.connected && g.admin ? (
                  <a className="serverTitle" href={deskURL(g.id, g.manage ? 'settings' : 'overview')}>
                    {g.name}
                  </a>
                ) : (
                  g.name
                )}
              </h3>
              <small>{g.manage ? 'Server manager' : 'Member'}</small>
            </div>
            <span
              className={'badge ' + (g.connected && g.admin ? 's3' : g.bot && !g.admin ? 's2' : 's0')}
            >
              {g.connected && g.admin
                ? 'Connected'
                : g.bot && !g.admin
                  ? 'Needs Administrator'
                  : g.bot
                    ? 'Bot installed'
                    : g.connected
                      ? 'Bot unavailable'
                      : 'Not connected'}
            </span>
            <div className="row control">
              {!me.online ? (
                <small>Bot offline</small>
              ) : g.connected && g.admin ? (
                <>
                  {g.manage && (
                    <a
                      className="btn primary"
                      href={deskURL(g.id, 'settings')}
                      aria-label={'Configure ' + g.name}
                    >
                      <Settings size={16} />
                      Configure
                    </a>
                  )}
                  <a className="btn" href={deskURL(g.id)}>
                    Open inbox
                  </a>
                </>
              ) : !g.manage ? (
                <small>Ask a manager</small>
              ) : !g.admin ? (
                <a className="btn" target="_blank" rel="noreferrer" href={g.invite}>
                  <ExternalLink size={16} />
                  {g.bot ? 'Update access' : 'Add bot'}
                </a>
              ) : (
                <small>
                  Run <code>/get-key</code> in Discord
                </small>
              )}
            </div>
          </div>
        ))}
        {!items.length && (
          <div className="blank">
            <Server />
            <h3>
              {list.length
                ? 'No matching servers'
                : connected
                  ? 'Connect your first server'
                  : 'No Discord servers found'}
            </h3>
            {!list.length && connected ? (
              <a className="btn" href="/#servers">
                Browse Server List
              </a>
            ) : (
              <p>Try a different filter or sign in again to refresh Discord membership.</p>
            )}
          </div>
        )}
      </section>
      <small>Joined a new server? Sign out and back in to refresh your Discord membership.</small>
    </>
  )
}
