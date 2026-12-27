import { useState, useEffect, useRef } from 'react'
import { api } from '../api'
import './link.css'

export default function LinkPrompt({ me, refresh }) {
  const [link, set] = useState(null)
  const [hidden, hide] = useState('')
  const [now, tick] = useState(Date.now)
  const [copied, copy] = useState('')
  const [offline, fail] = useState(false)
  const dialog = useRef(null)
  const latest = useRef()
  latest.current = { me, refresh }
  const uid = me?.user?.id

  useEffect(() => {
    if (!uid) return
    let live = true,
      timer,
      running = false
    async function poll() {
      if (!live || running || document.hidden) return
      running = true
      clearTimeout(timer)
      try {
        const data = await api('/link-status')
        if (!live) return
        if (data.user !== uid) {
          set(null)
          location.reload()
          return
        }
        fail(false)
        const time = Date.now()
        tick(time)
        set(data.id ? { ...data, until: time + data.remaining } : null)
        if (data.linked && !latest.current.me.guilds.some((g) => g.id === data.guild && g.connected)) {
          await latest.current.refresh()
        }
      } catch {
        if (live) {
          fail(true)
          set(null)
        }
      } finally {
        running = false
        if (live) timer = setTimeout(poll, 3000)
      }
    }
    function visibility() {
      if (document.hidden) {
        set(null)
        clearTimeout(timer)
      } else poll()
    }
    poll()
    document.addEventListener('visibilitychange', visibility)
    return () => {
      live = false
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [uid])

  const seconds = link ? Math.max(0, Math.ceil((link.until - now) / 1000)) : 0
  const visible = !!link?.key && seconds > 0 && hidden !== link.id
  useEffect(() => {
    if (!link?.id) return
    copy('')
    const timer = setInterval(() => tick(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [link?.id])
  useEffect(() => {
    if (visible && dialog.current && !dialog.current.open) dialog.current.showModal()
  }, [visible, link?.id])
  if (offline)
    return (
      <div className="linkNotice" role="status">
        Reconnecting to Ticketly…
      </div>
    )
  if (!link || !seconds || link.user !== uid) return null
  if (link.linked)
    return hidden === link.id + 'done' ? null : (
      <div className="linkNotice" role="status">
        <span>{link.name} linked</span>
        <a href="/?page=connected#connected">Connected Servers →</a>
        <button aria-label="Dismiss confirmation" onClick={() => hide(link.id + 'done')}>
          ×
        </button>
      </div>
    )
  if (!visible)
    return (
      <button className="linkNotice" onClick={() => hide('')}>
        Show server code
      </button>
    )
  async function copyKey() {
    try {
      await navigator.clipboard.writeText(link.key)
      copy('Copied')
    } catch {
      copy('Select the digits to copy')
    }
  }
  return (
    <dialog
      ref={dialog}
      className="linkDialog"
      aria-labelledby="linkTitle"
      onCancel={() => hide(link.id)}
    >
      <div className="linkTop">
        <span>DISCORD SERVER</span>
        <button aria-label="Hide code" onClick={() => hide(link.id)}>
          ×
        </button>
      </div>
      <h2 id="linkTitle">Link {link.name}</h2>
      <p>
        Return to this server in Discord. Run <code>/link-bot</code> and paste these digits into{' '}
        <code>key</code>.
      </p>
      <div className="linkDigits" aria-label="Server code">
        {link.key}
      </div>
      <div className="linkBottom">
        <span>
          Expires in {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
        </span>
        <button className="primary" onClick={copyKey}>
          {copied || 'Copy code'}
        </button>
      </div>
      <small>Only use this code with your own account in this server. Keep it out of chat.</small>
    </dialog>
  )
}
