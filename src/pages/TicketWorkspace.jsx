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

    const timer = setInterval(refresh, 5000)
    return () => clearInterval(timer)
  }, [refresh])

  return (
    <div className="ticket-workspace">
      <aside className="ticket-sidebar">
        <a href="/#tickets">← All servers</a>

        <h2>{server?.name || 'Support workspace'}</h2>

        <div className="ticket-sidebar-heading">
          OPEN TICKETS · {tickets.length}
        </div>

        {error && <p className="ticket-error">{error}</p>}

        {tickets.map(ticket => (
          <button
            key={ticket.id}
            className={
              'ticket-list-item ' +
              (selected === ticket.id ? 'selected' : '')
            }
            onClick={() => setSelected(ticket.id)}
          >
            <strong>#{ticket.id} — {ticket.subject}</strong>
            <span>{ticket.name}</span>
            <small>{ticket.status}</small>
          </button>
        ))}
      </aside>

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
            <p>Choose a conversation from the sidebar.</p>
          </div>
        )}
      </section>
    </div>
  )
}