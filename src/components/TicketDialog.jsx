import { useEffect, useRef } from 'react'
import { Plus, Send, ShieldCheck } from 'lucide-react'
import { Modal, Status, Avatar, ago } from './Widgets'
import { fields } from '../api'
import { categories } from '../../shared/features'
import TicketTools from './TicketTools'

export default function TicketDialog({
  id,
  ticket,
  messages,
  close,
  act,
  busy,
  error,
  guildId,
  updated,
  tools = {},
  extraCategories = [],
}) {
  const box = useRef()
  const reply = useRef()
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
              {[...categories, ...extraCategories].map((c) => (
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
        <p role="status">Loading ticket…</p>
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
          {ticket.staff && <TicketTools {...{ guildId, ticket, tools, updated }} />}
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
              {ticket.staff && tools.templates?.length > 0 && (
                <select
                  aria-label="Saved replies"
                  defaultValue=""
                  onChange={(e) => {
                    const field = reply.current
                    const room =
                      field.maxLength - field.value.length + field.selectionEnd - field.selectionStart
                    if (room < e.target.value.length) {
                      field.setCustomValidity(
                        'There is not enough room for this reply. Shorten your draft first.',
                      )
                      field.reportValidity()
                      field.setCustomValidity('')
                    } else
                      field.setRangeText(e.target.value, field.selectionStart, field.selectionEnd, 'end')
                    e.target.value = ''
                    field.focus()
                  }}
                >
                  <option value="" disabled>
                    Insert saved reply…
                  </option>
                  {tools.templates.map((text, i) => (
                    <option key={i} value={text}>
                      {text.slice(0, 90)}
                    </option>
                  ))}
                </select>
              )}
              <textarea
                ref={reply}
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
                {ticket.canClose && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      if (confirm('Close this ticket? Replies will be disabled.')) act('close')
                    }}
                  >
                    Close ticket
                  </button>
                )}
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
