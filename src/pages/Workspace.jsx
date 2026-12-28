import Subscriptions from './Subscriptions'
import { useEffect, useReducer, useState } from 'react'
import { ArrowRight, Plus } from 'lucide-react'
import { api, errorText, supportURL } from '../api'
import { ServerIcon } from '../components/Chrome'
import { Avatar, ago, statuses } from '../components/Widgets'
import TicketDialog from '../components/TicketDialog'
import { Inbox, Activity } from '../components/Inbox'
import Configuration from './Configuration'

const memberTabs = ['overview', 'tickets']
const managerTabs = [...memberTabs, 'activity', 'panels', 'settings', 'subscriptions', 'features']

function useWorkspace(serverId) {
  const path = '/g/' + serverId
  const [data, setData] = useState(null)
  const [current, setCurrent] = useState(null)
  const [messages, setMessages] = useState([])
  const [busy, setBusy] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [actionError, setActionError] = useState('')
  const [revision, refresh] = useReducer((n) => n + 1, 0)
  const ticket = data?.tickets.find((t) => t.id === current)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    let running = false
    let timer

    function dismiss(reason) {
      setCurrent(null)
      setMessages([])
      setActionError(reason)
    }

    async function load() {
      clearTimeout(timer)
      if (document.hidden || running) return
      running = true
      try {
        const next = await api(path, undefined, signal)
        if (signal.aborted) return
        setData(next)
        setLoadError('')

        if (current === 'new') {
          if (!next.mayOpen) dismiss('New tickets are no longer available.')
        } else if (current !== null) {
          if (!next.tickets.some((t) => t.id === current)) {
            dismiss('This ticket is no longer available.')
            return
          }
          const thread = await api(path + '/messages/' + current, undefined, signal)
          if (!signal.aborted) setMessages(thread)
        }
      } catch (err) {
        if (signal.aborted) return
        if ([401, 403, 409, 503].includes(err.status)) {
          setData(null)
          dismiss('')
        } else if (err.status === 404 && current !== null) {
          dismiss(errorText(err))
          return
        }
        setLoadError(errorText(err))
      } finally {
        running = false
        if (!signal.aborted && !document.hidden) timer = setTimeout(load, 15000)
      }
    }

    load()
    document.addEventListener('visibilitychange', load)
    return () => {
      document.removeEventListener('visibilitychange', load)
      clearTimeout(timer)
      controller.abort()
    }
  }, [path, current, revision])

  function inspect(id) {
    if (busy) return
    setActionError('')
    setMessages([])
    setCurrent(id)
  }

  async function act(action, body = {}, form) {
    if (busy) return
    setBusy(true)
    setActionError('')
    try {
      const payload = action === 'open' ? body : { ...body, id: current }
      const result = await api(path + '/' + action, payload)
      form?.reset()
      if (action === 'open') setCurrent(result.id)
      else refresh()
    } catch (err) {
      setActionError(errorText(err))
      if ([401, 403, 404, 409].includes(err.status)) refresh()
    } finally {
      setBusy(false)
    }
  }

  const error = actionError || loadError
  return { data, current, ticket, messages, inspect, act, busy, refresh, error }
}

function RecentActivity({ events, open }) {
  return (
    <section className="recentActivity">
      <div className="between">
        <h2>Activity</h2>
        <a className="link" href="#activity" aria-label="View all activity">
          <ArrowRight size={16} aria-hidden="true" />
        </a>
      </div>
      {events.slice(0, 4).map((event) => (
        <div className="activityEntry" key={event.id}>
          <Avatar person={event} />
          <div>
            <strong>{event.name}</strong> · <time dateTime={event.created}>{ago(event.created)}</time>
            <p>
              {event.action}{' '}
              {event.ticket && (
                <button type="button" className="link" onClick={() => open(event.ticket)}>
                  #{event.ticket}
                </button>
              )}
            </p>
          </div>
        </div>
      ))}
      {!events.length && <p>No activity yet.</p>}
    </section>
  )
}

