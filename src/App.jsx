import LinkPrompt from './components/LinkPrompt'
import { useCallback, useEffect, useState } from 'react'
import { api, errorText } from './api'

import {
  Header,
  Sidebar,
  sections,
  SignIn,
} from './components/Chrome'

import {
  Documentation,
  ApiInformation,
} from './pages/Resources'

import Servers from './pages/Servers'
import Workspace from './pages/Workspace'
import AccessTickets from './pages/AccessTickets'
import TicketWorkspace from './pages/TicketWorkspace'
import TicketThread from './pages/TicketThread'

import './workspace.css'
import './tickets.css'

const params = new URLSearchParams(location.search)

const requested = params.get('server')
const legacyTicket = params.get('ticket')

const threadRoute =
  /^\/server\/(\d{1,22})\/thread\/(\d{1,10})\/?$/
    .exec(location.pathname)

const supportRoute =
  /^\/server\/(\d{1,22})\/tickets\/?$/
    .exec(location.pathname)

const isAccessPage = location.pathname === '/tickets'

export default function App() {
  const [me, setMe] = useState(null)
  const [busy, setBusy] = useState(true)

  const [error, report] = useState(
    params.has('denied')
      ? 'Sign-in was cancelled or expired. Try again.'
      : '',
  )

  const [hash, setHash] = useState(
    location.hash.slice(1),
  )

  const [nav, setNav] = useState(false)
  const [online, setOnline] = useState(null)

  const refresh = useCallback(async () => {
    setBusy(true)

    try {
      const m = await api('/me')

      setMe(m)

      if (!params.has('denied')) {
        report('')
      }

      if (m.user) {
        setOnline(m.online)
      } else {
        setOnline((await api('/health')).bot)
      }
    } catch (e) {
      report(errorText(e))
    } finally {
      setBusy(false)
    }
  }, [])

  useEffect(() => {
    // Support old ticket URLs.
    if (
      /^\d{1,22}$/.test(requested || '') &&
      /^\d{1,10}$/.test(legacyTicket || '')
    ) {
      location.replace(
        `/server/${requested}/thread/${legacyTicket}`,
      )

      return
    }

    refresh()

    const change = () => {
      setHash(location.hash.slice(1))
      window.scrollTo(0, 0)

      if (innerWidth <= 850) {
        setNav(false)
      }
    }

    window.addEventListener('hashchange', change)

    return () => {
      window.removeEventListener('hashchange', change)
    }
  }, [refresh])

  const current = me?.guilds?.find(
    g => g.id === requested,
  )

  const section =
    isAccessPage || supportRoute || threadRoute
      ? 'tickets'
      : sections.some(([id]) => id === hash)
        ? hash
        : requested || me?.user
          ? 'connected'
          : 'docs'

  const workspace =
    requested &&
    section === 'connected' &&
    hash !== 'connected'

  const guild =
    workspace &&
    current?.connected &&
    current.admin
      ? current
      : null

  function go(id) {
    if (id === 'tickets') {
      location.assign('/tickets')
      return
    }

    if (
      requested ||
      threadRoute ||
      supportRoute ||
      isAccessPage
    ) {
      location.assign('/#' + id)
      return
    }

    location.hash = id

    if (innerWidth <= 850) {
      setNav(false)
    }
  }

  function renderTickets() {
    if (busy && !me) {
      return (
        <p className="empty">
          Loading Ticketly...
        </p>
      )
    }

    if (!me?.user) {
      return (
        <div className="ticket-empty">
          <h2>Sign in to access tickets</h2>
          <p>
            Connect your Discord account to continue.
          </p>

          <SignIn />
        </div>
      )
    }

    if (threadRoute) {
      return (
        <TicketThread
          serverId={threadRoute[1]}
          ticketId={threadRoute[2]}
        />
      )
    }

    if (supportRoute) {
      return (
        <TicketWorkspace
          serverId={supportRoute[1]}
        />
      )
    }

    return <AccessTickets />
  }

  // Individual ticket owners get a standalone chatroom.
  if (threadRoute) {
    return (
      <div className="standalone-thread">
        {error && (
          <div role="alert" className="error">
            {error}
          </div>
        )}

        {renderTickets()}
      </div>
    )
  }

  return (
    <div className={'app ' + (nav ? 'toggle' : '')}>
      {nav && (
        <div
          className="shade"
          onClick={() => setNav(false)}
        />
      )}

      {me?.user && (
        <LinkPrompt
          key={me.user.id}
          me={me}
          refresh={refresh}
        />
      )}

      <Sidebar
        {...{
          me,
          section,
          go,
          online,
          report,
        }}
      />

      <main>
        <Header
          {...{
            me,
            guild,
            section,
            refresh,
            busy,
          }}
          toggle={() => setNav(!nav)}
        />

        <article>
          {error && (
            <div role="alert" className="error between">
              {error}

              <button
                disabled={busy}
                onClick={() => {
                  report('')
                  refresh()
                }}
              >
                Retry
              </button>
            </div>
          )}

          {section === 'tickets' ? (
            renderTickets()
          ) : section === 'docs' ? (
            <Documentation />
          ) : section === 'api' ? (
            <ApiInformation />
          ) : busy && !me ? (
            <p className="empty">
              Loading your servers...
            </p>
          ) : guild ? (
            <Workspace
              key={guild.id}
              guild={guild}
              tab={hash || 'overview'}
            />
          ) : (
            <Servers
              key={section}
              connected={section === 'connected'}
              me={me}
              refresh={refresh}
              busy={busy}
              requested={workspace ? requested : null}
            />
          )}
        </article>
      </main>
    </div>
  )
}