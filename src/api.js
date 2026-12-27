function buildLoginURL() {
  const params = new URLSearchParams(location.search)

  const target =
    location.pathname +
    location.search +
    location.hash

  params.set('returnTo', target)

  return '/api/login?' + params.toString()
}

export async function api(path, body, signal) {
  const isPost = body !== undefined

  const options = {
    method: isPost ? 'POST' : 'GET',

    credentials: 'include',

    cache: 'no-store',

    signal,

    headers: {
      Accept: 'application/json',

      ...(isPost
        ? { 'Content-Type': 'application/json' }
        : {}),
    },

    ...(isPost
      ? { body: JSON.stringify(body ?? {}) }
      : {}),
  }

  const response = await fetch(
    '/api' + path,
    options,
  )

  const data = await response
    .json()
    .catch(() => null)

  if (!response.ok || !data) {
    throw Object.assign(
      Error(
        data?.error ||
        'Could not reach the ticket service. Check the API and try again.',
      ),

      {
        status: response.status,
      },
    )
  }

  return data
}

export const date = value =>
  new Date(value).toLocaleString()

export const fields = form =>
  Object.fromEntries(new FormData(form))

export const deskURL = (id, page = 'overview') =>
  '/?server=' + id + '#' + page

export const threadURL = (serverId, ticketId) =>
  `/server/${serverId}/thread/${ticketId}`

export const supportURL = serverId =>
  `/server/${serverId}/tickets`

export const loginURL = buildLoginURL()

export const errorText = e => {
  if (e.status === 401) {
    return 'Your session has expired. Please sign in again.'
  }

  if (e.name === 'TypeError') {
    return 'Connection interrupted. Check the server and retry.'
  }

  return e.message
}