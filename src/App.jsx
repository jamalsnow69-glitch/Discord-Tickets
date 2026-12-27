import LinkPrompt from './components/LinkPrompt'
import { useCallback, useEffect, useState } from 'react'
import { api, errorText } from './api'
import { Header, Sidebar, sections } from './components/Chrome'
import { Documentation, ApiInformation } from './pages/Resources'
import Servers from './pages/Servers'
import Workspace from './pages/Workspace'
import './workspace.css'

const requested = new URLSearchParams(location.search).get('server')
export default function App() {
  const [me, setMe] = useState(null),
    [busy, setBusy] = useState(true)
  const [error, report] = useState(
    location.search.includes('denied') ? 'Sign-in was cancelled or expired. Try again.' : '',
  )
  const [hash, setHash] = useState(location.hash.slice(1)),
    [nav, setNav] = useState(false)
  const [online, setOnline] = useState(null)
  const refresh = useCallback(async () => {
    setBusy(true)
    try {
      const m = await api('/me')
      setMe(m)
      if (!location.search.includes('denied')) report('')
      if (m.user) setOnline(m.online)
      else setOnline((await api('/health')).bot)
    } catch (e) {
      report(errorText(e))
    } finally {
      setBusy(false)
    }
  }, [])
  useEffect(() => {
    refresh()
    const change = () => {
      setHash(location.hash.slice(1))
      window.scrollTo(0, 0)
      if (innerWidth <= 850) setNav(false)
    }
    window.addEventListener('hashchange', change)
    return () => window.removeEventListener('hashchange', change)
  }, [refresh])
  const current = me?.guilds?.find((g) => g.id === requested)
  const section = sections.some(([id]) => id === hash)
    ? hash
    : requested || me?.user
      ? 'connected'
      : 'docs'
  const workspace = requested && section === 'connected' && hash !== 'connected'
  const guild = workspace && current?.connected && current.admin ? current : null
  function go(id) {
    if (requested) location.assign('/#' + id)
    else {
      location.hash = id
      if (innerWidth <= 850) setNav(false)
    }
  }
  return (
    <div className={'app ' + (nav ? 'toggle' : '')}>
      {nav && <div className="shade" onClick={() => setNav(false)} />}
      {me?.user && <LinkPrompt key={me.user.id} me={me} refresh={refresh} />}
      <Sidebar {...{ me, section, go, online, report }} />
      <main>
        <Header {...{ me, guild, section, refresh, busy }} toggle={() => setNav(!nav)} />
        <article>
          {error && (
            <div role="alert" className="error between">
              {error}{' '}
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
          {section === 'docs' ? (
            <Documentation />
          ) : section === 'api' ? (
            <ApiInformation />
          ) : busy && !me ? (
            <p className="empty">Loading your servers…</p>
          ) : guild ? (
            <Workspace key={guild.id} guild={guild} tab={hash || 'overview'} />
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
