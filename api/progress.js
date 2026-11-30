// Reads and writes the tracker's progress as one JSON file in the private Vercel Blob store.
// Every request must send the passcode (APP_PASSCODE env var) in the x-passcode header.
import { get, put } from '@vercel/blob'
import { timingSafeEqual } from 'node:crypto'

const PATH = 'progress.json'
const MAX_BYTES = 1_000_000

const json = (body, status = 200) =>
  Response.json(body, { status, headers: { 'cache-control': 'no-store' } })

async function authorized(request) {
  const expected = Buffer.from(process.env.APP_PASSCODE || '')
  const given = Buffer.from(request.headers.get('x-passcode') || '')
  const ok = expected.length > 0 && given.length === expected.length && timingSafeEqual(given, expected)
  if (!ok) await new Promise((r) => setTimeout(r, 600)) // slow down guessing
  return ok
}

export async function GET(request) {
  if (!(await authorized(request))) return json({ error: 'Wrong passcode' }, 401)
  const file = await get(PATH, { access: 'private', useCache: false })
  if (!file || file.statusCode !== 200) return json(null)
  return new Response(file.stream, {
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  })
}

export async function PUT(request) {
  if (!(await authorized(request))) return json({ error: 'Wrong passcode' }, 401)
  const text = await request.text()
  if (text.length > MAX_BYTES) return json({ error: 'Too large' }, 413)
  let data
  try { data = JSON.parse(text) } catch { return json({ error: 'Not JSON' }, 400) }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return json({ error: 'Expected an object' }, 400)

  const savedAt = new Date().toISOString()
  await put(PATH, JSON.stringify({ ...data, savedAt }, null, 2), {
    access: 'private',
    allowOverwrite: true,
    addRandomSuffix: false,
    contentType: 'application/json',
  })
  return json({ ok: true, savedAt })
}
