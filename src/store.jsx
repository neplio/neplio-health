import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { profile, inventory } from './lib/plan'

// Progress lives in progress.json in Vercel Blob (via /api/progress) so every device sees the same data.
// The browser keeps only the passcode and a backup copy of the last state it saw.
const BACKUP_KEY = 'neplio-health/v1'
const PASS_KEY = 'neplio-health/passcode'
const SAVE_DELAY_MS = 800

const initial = () => ({
  log: {},       // { [day]: { morningWalk, eveningWalk, water, clean, dinnerBy9, steps, meals: {breakfast: true}, note } }
  weighIns: { 1: { weight: profile.startWeightKg, waist: '' } },
  stock: Object.fromEntries(inventory.map((i) => [i.id, i.stock])),
  cooked: [],    // plan days the cook has marked as cooked
})

// Keep only the progress fields; the start date always comes from profile.json.
const clean = (data = {}) => {
  const { startDate, defaultStartDate, savedAt, ...rest } = data
  return { ...initial(), ...rest, stock: { ...initial().stock, ...rest.stock } }
}

const storage = {
  get: (k) => { try { return localStorage.getItem(k) } catch { return null } },
  set: (k, v) => { try { localStorage.setItem(k, v) } catch {} },
  del: (k) => { try { localStorage.removeItem(k) } catch {} },
}

