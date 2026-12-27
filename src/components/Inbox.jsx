import { useState } from 'react'
import { Search, ChevronRight, Download } from 'lucide-react'
import { Stats, Tickets, Avatar, statuses } from './Widgets'
import { date } from '../api'
export function Inbox({ overview, rows, open, filter, setFilter }) {
  const [q, search] = useState(''),
    [limit, setLimit] = useState(20)
  const filtered = overview
    ? rows.slice(0, 6)
    : rows.filter(
        (t) =>
          (!filter || filter === statuses[0] || filter === t.status) &&
          [t.name, t.subject, t.category, '#' + t.id, t.agent]
            .join(' ')
            .toLowerCase()
            .includes(q.trim().toLowerCase()),
      )
  function choose(status) {
    setFilter(status)
    location.hash = 'tickets'
  }
  return (
    <>
      {overview && <Stats rows={rows} select={choose} />}
      <section className="card">
        <div className="bar tools">
          <h2>
            {overview ? 'Recent tickets' : 'Tickets'}{' '}
            {!overview && <span className="num">{filtered.length}</span>}
          </h2>
          {overview ? (
            <button className="link" onClick={() => choose(statuses[0])}>
              View all <ChevronRight size={16} />
            </button>
          ) : (
            <>
              <label className="search">
                <Search size={17} />
                <input
                  aria-label="Search tickets"
                  type="search"
                  placeholder="Search tickets…"
                  value={q}
                  onChange={(e) => search(e.target.value)}
                />
              </label>
              <select
                aria-label="Filter by status"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              >
                {statuses.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </>
          )}
        </div>
        <Tickets rows={filtered.slice(0, limit)} open={open} />
        {limit < filtered.length && (
          <button className="more" onClick={() => setLimit((n) => n + 20)}>
            Load more
          </button>
        )}
      </section>
    </>
  )
}
export function Activity({ events, open, guild }) {
  const [source, filter] = useState(''),
    [limit, more] = useState(24)
  const rows = events.filter((e) => !source || source === e.source)
  return (
    <section className="card">
      <div className="bar tools">
        <h2>Server activity</h2>
        <select aria-label="Event source" value={source} onChange={(e) => filter(e.target.value)}>
          <option value="">All sources</option>
          <option>Website</option>
          <option>Discord</option>
          <option>Bot</option>
        </select>
        <a
          className="btn"
          href={'/api/g/' + guild.id + '/events'}
          download={'ticketly-' + guild.id + '-events.json'}
        >
          <Download size={17} />
          Export
        </a>
      </div>
      {rows.slice(0, limit).map((e) => (
        <div className="event row" key={e.id}>
          <Avatar person={e} />
          <div>
            <strong>{e.name}</strong> · {e.action}{' '}
            {e.ticket && (
              <button className="link" onClick={() => open(e.ticket)}>
                #{e.ticket}
              </button>
            )}
            <small>
              {e.source} · {date(e.created)}
            </small>
          </div>
        </div>
      ))}
      {!rows.length && <p className="empty">No matching events.</p>}
      {limit < rows.length && (
        <button className="more" onClick={() => more((n) => n + 24)}>
          Load more
        </button>
      )}
      {events.length === 500 && (
        <p className="empty">Showing the latest 500 events. Export to see the full history.</p>
      )}
    </section>
  )
}
