import pg from 'pg'
import { createApp } from './app.js'
import { schema, store } from './store.js'
import { client, guildFor, notify, startBot } from './bot.js'

const env = process.env
for (const key of [
  'APP_URL',
  'DATABASE_URL',
  'DISCORD_CLIENT_ID',
  'DISCORD_CLIENT_SECRET',
  'DISCORD_BOT_TOKEN',
  'SESSION_SECRET',
]) {
  if (!env[key]) throw Error('Missing ' + key + ' — see .env.example')
}
if (env.SESSION_SECRET.length < 32) throw Error('Use a random SESSION_SECRET of at least 32 characters.')
const url = new URL(env.APP_URL)
if (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname))
  throw Error('APP_URL must use HTTPS outside localhost.')
env.APP_URL = url.origin
// External Render URLs require TLS. Leave existing driver settings and internal URLs alone.
const database = new URL(env.DATABASE_URL)
if (
  database.hostname.endsWith('.render.com') &&
  !database.searchParams.has('sslmode') &&
  !database.searchParams.has('ssl')
) {
  database.searchParams.set('sslmode', 'verify-full')
}
const pool = new pg.Pool({ connectionString: database.href, connectionTimeoutMillis: 10000 })
pool.on('error', (err) => console.error('Database connection error', err.code))
await pool.query(schema)
const db = store(pool, notify, env)
const app = createApp({ pool, db, env, guildFor, online: () => client.isReady() })
const port = Number(env.PORT || 8356)
const server = app.listen(port, '0.0.0.0', () => console.log('Ticketly API on port ' + port))
startBot(db, env).catch(() => {
  console.error('Discord connection failed. Check DISCORD_BOT_TOKEN.')
  process.exit(1)
})
async function stop() {
  server.close(async () => {
    await client.destroy()
    await pool.end()
    process.exit(0)
  })
}
process.once('SIGINT', stop)
process.once('SIGTERM', stop)
