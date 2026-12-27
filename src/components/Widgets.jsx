import { createAvatar } from '@dicebear/core'
import * as pixel from '@dicebear/pixel-art'
import { Ticket, Inbox, Clock3, CircleCheck, ChevronRight, X } from 'lucide-react'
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
  const src =
    p.avatar ||
    createAvatar(pixel, {
      seed: p.name,
      backgroundColor: ['ffcba0', 'a7c6fc', 'f1a9c3', 'b59bff', '91dfc5'],
      scale: 90,
    }).toDataUri()
  return <img width="28" height="28" className="avatar" src={src} alt="" />
}
export function Logo() {
  return (
    <strong className="brand">
      <svg width="36" height="36" viewBox="0 0 40 40" aria-hidden="true">
        <g transform="rotate(-25 20 20)">
          <path
            fill="#9974ff"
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
  return (
    <span className={'badge s' + statuses.indexOf(status)}>
      <i />
      {status}
    </span>
  )
}
export function Stats({ rows, select }) {
  const labels = ['Total tickets', ...statuses.slice(1)]
  return (
    <section className="stats">
      {[Ticket, Inbox, Clock3, CircleCheck].map((Icon, i) => {
        const group = rows.filter((t) => !i || t.status === labels[i])
        const days = Array(14).fill(0)
        for (const t of group) {
          const d = Math.floor((Date.now() - Date.parse(t.created)) / 86400000)
          if (d >= 0 && d < 14) days[13 - d]++
        }
        const points = days.map((n, j) => [j * 8, 34 - (29 * n) / Math.max(...days, 1)])
        const line =
          'M' +
          points
            .map(([x, y], j) =>
              j
                ? ' C' + (x - 4) + ' ' + points[j - 1][1] + ' ' + (x - 4) + ' ' + y + ' ' + x + ' ' + y
                : x + ' ' + y,
            )
            .join('')
        return (
          <button key={i} className={'stat s' + i} onClick={() => select(statuses[i])}>
            <span className="row">
              <span className="tile">
                <Icon size={18} />
              </span>
              {labels[i]}
            </span>
            <strong>{group.length.toLocaleString()}</strong>
            <svg className="spark" viewBox="0 0 104 40" preserveAspectRatio="none" aria-hidden="true">
              <title>Created per day, last 14 days</title>
              <defs>
                <linearGradient id={'a' + i} x2="0" y2="1">
                  <stop stopColor="currentColor" stopOpacity=".32" />
                  <stop offset="1" stopColor="currentColor" stopOpacity="0" />
                </linearGradient>
              </defs>
              <path d={line + ' V40 H0Z'} fill={'url(#a' + i + ')'} />
              <path
                d={line}
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
          </button>
        )
      })}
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
                <button className="subject">{t.subject}</button>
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
