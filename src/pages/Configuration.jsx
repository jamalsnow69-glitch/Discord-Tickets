import { useEffect, useState } from 'react'
import {
  Save,
  Send,
  ExternalLink,
  ShieldCheck,
  SlidersHorizontal,
  Ticket,
  PanelsTopLeft,
  PauseCircle,
  Paintbrush,
} from 'lucide-react'
import { api, date, errorText } from '../api'
import { Copy } from '../components/Chrome'

function Picker({ label, placeholder, items, value, onChange, required = false, channel = false }) {
  const missing = value && !items.some((r) => r.id === value)
  return (
    <label>
      {label}
      <select required={required} value={value || ''} onChange={(e) => onChange(e.target.value)}>
        <option value="">{placeholder}</option>
        {missing && (
          <option disabled value={value}>
            Unavailable · choose a replacement
          </option>
        )}
        {items.map((r) => (
          <option key={r.id} value={r.id}>
            {channel ? '#' : r.name === '@everyone' ? '' : '@'}
            {r.name}
          </option>
        ))}
      </select>
    </label>
  )
}

function PanelPreview({ draft }) {
  return (
    <section className="card previewCard">
      <div className="bar between">
        <h2>Discord preview</h2>
        <PanelsTopLeft size={18} />
      </div>
      <div className="discordPreview">
        <div className="row">
          <span className="botAvatar">
            <Ticket size={19} />
          </span>
          <strong>Ticketly</strong>
          <b>APP</b>
        </div>
        <div className="previewEmbed" style={{ borderColor: draft.color }}>
          <strong>{draft.title}</strong>
          <p>{draft.description}</p>
          <small>Ticketly • Private support</small>
        </div>
        <span className="previewBtn">{draft.button}</span>
      </div>
    </section>
  )
}

