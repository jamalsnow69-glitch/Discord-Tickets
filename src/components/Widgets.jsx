import { ChevronRight, X } from 'lucide-react'
import { useEffect, useRef } from 'react'

export function Discord() {
  return (
    <svg viewBox="0 0 24 20" width="20" fill="currentColor" aria-hidden="true">
      <path
        d="M20 2q-2-1-5-1l-.6 1.4q-2.4-.4-4.8 0L9 1Q6 1 4 2 .5 7 .5 15q2 2 6 3.5L8 16q-1.7-.6-2.5-1.4l.6-.4q5.9 3 11.8 0l.6.4q-.8.8-2.5 1.4l1.5 2.5q4-1.5 6-3.5Q23.5 7 20 2ZM8.2 13a2 2.4 0 1 1 .1 0Zm7.5 0a2 2.4 0 1 1 .1 0Z"
        fillRule="evenodd"
      />
    </svg>
  )
}
export function Avatar({ person: p }) {
  if (p.avatar) return <img width="28" height="28" className="avatar" src={p.avatar} alt="" />
  return (
    <span aria-hidden="true" className="avatar initials">
      {(p.name || '?').slice(0, 1).toUpperCase()}
    </span>
  )
}
export function Logo() {
  return (
    <strong className="brand">
      <svg width="36" height="36" viewBox="0 0 40 40" aria-hidden="true">
        <g transform="rotate(-25 20 20)">
          <path
            fill="#b9adfb"
            d="M3 12a4 4 0 0 1 4-4h26a4 4 0 0 1 4 4v4a4 4 0 0 0 0 8v4a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4v-4a4 4 0 0 0 0-8Z"
          />
          <path stroke="#17141e" strokeWidth="2.6" strokeLinecap="round" d="M25 12v2m0 5v2m0 5v2" />
        </g>
      </svg>
      Ticketly
    </strong>
  )
}
export function ago(time) {
  const m = Math.floor((Date.now() - Date.parse(time)) / 60000)
  return m < 1
    ? 'Just now'
    : m < 60
      ? m + 'm ago'
      : m < 1440
        ? Math.floor(m / 60) + 'h ago'
        : Math.floor(m / 1440) + 'd ago'
}
export function Modal({ title, close, children }) {
  const ref = useRef()
  useEffect(() => {
    ref.current.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div className="inner">
        <div className="between">
          <h2>{title}</h2>
          <button className="icon" onClick={close} aria-label="Close dialog">
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
export const statuses = ['All tickets', 'Open', 'In progress', 'Closed']
export function Status({ status }) {
  return <span className={'badge s' + statuses.indexOf(status)}>{status}</span>
}
export function Stats({ rows, select }) {
  const totals = new Map([[statuses[0], rows.length]])
  for (const { status } of rows) {
    totals.set(status, (totals.get(status) || 0) + 1)
  }

  return (
    <section className="ticketTotals">
      <h2>Tickets by status</h2>
      {statuses.map((status) => (
        <button key={status} type="button" onClick={() => select(status)}>
          {status}
          <strong>{(totals.get(status) || 0).toLocaleString()}</strong>
        </button>
      ))}
    </section>
  )
}

export function Tickets({ rows, open }) {
  return (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            {['Ticket', 'Subject', 'Opened by', 'Category', 'Status', 'Created', ''].map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => (
            <tr key={t.id} onClick={() => open(t.id)}>
              <td>#{t.id}</td>
              <td>
                <button className="subject" title={t.subject}>
                  {t.urgent && <span className="urgent">Urgent </span>}
                  {t.subject}
                </button>
              </td>
              <td>
                <span className="row">
                  <Avatar person={t} />
                  {t.name}
                </span>
              </td>
              <td>{t.category}</td>
              <td>
                <Status status={t.status} />
              </td>
              <td title={new Date(t.created).toLocaleString()}>{ago(t.created)}</td>
              <td>
                <ChevronRight size={16} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <p className="empty">No matching tickets.</p>}
    </div>
  )
}
