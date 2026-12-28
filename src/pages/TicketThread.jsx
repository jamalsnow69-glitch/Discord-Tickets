import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../api'
import '../tickets.css'

export default function TicketThread({ serverId, ticketId, embedded = false, onUpdate }) {
  const [ticket, setTicket] = useState(null)
  const [messages, setMessages] = useState([])
  const [staff, setStaff] = useState(false)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const bottom = useRef(null)

  const endpoint = `/support/${serverId}/thread/${ticketId}`

  const refresh = useCallback(async () => {
    try {
      const data = await api(endpoint)

      setTicket(data.ticket)
      setMessages(data.messages)
      setStaff(data.staff)
      setError('')
    } catch (e) {
      setError(e.message)
      setTicket(null)
      setMessages([])
    }
  }, [endpoint])

  useEffect(() => {
    refresh()

    const resume = () => {
      if (!document.hidden) refresh()
    }
    const timer = setInterval(resume, 5000)
    document.addEventListener('visibilitychange', resume)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [refresh])

  useEffect(() => {
    const messagesBox = bottom.current?.parentElement
    if (messagesBox) messagesBox.scrollTop = messagesBox.scrollHeight
  }, [messages.length])

  async function action(type, extra = {}) {
    if (busy) return false

    setBusy(true)

    try {
      await api(`${endpoint}/${type}`, extra)
      await refresh()
      onUpdate?.()
      return true
    } catch (e) {
      setError(e.message)
      return false
    } finally {
      setBusy(false)
    }
  }

  async function send(e) {
    e.preventDefault()

    if (!message.trim()) return

    if (await action('reply', { text: message.trim() })) {
      setMessage('')
    }
  }

  if (!ticket) {
    return <div className="ticket-empty">{error || 'Loading conversation...'}</div>
  }

  const closed = ticket.status === 'Closed'

  return (
    <div className={`ticket-thread ${embedded ? 'embedded' : ''}`}>
      <header className="thread-header">
        <div>
          <h2>
            #{ticket.id} — {ticket.subject}
          </h2>
          <span>{ticket.status}</span>

          {ticket.agent && <span> · Claimed by {ticket.agent}</span>}
        </div>

        {staff && !closed && (
          <div className="thread-actions">
            <button
              className="ticket-button"
              disabled={busy || !!ticket.agent_id}
              onClick={() => action('claim')}
            >
              Claim
            </button>

            <button
              className="ticket-button danger"
              disabled={busy}
              onClick={() => {
                if (confirm('Close this ticket?')) {
                  action('close')
                }
              }}
            >
              Close
            </button>
          </div>
        )}
      </header>

      {error && <p className="ticket-error">{error}</p>}

      <div className="thread-messages">
        {messages.map((msg) => (
          <div className="thread-message" key={msg.id}>
            <div className="message-avatar">
              {msg.avatar ? (
                <img
                  src={
                    msg.avatar.startsWith('https://')
                      ? msg.avatar
                      : `https://cdn.discordapp.com/avatars/${msg.author}/${msg.avatar}.png`
                  }
                  alt=""
                />
              ) : (
                msg.name?.slice(0, 1)
              )}
            </div>

            <div className="message-body">
              <div className="message-heading">
                <strong>{msg.name}</strong>
                <time>{new Date(msg.created).toLocaleString()}</time>
              </div>

              <div className="message-text">{msg.text}</div>
            </div>
          </div>
        ))}

        <div ref={bottom} />
      </div>

      {closed ? (
        <div className="thread-closed">This ticket has been closed.</div>
      ) : (
        <form className="thread-composer" onSubmit={send}>
          <input
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            aria-label="Message"
            placeholder="Write a message…"
            maxLength={1800}
            disabled={busy}
          />

          <button className="ticket-button" disabled={busy || !message.trim()}>
            Send
          </button>
        </form>
      )}
    </div>
  )
}