export default function Configuration({ guild, page, updated }) {
  const path = '/g/' + guild.id
  const [data, set] = useState(null),
    [draft, edit] = useState(null),
    [posting, change] = useState({ channel: '', support_role: '', usage_role: '' })
  const [busy, lock] = useState(false),
    [error, fail] = useState(''),
    [notice, tell] = useState('')
  const settings = page === 'settings'
  async function load(first) {
    const next = await api(path + '/config')
    set(next)
    edit(next.settings)
    if (first)
      change({
        channel: '',
        support_role: next.settings.support_role || '',
        usage_role: next.settings.usage_role || '',
      })
  }
  useEffect(() => {
    load(true).catch((e) => fail(errorText(e)))
  }, [path])
  async function run(endpoint, body) {
    if (busy) return
    lock(true)
    fail('')
    tell('')
    try {
      const out = await api(path + endpoint, body)
      tell(
        endpoint === '/settings'
          ? 'Server settings saved.'
          : endpoint === '/panels'
            ? 'Panel published to Discord.'
            : out.updated
              ? 'Panel disabled.'
              : 'Panel disabled. Discord could not update the old message, but it cannot accept tickets.',
      )
      if (endpoint === '/panels') change((prev) => ({ ...prev, channel: '' }))
      updated()
      await load(false)
    } catch (e) {
      fail(errorText(e))
    } finally {
      lock(false)
    }
  }
  const err = error && (
    <div role="alert" className="error">
      {error}{' '}
      <button
        type="button"
        onClick={() => {
          fail('')
          load(true).catch((e) => fail(errorText(e)))
        }}
      >
        Reload
      </button>
    </div>
  )
  if (!draft) return err || <p className="empty">Loading configuration…</p>
  const { roles, channels, targets, panels } = data
  const roleName = (id) => roles.find((r) => r.id === id)?.name || 'Role unavailable'
  const patch = (key, value) => edit((d) => ({ ...d, [key]: value }))
  const control = (key, label, placeholder, items, channel = false) => (
    <Picker
      {...{ label, placeholder, items, channel }}
      required={!settings}
      value={(settings ? draft : posting)[key]}
      onChange={(value) => (settings ? patch(key, value) : change((d) => ({ ...d, [key]: value })))}
    />
  )
  const rolesForm = (
    <>
      {control(
        'support_role',
        'Support role',
        'Choose a support role',
        roles.filter((r) => r.id !== guild.id),
      )}
      {control('usage_role', 'Usage role', settings ? 'All members' : 'Choose a usage role', roles)}
    </>
  )
  const share = location.origin + '/?server=' + guild.id
  const dirty = JSON.stringify(draft) !== JSON.stringify(data.settings)
  return (
    <>
      <div className="between wrap">
        <h2>{settings ? 'Server settings' : 'Ticket panels'}</h2>
        {settings ? (
          <Copy label="Copy server link" value={share} />
        ) : (
          <a className="link" href="#settings">
            Customize panel appearance
          </a>
        )}
      </div>
      <div className="configGrid">
        {settings ? (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              run('/settings', draft)
            }}
          >
            <section className="card inner stack">
              <h2 className="row">
                <SlidersHorizontal />
                Ticket intake
              </h2>
              <label className="switchrow">
                <input
                  type="checkbox"
                  checked={draft.intake}
                  onChange={(e) => patch('intake', e.target.checked)}
                />
                Accept new tickets
              </label>
              <p>
                Pausing stops new requests on the website, in commands and on panels. Existing
                conversations stay open.
              </p>
              <label>
                Active tickets per member
                <input
                  required
                  type="number"
                  min="0"
                  max="25"
                  step="1"
                  value={draft.open_limit}
                  onChange={(e) =>
                    patch('open_limit', e.target.value === '' ? '' : Number(e.target.value))
                  }
                />
                <small>Use 0 for unlimited. Both open and in-progress tickets count.</small>
              </label>
              {control('channel', 'Private notification channel', 'Website logs only', channels, true)}
              <small>
                Hide the channel from @everyone. The bot sends the event and a link, without the message
                text.
              </small>
            </section>
            <section className="card inner stack">
              <h2 className="row">
                <ShieldCheck />
                Default roles
              </h2>
              <p>
                Choose a support role to accept website and /ticket requests. Leave the usage role empty
                to allow all members. Discord panels have separate roles.
              </p>
              {rolesForm}
            </section>
            <section className="card inner stack">
              <h2 className="row">
                <Paintbrush />
                Panel appearance
              </h2>
              <p>These defaults apply to future panels, including those published with /panel.</p>
              <label>
                Panel title
                <input
                  value={draft.title}
                  maxLength={100}
                  required
                  onChange={(e) => patch('title', e.target.value)}
                />
              </label>
              <label>
                Message
                <textarea
                  value={draft.description}
                  rows={4}
                  required
                  maxLength={1500}
                  onChange={(e) => patch('description', e.target.value)}
                />
              </label>
              <label>
                Button label
                <input
                  value={draft.button}
                  required
                  maxLength={60}
                  onChange={(e) => patch('button', e.target.value)}
                />
              </label>
              <label>
                Embed color
                <span className="row">
                  <input
                    type="color"
                    value={draft.color}
                    onChange={(e) => patch('color', e.target.value)}
                  />
                  <code>{draft.color}</code>
                </span>
              </label>
            </section>
            <div className="savebar">
              {err}
              {notice && !dirty && <small role="status">{notice}</small>}
              <div className="between">
                <button
                  type="button"
                  disabled={busy || !dirty}
                  onClick={() => {
                    edit(data.settings)
                    tell('')
                  }}
                >
                  Discard changes
                </button>
                <button className="primary" disabled={busy || !dirty}>
                  <Save />
                  Save settings
                </button>
              </div>
            </div>
          </form>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (confirm('Publish this panel to the selected Discord channel?')) run('/panels', posting)
            }}
          >
            <section className="card inner stack">
              <h2 className="row">
                <PanelsTopLeft />
                Publish a panel
              </h2>
              <p>
                Members with the usage role can open the form. The support role can answer and claim
                tickets created here.
              </p>
              {control('channel', 'Destination channel', 'Choose a text channel', targets, true)}
              {rolesForm}
              {!draft.intake && (
                <small>Ticket intake is paused. Members can submit after you resume intake.</small>
              )}
              {err}
              {notice && (
                <p className="success" role="status">
                  {notice}
                </p>
              )}
              <button disabled={busy} className="primary">
                <Send />
                Publish to Discord
              </button>
            </section>
          </form>
        )}
        <div className="stack previewWrap">
          <PanelPreview draft={draft} />
          <section className="card inner stack">
            <h3>Discord command</h3>
            <code>/panel channel support_role usage_role</code>
            <p>
              Managers can also publish directly in Discord. The bot uses the saved appearance and the
              roles supplied in the command.
            </p>
            <Copy value="/panel" label="Copy command" />
          </section>
        </div>
      </div>
      {!settings && (
        <section className="card">
          <div className="bar row">
            <h2>Active panels</h2>
            <span className="num">{panels.length}</span>
            <button
              className="link push"
              disabled={busy}
              onClick={() => load(false).catch((e) => fail(errorText(e)))}
            >
              Refresh
            </button>
          </div>
          {panels.map((p) => (
            <div key={p.id} className="panelEntry between wrap">
              <div>
                <h3>
                  {p.title} · #{targets.find((c) => c.id === p.channel)?.name || p.channel}
                </h3>
                <p>
                  Support · {roleName(p.support_role)}　Usage · {roleName(p.usage_role)}
                </p>
                <small>{date(p.created)}</small>
              </div>
              <div className="row">
                <a href={p.url} className="btn" target="_blank" rel="noreferrer">
                  <ExternalLink size={15} />
                  View
                </a>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    if (confirm('Disable this panel? Existing tickets will stay available.'))
                      run('/panels/' + p.id + '/disable', {})
                  }}
                >
                  <PauseCircle />
                  Disable
                </button>
              </div>
            </div>
          ))}
          {!panels.length && <p className="empty">No active panels yet.</p>}
        </section>
      )}
    </>
  )
}
