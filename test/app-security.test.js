import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createApp } from '../server/app.js'

const origin = 'https://ticketly.example'
const app = createApp({
  pool: {},
  db: {
    all: async () => [],
    event: async () => {},
  },
  env: {
    APP_URL: origin,
    DISCORD_CLIENT_ID: 'test-client',
    NODE_ENV: 'production',
    SESSION_SECRET: 'test-session-secret-with-more-than-32-characters',
  },
  guildFor: () => null,
  online: () => true,
})

let server
let base

before(async () => {
  server = app.listen(0, '127.0.0.1')
  await new Promise((resolve, reject) => {
    server.once('listening', resolve)
    server.once('error', reject)
  })
  base = `http://127.0.0.1:${server.address().port}`
})

after(async () => {
  if (server?.listening) {
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    )
  }
})

test('allows same-origin JSON mutations and rejects invalid origin or request type', async () => {
  const allowed = await fetch(base + '/api/security-probe', {
    method: 'POST',
    headers: {
      Origin: origin,
      'Content-Type': 'application/json',
    },
    body: '{}',
  })
  assert.equal(allowed.status, 404)
  assert.equal(allowed.headers.get('x-ticketly-revision'), 'origin-fix-v3')

  const wrongOrigin = await fetch(base + '/api/security-probe', {
    method: 'POST',
    headers: {
      Origin: 'https://untrusted.example',
      'Content-Type': 'application/json',
    },
    body: '{}',
  })
  assert.equal(wrongOrigin.status, 403)
  assert.equal((await wrongOrigin.json()).code, 'ORIGIN_MISMATCH')

  const wrongType = await fetch(base + '/api/security-probe', {
    method: 'POST',
    headers: {
      Origin: origin,
      'Content-Type': 'text/plain',
    },
    body: 'not json',
  })
  assert.equal(wrongType.status, 415)
  assert.equal((await wrongType.json()).code, 'INVALID_CONTENT_TYPE')
})
