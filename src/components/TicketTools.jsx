import { useEffect, useState } from 'react'
import { api, date, errorText } from '../api'

export default function TicketTools({ guildId, ticket, tools, updated }) {
  const [notes, setNotes] = useState([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [expanded, expand] = useState(false)
  const [revision, refresh] = useState(0)
  const path = '/g/' + guildId + '/tools/' + ticket.id
  const closed = ticket.status === 'Closed'

  useEffect(() => {
    if (!tools.notes || !expanded) return
    const controller = new AbortController()
    api(path + '/notes', undefined, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setNotes(data)
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(errorText(e))
      })
    return () => controller.abort()
  }, [path, tools.notes, expanded, revision])

  async function save(tool, body = {}, form) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await api(path + '/' + tool, body)
      form?.reset()
      if (tool === 'notes') refresh((r) => r + 1)
      updated()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  if (!(tools.transcript || tools.notes || (closed ? tools.reopen : tools.priority))) return null
  return (
    <div className="staffTools">
      <div className="row wrap">
        {tools.priority && !closed && (
          <button
            type="button"
            className="link"
            disabled={busy}
            onClick={() => save('priority', { urgent: !ticket.urgent })}
          >
            {ticket.urgent ? 'Clear urgent' : 'Mark urgent'}
          </button>
        )}
        {tools.reopen && closed && (
          <button type="button" disabled={busy} onClick={() => save('reopen')}>
            Reopen ticket
          </button>
        )}
        {tools.transcript && (
          <a className="link" href={'/api' + path + '/transcript'} download>
            Download transcript
          </a>
        )}
        {tools.notes && (
          <button
            className="link"
            type="button"
            aria-expanded={expanded}
            onClick={() => expand(!expanded)}
          >
            Staff notes
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {tools.notes && expanded && (
        <div className="notes">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              save('notes', { text: e.currentTarget.elements.note.value }, e.currentTarget)
            }}
          >
            <label>
              Private staff note
              <textarea required maxLength={1500} rows={2} name="note" />
            </label>
            <button type="submit" disabled={busy}>
              Add note
            </button>
          </form>
          {notes.map((n) => (
            <div key={n.id}>
              <small>
                {n.name} · {date(n.created)}
              </small>
              <p>{n.body}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
