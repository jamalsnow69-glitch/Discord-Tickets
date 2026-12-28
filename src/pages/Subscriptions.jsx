import { useEffect, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { features, includes, tiers } from '../../shared/features'
import { api, date, deskURL, errorText } from '../api'
import { ServerIcon, SignIn } from '../components/Chrome'

const description = {
  Free: 'Tickets, conversations, staff claims and Discord panels.',
  Plus: 'Free, plus anti-nuke, anti-phishing, anti-bot and message XP.',
  Premium: 'Everything in Plus and 20 extra ticket, moderation and community tools.',
}
const definitions = Object.entries(features)
const groups = [...new Set(definitions.map(([, f]) => f.group))]
const intentNames = { content: 'Message Content', members: 'Server Members' }

export function PlanDirectory({ me }) {
  const servers = me?.guilds?.filter((g) => g.manage && g.connected) || []
  return (
    <section className="planDirectory">
      <h1>Subscriptions</h1>
      <p>Choose a server to view its plan or redeem a discount code.</p>
      {!me?.user ? (
        <SignIn />
      ) : !servers.length ? (
        <p>
          You need Manage Server on a linked server.{' '}
          <a className="link" href="/#servers">
            Find a server
          </a>
        </p>
      ) : (
        servers.map((g) => (
          <a className="planServer" key={g.id} href={deskURL(g.id, 'subscriptions')}>
            <ServerIcon guild={g} />
            <strong>{g.name}</strong>
            <ChevronRight size={16} />
          </a>
        ))
      )}
    </section>
  )
}

function PlanDetails({ plan, change, busy }) {
  const [tier, choose] = useState(plan.tier === 'Premium' || plan.lifetime ? 'Premium' : 'Plus')
  const [expanded, expand] = useState(false)
  const [code, setCode] = useState('')
  async function redeem(e) {
    e.preventDefault()
    if (await change('redeem', { plan: tier, code: code.trim() })) setCode('')
  }
  return (
    <section className="planDetails">
      <div className="planHeading">
        <h2>Server plan</h2>
        <span>
          {plan.tier} ·{' '}
          {plan.lifetime ? 'No expiry' : plan.expires ? 'Until ' + date(plan.expires) : 'No charge'}
        </span>
      </div>
      <div className="planList">
        {tiers.map((name) => (
          <div key={name} className="tierRow">
            <strong>{name}</strong>
            <div>
              <p>{description[name]}</p>
              {name === 'Premium' && (
                <>
                  <button
                    className="link"
                    type="button"
                    aria-expanded={expanded}
                    onClick={() => expand(!expanded)}
                  >
                    {expanded ? 'Hide features' : 'View all 20 features'}
                  </button>
                  {expanded && (
                    <ol>
                      {definitions
                        .filter(([, f]) => f.plan === 'Premium')
                        .map(([k, f]) => (
                          <li key={k}>{f.label}</li>
                        ))}
                    </ol>
                  )}
                </>
              )}
            </div>
            {name === plan.tier ? <span>Current plan</span> : name !== 'Free' && <span>Monthly</span>}
          </div>
        ))}
      </div>
      <div className="redemption">
        <h3>Discount code</h3>
        <p>Subscriptions Unavailable. Trying Using a Discount Code for a Free Trial</p>
        {plan.lifetime && plan.tier === 'Premium' ? (
          <p>All features are available on this server indefinitely.</p>
        ) : (
          <form onSubmit={redeem} className="codeForm">
            <label>
              Plan
              <select value={tier} onChange={(e) => choose(e.target.value)} disabled={busy}>
                {plan.tier !== 'Premium' && !plan.lifetime && <option>Plus</option>}
                <option>Premium</option>
              </select>
            </label>
            <label>
              Code
              <input
                type="password"
                autoComplete="off"
                name="discount"
                spellCheck={false}
                required
                maxLength={180}
                placeholder="Enter discount code"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                disabled={busy}
              />
            </label>
            <button className="primary" disabled={busy || !code.trim()}>
              Apply code
            </button>
          </form>
        )}
        <small>Trial codes grant one calendar month. There is no automatic charge.</small>
      </div>
    </section>
  )
}

function SettingField({ rule, value, update, channels }) {
  const current = value ?? rule.value
  const select = rule.type === 'select' || rule.type === 'channel'
  const list = Array.isArray(rule.value)
  return (
    <label>
      {rule.label}
      {select ? (
        <select required value={current} onChange={(e) => update(e.target.value)}>
          {rule.type === 'channel' ? (
            <>
              <option value="">Choose a channel</option>
              {channels.map((c) => (
                <option value={c.id} key={c.id}>
                  #{c.name}
                </option>
              ))}
            </>
          ) : (
            rule.options.map((o) => <option key={o}>{o}</option>)
          )}
        </select>
      ) : list ? (
        <textarea
          rows={3}
          value={Array.isArray(current) ? current.join('\n') : current}
          placeholder="One per line"
          onChange={(e) => update(e.target.value)}
        />
      ) : rule.type === 'number' ? (
        <input
          type="number"
          required
          min={rule.min}
          max={rule.max}
          step="1"
          value={current}
          onChange={(e) => update(e.target.value === '' ? '' : Number(e.target.value))}
        />
      ) : (
        <input required value={current} maxLength={rule.max} onChange={(e) => update(e.target.value)} />
      )}
    </label>
  )
}

function ModuleSettings({ plan, change, busy, result, reload, group, select }) {
  const [draft, edit] = useState(plan.settings)
  const dirty = JSON.stringify(draft) !== JSON.stringify(plan.settings)
  const allowed = definitions.filter(([k]) => includes(plan.tier, k))
  function patch(key, field, value) {
    edit((prev) => {
      const next = { ...prev, [key]: { ...prev[key], [field]: value } }
      if (key === 'leveling' && field === 'enabled' && !value) {
        delete next.announcements
        delete next.leaderboard
      }
      return next
    })
  }
  function save(e) {
    e.preventDefault()
    const settings = {}
    for (const [key, feature] of allowed) {
      if (!draft[key]?.enabled) continue
      const options = { enabled: true }
      for (const [name, rule] of Object.entries(feature.fields)) {
        const value = draft[key][name] ?? rule.value
        options[name] =
          Array.isArray(rule.value) && typeof value === 'string'
            ? value
                .split('\n')
                .map((v) => v.trim())
                .filter(Boolean)
            : value
      }
      settings[key] = options
    }
    change('features', { settings, revision: plan.revision })
  }
  return (
    <section className="modules">
      <div className="planHeading">
        <h2>Feature settings</h2>
        <span>Changes apply to this server only</span>
      </div>
      <div className="groups">
        {groups
          .filter((g) => allowed.some(([, f]) => f.group === g))
          .map((g) => (
            <button key={g} type="button" onClick={() => select(g)} aria-pressed={group === g}>
              {g}
            </button>
          ))}
      </div>
      <form onSubmit={save}>
        {allowed
          .filter(([, f]) => f.group === group)
          .map(([key, feature]) => {
            const blocked = feature.intent && !plan.intents[feature.intent]
            const dependency = feature.requires && !draft[feature.requires]?.enabled
            const checked = !!draft[key]?.enabled
            return (
              <div className="featureRow" key={key}>
                <label className="featureToggle">
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={busy || (!checked && (blocked || dependency))}
                    onChange={(e) => patch(key, 'enabled', e.target.checked)}
                  />
                  <span>{feature.label}</span>
                </label>
                <p>{feature.description}</p>
                {blocked && (
                  <small>Ask the host to enable the {intentNames[feature.intent]} intent.</small>
                )}
                {dependency && <small>Enable Message XP under Leveling first.</small>}
                {checked && Object.keys(feature.fields).length > 0 && (
                  <fieldset className="ruleFields" disabled={busy}>
                    {Object.entries(feature.fields).map(([name, rule]) => (
                      <SettingField
                        key={name}
                        rule={rule}
                        value={draft[key][name]}
                        update={(value) => patch(key, name, value)}
                        channels={plan.channels}
                      />
                    ))}
                  </fieldset>
                )}
              </div>
            )
          })}
        <div className="moduleFooter">
          {result}
          <div className="row wrap">
            <button type="button" disabled={busy} onClick={reload}>
              {dirty ? 'Discard changes' : 'Reload'}
            </button>
            <button className="primary" disabled={!dirty || busy}>
              Save features
            </button>
          </div>
        </div>
      </form>
    </section>
  )
}

export default function Subscriptions({ guild, updated, mode, serverTier }) {
  const path = '/g/' + guild.id + '/subscription'
  const [plan, setPlan] = useState(null)
  const [group, select] = useState(groups[0])
  const [busy, lock] = useState(false)
  const [notice, tell] = useState('')
  const [error, fail] = useState('')
  const [revision, reload] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    fail('')
    setPlan(null)
    api(path, undefined, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setPlan(data)
      })
      .catch((e) => {
        if (!controller.signal.aborted) fail(errorText(e))
      })
    return () => controller.abort()
  }, [path, revision])
  useEffect(() => {
    if (mode === 'subscriptions' && serverTier && plan && serverTier !== plan.tier) {
      tell('')
      reload((x) => x + 1)
    }
  }, [serverTier])
  async function change(action, body) {
    if (busy) return false
    lock(true)
    tell('')
    fail('')
    try {
      const next = await api(path + '/' + action, body)
      setPlan(next)
      tell(
        action === 'features'
          ? 'Feature settings saved.'
          : next.tier +
              ' activated' +
              (next.lifetime ? ' indefinitely.' : ' until ' + date(next.expires) + '.'),
      )
      updated()
      return true
    } catch (e) {
      fail(errorText(e))
      return false
    } finally {
      lock(false)
    }
  }
  function refresh() {
    tell('')
    reload((x) => x + 1)
  }
  const result = error ? (
    <p role="alert" className="error">
      {error}
    </p>
  ) : notice ? (
    <p role="status" className="success">
      {notice}
    </p>
  ) : null
  if (!plan)
    return error ? (
      <div>
        {result}
        <button onClick={refresh}>Retry</button>
      </div>
    ) : (
      <p>Loading plan…</p>
    )
  if (mode === 'features')
    return plan.tier === 'Free' ? (
      <p>
        Protection and leveling require Plus.{' '}
        <a className="link" href="#subscriptions">
          See server plans
        </a>
      </p>
    ) : (
      <ModuleSettings
        key={plan.revision}
        {...{ plan, change, busy, result, group, select }}
        reload={refresh}
      />
    )
  return (
    <div className="billingPage">
      <PlanDetails key={plan.revision} {...{ plan, change, busy }} />
      {result}
      {plan.tier !== 'Free' && (
        <a className="link" href="#features">
          Configure {plan.tier} features <ChevronRight size={15} />
        </a>
      )}
    </div>
  )
}
