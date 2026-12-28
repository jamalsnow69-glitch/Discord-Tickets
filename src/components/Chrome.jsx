import { useEffect, useState } from 'react'

import {
  PanelLeft,
  ChevronRight,
  BookOpen,
  Server,
  Braces,
  Link2,
  LogOut,
  Copy as CopyIcon,
  Check,
  RefreshCw,
  Ticket,
  CreditCard,
} from 'lucide-react'

import { Logo, Avatar, Discord, Modal } from './Widgets'

import { api, date, errorText, loginURL } from '../api'

export const sections = [
  ['connected', 'Connected Servers', Link2],
  ['servers', 'Server List', Server],
  ['tickets', 'Access Tickets', Ticket],
  ['subscriptions', 'Subscriptions', CreditCard],
  ['docs', 'Documentation', BookOpen],
  ['api', 'API Information', Braces],
]

export function Copy({ value, label = 'Copy' }) {
  const [state, set] = useState('')

  return (
    <button
      type="button"
      className="copy"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value)
          set('Copied')
        } catch {
          set('Select text to copy')
        }

        setTimeout(() => set(''), 2100)
      }}
    >
      {state === 'Copied' ? <Check /> : <CopyIcon />}

      {state || label}
    </button>
  )
}

export function SignIn() {
  return (
    <a href={loginURL} className="btn primary">
      <Discord />
      Sign in with Discord
    </a>
  )
}

export function ServerIcon({ guild }) {
  return guild.icon ? (
    <img className="guild" src={guild.icon} alt="" />
  ) : (
    <span className="guild fallback">
      {guild.name
        .split(/\s+/)
        .map((s) => s[0])
        .join('')
        .toUpperCase()
        .slice(0, 2)}
    </span>
  )
}

function BotUptime() {
  const [seconds, setSeconds] = useState(null)
  useEffect(() => {
    const controller = new AbortController()
    let base = null
    let measured = 0
    async function sync() {
      if (document.hidden) return
      try {
        const sample = await api('/uptime', undefined, controller.signal)
        if (!controller.signal.aborted && Number.isFinite(sample.seconds)) {
          base = sample.seconds
          measured = performance.now()
          setSeconds(base)
        }
      } catch {
        base = null
        if (!controller.signal.aborted) setSeconds(null)
      }
    }
    sync()
    const poll = setInterval(sync, 60000)
    const tick = setInterval(() => {
      if (base !== null && !document.hidden)
        setSeconds(base + Math.floor((performance.now() - measured) / 1000))
    }, 1000)
    document.addEventListener('visibilitychange', sync)
    return () => {
      controller.abort()
      clearInterval(poll)
      clearInterval(tick)
      document.removeEventListener('visibilitychange', sync)
    }
  }, [])
  if (seconds === null) return null
  const days = Math.floor(seconds / 86400)
  const hms = [Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60]
    .map((n) => String(n).padStart(2, '0'))
    .join(':')
  return (
    <div className="botUptime">
      <span>Bot uptime</span>
      <time dateTime={'PT' + seconds + 'S'}>
        {days ? days + 'd ' : ''}
        {hms}
      </time>
    </div>
  )
}

export function Sidebar({ me, section, go, report }) {
  const [account, setAccount] = useState(null)
  const user = me?.user

  async function profile() {
    try {
      setAccount(await api('/account'))
    } catch (e) {
      report(errorText(e))
    }
  }

  async function logout() {
    try {
      await api('/logout', {})
      location.assign('/')
    } catch (e) {
      report(errorText(e))
    }
  }

  return (
    <aside>
      <Logo />

      <nav aria-label="Main navigation">
        {sections.map(([id, name, Icon]) => (
          <div key={id}>
            {id === 'connected' && <label>Workspace</label>}

            {id === 'docs' && <label>Resources</label>}

            <button
              onClick={() => go(id)}
              className={section === id ? 'active' : ''}
              aria-current={section === id ? 'page' : undefined}
            >
              <Icon />

              {name}

              {id === 'connected' && user && <b>{me.guilds.filter((g) => g.connected).length}</b>}
            </button>
          </div>
        ))}
      </nav>

      <div className="bottom">
        <BotUptime />
        {user ? (
          <div className="profile row">
            <button className="account" aria-label="Account activity" onClick={profile}>
              <Avatar person={user} />

              <span>
                {user.name}
                <small>Account activity</small>
              </span>
            </button>

            <button aria-label="Sign out" className="icon" onClick={logout}>
              <LogOut />
            </button>
          </div>
        ) : (
          <div className="profile">
            <small>Ticketly for Discord</small>
          </div>
        )}
      </div>

      {account && (
        <Modal title="My account activity" close={() => setAccount(null)}>
          <div className="stack">
            {account.map((e, i) => (
              <div key={i}>
                {e.action}
                <small>{date(e.created)}</small>
              </div>
            ))}
          </div>
        </Modal>
      )}
    </aside>
  )
}

export function Header({ me, guild, section, toggle, refresh, busy }) {
  const title = sections.find(([id]) => id === section)?.[1]

  return (
    <header>
      <button aria-label="Toggle sidebar" className="icon" onClick={toggle}>
        <PanelLeft />
      </button>

      <span className="crumb">
        {guild ? (
          <button className="link" onClick={() => location.assign('/#connected')}>
            Connected Servers
          </button>
        ) : ['api', 'docs'].includes(section) ? (
          'Resources'
        ) : (
          'Workspace'
        )}

        <ChevronRight size={14} />
      </span>

      <strong>{guild?.name || title}</strong>

      <div className="headrow row">
        {me?.user ? (
          <>
            <button
              className="icon"
              title="Refresh connections"
              aria-label="Refresh connections"
              onClick={refresh}
              disabled={busy}
            >
              <RefreshCw />
            </button>

            <a className="btn" href="/#servers">
              <Discord />
              My servers
            </a>
          </>
        ) : (
          <SignIn />
        )}
      </div>
    </header>
  )
}
