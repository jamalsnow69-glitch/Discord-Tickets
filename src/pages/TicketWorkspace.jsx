import { useCallback, useEffect, useState } from 'react'
import { api } from '../api'
import TicketThread from './TicketThread'
import '../tickets.css'

export default function TicketWorkspace({ serverId }) {
  const [tickets, setTickets] = useState([])
  const [server, setServer] = useState(null)
  const [selected, setSelected] = useState(null)
  const [error, setError] = useState('')

  const refresh = useCallback(async () => {
    try {
      const data = await api(`/support/${serverId}/tickets`)
      setTickets(data.tickets)
      setServer(data.server)
      setError('')
    } catch (e) {
      setError(e.message)
    }
  }, [serverId])

  useEffect(() => {
    refresh()

    const timer = setInterval(() => !document.hidden && refresh(), 15000)
    return () => clearInterval(timer)
  }, [refresh])

  return (
    <div className="ticket-workspace">
      <div className="ticket-sidebar" role="navigation" aria-label="Open tickets">
        <a href="/tickets">← All servers</a>

        <h2>{server?.name || 'Support workspace'}</h2>

        <div className="ticket-sidebar-heading">Open tickets · {tickets.length}</div>

        {error && <p className="ticket-error">{error}</p>}

        {tickets.map((ticket) => (
          <button
            key={ticket.id}
            aria-current={selected === ticket.id ? 'true' : undefined}
            className={'ticket-list-item ' + (selected === ticket.id ? 'selected' : '')}
            onClick={() => setSelected(ticket.id)}
          >
            <strong>
              #{ticket.id} — {ticket.subject}
            </strong>
            <span>{ticket.name}</span>
            <small>{ticket.status}</small>
          </button>
        ))}
      </div>

      <section className="ticket-content">
        {selected ? (
          <TicketThread
            key={selected}
            serverId={serverId}
            ticketId={selected}
            embedded
            onUpdate={refresh}
          />
        ) : (
          <div className="ticket-empty">
            <h2>Select a ticket</h2>
            <p>Choose a conversation from the ticket list.</p>
          </div>
        )}
      </section>
    </div>
  )
}
