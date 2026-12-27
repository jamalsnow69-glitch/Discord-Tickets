import { useEffect, useState } from 'react'
import { api } from '../api'
import '../tickets.css'

export default function AccessTickets() {
  const [servers, setServers] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    api('/support/servers')
      .then(data => setServers(data.servers))
      .catch(e => setError(e.message))
      .finally(() => setLoading(false))
  }, [])

  return (
    <div className="ticket-access">
      <h1>Access Tickets</h1>
      <p>Manage tickets in servers you provide support for.</p>

      {loading && <p>Loading servers...</p>}
      {error && <p className="ticket-error">{error}</p>}

      {!loading && !error && servers.length === 0 && (
        <div className="ticket-empty">
          You do not have a support role in any connected server.
        </div>
      )}

      <div className="support-grid">
        {servers.map(server => (
          <div className="support-card" key={server.id}>
            <div className="support-avatar">
              {server.icon ? (
                <img
                  src={`https://cdn.discordapp.com/icons/${server.id}/${server.icon}.png`}
                  alt=""
                />
              ) : server.name.slice(0, 2).toUpperCase()}
            </div>

            <div className="support-info">
              <h3>{server.name}</h3>
              <p>{server.openTickets} open tickets</p>
            </div>

            <a
              className="ticket-button"
              href={`/server/${server.id}/tickets`}
            >
              Open
            </a>
          </div>
        ))}
      </div>
    </div>
  )
}