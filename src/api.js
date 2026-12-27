export async function api(path, body, signal) {
  const isPost = body !== undefined

  const options = {
    method: isPost ? 'POST' : 'GET',
    credentials: 'include',
    cache: 'no-store',
    signal,
    headers: {
      Accept: 'application/json',
      ...(isPost ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(isPost ? { body: JSON.stringify(body ?? {}) } : {}),
  }

  const response = await fetch('/api' + path, options)
  const data = await response.json().catch(() => null)

  if (response.status === 401) {
    location.assign('/')
  }

  if (!response.ok || !data) {
    throw Object.assign(
      Error(
        data?.error ||
        'Could not reach the ticket service. Check the API and try again.'
      ),
      { status: response.status },
    )
  }

  return data
}

export const date = (value) =>
  new Date(value).toLocaleString()

export const fields = (form) =>
  Object.fromEntries(new FormData(form))

export const deskURL = (id, page = 'overview') =>
  '/?server=' + id + '#' + page

export const loginURL =
  '/api/login' + location.search

export const errorText = (e) =>
  e.name === 'TypeError'
    ? 'Connection interrupted. Check the server and retry.'
    : e.message