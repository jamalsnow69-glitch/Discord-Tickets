import { useEffect, useRef } from 'react'
import { Plus, Send, ShieldCheck } from 'lucide-react'
import { Modal, Status, Avatar, ago } from './Widgets'
import { fields } from '../api'
const categories = ['General', 'Technical', 'Roles', 'Verification', 'Moderation', 'Other']

export default function TicketDialog({ id, ticket, messages, close, act, busy, error }) {
  const box = useRef()
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight
  }, [messages.length])
  return (
    <Modal title={id === 'new' ? 'New ticket' : 'Ticket #' + id} close={close}>
      {error && (
        <div role="alert" className="error">
          {error}
        </div>
      )}
      {id === 'new' ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            act('open', fields(e.currentTarget))
          }}
        >
          <label>
            Subject
            <input name="subject" maxLength={100} required placeholder="What do you need help with?" />
          </label>
          <label>
            Category
            <select name="category">
              {categories.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label>
            Description
            <textarea
              name="text"
              rows={5}
              maxLength={1800}
              required
              placeholder="Share a few details…"
            />
          </label>
          <button disabled={busy} className="primary">
            <Plus />
            Create ticket
          </button>
        </form>
      ) : !ticket ? (
        <p>Ticket unavailable.</p>
      ) : (
        <div className="stack">
          <div className="between">
            <h3>{ticket.subject}</h3>
            <Status status={ticket.status} />
          </div>
          <small>
            {ticket.category} · {ticket.agent ? 'Claimed by ' + ticket.agent : 'Unassigned'}{' '}
            {ticket.panel_id ? ' · Discord panel' : ''}
          </small>
          <div className="messages" ref={box}>
            {!messages.length && <p>Loading conversation…</p>}
            {messages.map((m) => (
              <div className="message" key={m.id}>
                <div className="row">
                  <Avatar person={m} />
                  <strong>{m.name}</strong>
                  <small>
                    {m.source} · {ago(m.created)}
                  </small>
                </div>
                <p>{m.text}</p>
              </div>
            ))}
          </div>
          {ticket.status !== 'Closed' && (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                act('reply', fields(e.currentTarget), e.currentTarget)
              }}
            >
              <textarea
                name="text"
                rows={3}
                maxLength={1800}
                required
                aria-label="Reply"
                placeholder="Write a reply…"
              />
              <div className="row actions">
                {ticket.canClaim && !ticket.agent && (
                  <button type="button" disabled={busy} onClick={() => act('claim')}>
                    <ShieldCheck />
                    Claim
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    if (confirm('Close this ticket? Replies will be disabled.')) act('close')
                  }}
                >
                  Close ticket
                </button>
                <button className="primary" disabled={busy}>
                  <Send />
                  Reply
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </Modal>
  )
}
