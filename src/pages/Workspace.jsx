import { useEffect, useState } from 'react'
import { Plus, Settings, PanelsTopLeft, History, LayoutDashboard, Ticket } from 'lucide-react'
import { api, errorText } from '../api'
import { ServerIcon } from '../components/Chrome'
import { statuses } from '../components/Widgets'
import TicketDialog from '../components/TicketDialog'
import { Inbox, Activity } from '../components/Inbox'
import Configuration from './Configuration'

const views = [
  ['overview', 'Overview', LayoutDashboard],
  ['tickets', 'Tickets', Ticket],
  ['activity', 'Activity', History],
  ['panels', 'Panels', PanelsTopLeft],
  ['settings', 'Settings', Settings],
]
export default function Workspace({ guild, tab }) {
  const path = '/g/' + guild.id
  const [data, setData] = useState(null),
    [current, open] = useState(null),
    [messages, show] = useState([])
  const [busy, setBusy] = useState(false),
    [error, fail] = useState(''),
    [revision, refresh] = useState(0)
  const [filter, setFilter] = useState(statuses[0])
  const menu = data?.manage ? views : views.slice(0, 2)
  const page = menu.some(([key]) => key === tab) ? tab : 'overview'
  const ticket = data?.tickets.find((t) => t.id === current)
  useEffect(() => {
    let live = true,
      timer
    async function load() {
      try {
        const next = await api(path)
        if (!live) return
        setData(next)
        const deep = Number(new URLSearchParams(location.search).get('ticket'))
        if (deep) {
          history.replaceState(null, '', '/?server=' + guild.id + location.hash)
          if (next.tickets.some((t) => t.id === deep)) open(deep)
          else fail('This ticket is unavailable for your account.')
        }
        if (Number.isInteger(current)) {
          if (!next.tickets.some((t) => t.id === current)) {
            open(null)
            show([])
            fail('This ticket is unavailable.')
            return
          }
          const thread = await api(path + '/messages/' + current)
          if (live) show(thread)
        }
      } catch (e) {
        if (!live) return
        if ([401, 403, 409, 503].includes(e.status)) {
          setData(null)
          show([])
          open(null)
        }
        fail(errorText(e))
      } finally {
        if (live) timer = setTimeout(tick, 15000)
      }
    }
    function tick() {
      if (document.hidden) timer = setTimeout(tick, 15000)
      else load()
    }
    load()
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [path, current, revision])
  function inspect(id) {
    if (!busy) {
      fail('')
      show([])
      open(id)
    }
  }
  async function act(action, body = {}, form) {
    if (busy) return
    setBusy(true)
    fail('')
    try {
      const out = await api(path + '/' + action, { ...body, id: current })
      form?.reset()
      if (action === 'open') open(out.id)
      refresh((r) => r + 1)
    } catch (e) {
      fail(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  const err = error && (
    <div role="alert" className="error">
      {error}{' '}
      <button
        onClick={() => {
          fail('')
          refresh((r) => r + 1)
        }}
      >
        Retry
      </button>
    </div>
  )
  if (!data) return err || <p className="empty">Loading server…</p>
  return (
    <>
      <section className="hero workspaceHero">
        <div className="row">
          <ServerIcon guild={guild} />
          <h1>{guild.name}</h1>
        </div>
        <p>
          {data.manage ? 'Server manager' : 'Member'} ·{' '}
          {data.intake ? 'Accepting tickets' : 'Intake paused'}
        </p>
        {data.mayOpen ? (
          <button className="primary" onClick={() => inspect('new')}>
            <Plus />
            New ticket
          </button>
        ) : (
          <small>
            {data.intake
              ? 'A usage role is required to open tickets here.'
              : 'Existing tickets are still available.'}
          </small>
        )}
      </section>
      <div className="tabs" aria-label="Server sections">
        {menu.map(([key, name, Icon]) => (
          <a
            key={key}
            href={'#' + key}
            className={page === key ? 'chosen' : ''}
            aria-current={page === key ? 'page' : undefined}
            onClick={() => setFilter(statuses[0])}
          >
            <Icon size={17} />
            {name}
          </a>
        ))}
      </div>
      {!current && err}
      {['tickets', 'overview'].includes(page) && (
        <Inbox
          key={page}
          overview={page === 'overview'}
          rows={data.tickets}
          open={inspect}
          {...{ filter, setFilter }}
        />
      )}
      {page === 'activity' && <Activity guild={guild} events={data.events} open={inspect} />}
      {['panels', 'settings'].includes(page) && (
        <Configuration key={page} guild={guild} page={page} updated={() => refresh((r) => r + 1)} />
      )}
      {current && (
        <TicketDialog
          key={current}
          id={current}
          close={() => inspect(null)}
          {...{ ticket, messages, act, busy, error }}
        />
      )}
    </>
  )
}