export default function Workspace({ guild, tab }) {
  const { data, current, ticket, messages, inspect, act, busy, refresh, error } = useWorkspace(guild.id)
  const [filter, setFilter] = useState(statuses[0])
  const tabs = data?.manage ? managerTabs : memberTabs
  const page = tabs.includes(tab) ? tab : 'overview'
  const overview = page === 'overview'
  const showInbox = overview || page === 'tickets'

  const notice = error && (
    <div role="alert" className="error between wrap">
      {error}
      <button
        type="button"
        onClick={() => {
          inspect(null)
          refresh()
        }}
      >
        Retry
      </button>
    </div>
  )

  if (!data) {
    return (
      notice || (
        <p role="status" className="empty">
          Loading server…
        </p>
      )
    )
  }

  return (
    <div className="serverWorkspace">
      <div className="workspaceTitle between wrap">
        <div className="row">
          <ServerIcon guild={guild} />
          <h1>{guild.name}</h1>
        </div>
        <div className="row wrap">
          {data.support && (
            <a href={supportURL(guild.id)} className="link">
              Support inbox
            </a>
          )}
          {data.mayOpen && showInbox && (
            <button type="button" className="primary" disabled={busy} onClick={() => inspect('new')}>
              <Plus size={16} aria-hidden="true" />
              New ticket
            </button>
          )}
        </div>
      </div>

      <select
        className="sectionPicker"
        aria-label="Server section"
        value={page}
        onChange={(e) => {
          setFilter(statuses[0])
          location.hash = e.target.value
        }}
      >
        {tabs.map((key) => (
          <option value={key} key={key}>
            {key[0].toUpperCase() + key.slice(1)}
          </option>
        ))}
      </select>
      <nav className="tabs" aria-label="Server sections">
        {tabs.map((key) => (
          <a
            key={key}
            href={'#' + key}
            aria-current={page === key ? 'page' : undefined}
            className={page === key ? 'chosen' : ''}
            onClick={() => setFilter(statuses[0])}
          >
            {key[0].toUpperCase() + key.slice(1)}
          </a>
        ))}
      </nav>

      {current === null && notice}
      {showInbox && !data.mayOpen && (
        <p>
          {!data.intake
            ? 'New tickets are paused. Existing tickets are still available.'
            : 'You can’t open a new ticket with the current server settings.'}
          {data.manage && (
            <a className="link" href="#settings">
              Review settings
            </a>
          )}
        </p>
      )}

      {showInbox && (
        <div className={overview ? 'serverOverview' : 'serverInbox'}>
          <Inbox
            key={page}
            overview={overview}
            rows={
              overview || !data.tools?.priority
                ? data.tickets
                : [...data.tickets].sort((a, b) => Number(b.urgent) - Number(a.urgent))
            }
            open={inspect}
            filter={filter}
            setFilter={setFilter}
          />
          {overview && data.manage && <RecentActivity events={data.events} open={inspect} />}
        </div>
      )}
      {(page === 'subscriptions' || page === 'features') && (
        <Subscriptions
          key={page + (page === 'features' ? data.tier : '')}
          guild={guild}
          mode={page}
          serverTier={data.tier}
          updated={refresh}
        />
      )}
      {page === 'activity' && <Activity guild={guild} events={data.events} open={inspect} />}
      {(page === 'panels' || page === 'settings') && (
        <Configuration key={page} guild={guild} page={page} updated={refresh} />
      )}

      {current !== null && (
        <TicketDialog
          key={current}
          id={current}
          close={(event) => (busy ? event?.preventDefault() : inspect(null))}
          ticket={ticket}
          guildId={guild.id}
          tools={data.tools}
          extraCategories={data.extraCategories}
          updated={refresh}
          messages={messages}
          act={act}
          busy={busy}
          error={error}
        />
      )}
    </div>
  )
}