async function request(method, passcode, body) {
  const res = await fetch('/api/progress', {
    method,
    headers: { 'x-passcode': passcode, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  })
  if (res.status === 401) throw Object.assign(new Error('Wrong passcode'), { auth: true })
  if (!res.ok) throw new Error(`Server error ${res.status}`)
  return res.json()
}

const Ctx = createContext(null)

export function StoreProvider({ children }) {
  const [passcode, setPasscode] = useState(() => storage.get(PASS_KEY) || '')
  const [phase, setPhase] = useState(passcode ? 'loading' : 'locked') // locked | loading | ready | error
  const [authError, setAuthError] = useState('')
  const [state, setState] = useState(initial)
  const [sync, setSync] = useState({ status: 'saved', at: null }) // saved | pending | saving | failed
  const skipSave = useRef(true)   // the next state change came from the server, don't echo it back
  const timer = useRef(null)
  const dirty = useRef(false)

  const fromServer = (data) => {
    skipSave.current = true
    setState(clean(data))
    setSync({ status: 'saved', at: data?.savedAt || null })
  }

  const lockOut = (message = '') => {
    storage.del(PASS_KEY)
    setPasscode('')
    setAuthError(message)
    setPhase('locked')
  }

  // Returns true when the state now matches the file.
  const load = useCallback(async (code) => {
    try {
      const data = await request('GET', code)
      if (data?.log) { fromServer(data); return true }
      // No progress in the file yet: start from whatever this browser already had, then write the file.
      const local = storage.get(BACKUP_KEY)
      const seed = clean(local ? JSON.parse(local) : {})
      const { savedAt } = await request('PUT', code, seed)
      fromServer({ ...seed, savedAt })
      return true
    } catch (e) {
      if (e.auth) lockOut('That passcode didn’t work.')
      return false
    }
  }, [])

  // Initial load, unlock and retry.
  useEffect(() => {
    if (phase !== 'loading' || !passcode) return
    let live = true
    load(passcode).then((ok) => {
      if (!live) return
      if (ok) setPhase('ready')
      else setPhase((p) => (p === 'loading' ? 'error' : p))
    })
    return () => { live = false }
  }, [phase, passcode, load])

  const save = useCallback(async (data) => {
    setSync((s) => ({ ...s, status: 'saving' }))
    try {
      const { savedAt } = await request('PUT', passcode, data)
      dirty.current = false
      setSync({ status: 'saved', at: savedAt })
    } catch (e) {
      setSync((s) => ({ ...s, status: 'failed' }))
      if (e.auth) lockOut('Passcode changed — enter the new one.')
    }
  }, [passcode])

  // Save every change to the file shortly after it happens; keep a local backup copy too.
  useEffect(() => {
    if (phase !== 'ready') return
    storage.set(BACKUP_KEY, JSON.stringify(state))
    if (skipSave.current) { skipSave.current = false; return }
    dirty.current = true
    setSync((s) => ({ ...s, status: 'pending' }))
    clearTimeout(timer.current)
    timer.current = setTimeout(() => save(state), SAVE_DELAY_MS)
  }, [state, phase, save])

  // Pick up changes made on another device when this tab comes back into view.
  useEffect(() => {
    if (phase !== 'ready') return
    const onShow = () => { if (document.visibilityState === 'visible' && !dirty.current) load(passcode) }
    const onLeave = (e) => { if (dirty.current) { e.preventDefault(); e.returnValue = '' } }
    document.addEventListener('visibilitychange', onShow)
    addEventListener('beforeunload', onLeave)
    return () => { document.removeEventListener('visibilitychange', onShow); removeEventListener('beforeunload', onLeave) }
  }, [phase, passcode, load])

  const unlock = (code) => {
    const c = code.trim()
    if (!c) return
    storage.set(PASS_KEY, c)
    setAuthError('')
    setPasscode(c)
    setPhase('loading')
  }

  if (phase !== 'ready') {
    return <Gate phase={phase} error={authError} onUnlock={unlock} onRetry={() => setPhase('loading')} />
  }

  const api = {
    // The start date always comes from profile.json — it is never saved.
    state: { ...state, startDate: profile.defaultStartDate },
    sync,
    retrySave: () => save(state),
    updateDay: (day, patch) =>
      setState((s) => ({ ...s, log: { ...s.log, [day]: { ...s.log[day], ...patch } } })),
    toggleMeal: (day, meal) =>
      setState((s) => {
        const e = s.log[day] || {}
        const meals = { ...e.meals, [meal]: !e.meals?.[meal] }
        return { ...s, log: { ...s.log, [day]: { ...e, meals } } }
      }),
    setWeighIn: (day, patch) =>
      setState((s) => ({ ...s, weighIns: { ...s.weighIns, [day]: { ...s.weighIns[day], ...patch } } })),
    setStock: (id, qty) =>
      setState((s) => ({ ...s, stock: { ...s.stock, [id]: Math.max(0, Math.round(qty * 10) / 10) } })),
    addStock: (patch) =>
      setState((s) => {
        const stock = { ...s.stock }
        for (const [id, q] of Object.entries(patch)) stock[id] = Math.round(((stock[id] || 0) + q) * 10) / 10
        return { ...s, stock }
      }),
    markCooked: (day, needs) =>
      setState((s) => {
        const stock = { ...s.stock }
        for (const [id, q] of Object.entries(needs)) stock[id] = Math.max(0, Math.round(((stock[id] || 0) - q) * 10) / 10)
        return { ...s, stock, cooked: [...s.cooked, day] }
      }),
    exportFile: () => {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' })
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = `neplio-health-${new Date().toISOString().slice(0, 10)}.json`
      a.click()
      URL.revokeObjectURL(a.href)
    },
    importFile: async (file) => setState(clean(JSON.parse(await file.text()))),
    reset: () => setState(initial()),
  }

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>
}

function Gate({ phase, error, onUnlock, onRetry }) {
  const [code, setCode] = useState('')
  return (
    <div className="gate">
      <h1>{profile.name}</h1>
      {phase === 'loading' && <p className="muted">Loading your progress…</p>}
      {phase === 'error' && (
        <>
          <p className="muted">Couldn’t reach the server. Check your connection.</p>
          <button className="btn" onClick={onRetry}>Try again</button>
        </>
      )}
      {phase === 'locked' && (
        <form onSubmit={(e) => { e.preventDefault(); onUnlock(code) }}>
          <p className="muted">Enter your passcode. This device will remember it.</p>
          <input type="password" autoComplete="current-password" autoFocus value={code}
            onChange={(e) => setCode(e.target.value)} placeholder="Passcode" />
          <button className="btn" type="submit">Open</button>
          {error && <p className="warn small">{error}</p>}
        </form>
      )}
    </div>
  )
}

export const useStore = () => useContext(Ctx)
