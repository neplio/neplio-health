import profile from '../data/profile.json'
import dietRoster from '../data/dietRoster.json'
import exerciseRoster from '../data/exerciseRoster.json'
import recipes from '../data/recipes.json'
import inventory from '../data/inventory.json'
import timetable from '../data/timetable.json'

// Meal order and times come from timetable.json, so changing a time there updates every page.
const mealSlots = timetable.filter((s) => s.meal)
const to12h = (t) => { const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')}` }
const NAMES = { breakfast: 'Breakfast', fruit: 'Fruit', lunch: 'Lunch', snack: 'Snack', dinner: 'Dinner' }
export const MEALS = mealSlots.map((s) => s.meal)
export const MEAL_LABELS = Object.fromEntries(mealSlots.map((s) => [s.meal, `${NAMES[s.meal]} · ${to12h(s.time)}`]))
export const HABITS = [
  { id: 'morningWalk', label: 'Morning walk' },
  { id: 'eveningWalk', label: 'Evening walk' },
  { id: 'water', label: 'Water 3 L' },
  { id: 'clean', label: 'No sugar / fried' },
  { id: 'dinnerBy9', label: 'Dinner done by 9:30 pm' },
]

const DAY_MS = 86400000
const parse = (iso) => new Date(iso + 'T00:00:00')

export function dateForDay(startDate, day) {
  return new Date(parse(startDate).getTime() + (day - 1) * DAY_MS)
}

export function dayForDate(startDate, date = new Date()) {
  const today = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  return Math.floor((today - parse(startDate)) / DAY_MS) + 1
}

export const fmtDate = (d) => d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
export const fmtDay = (d) => d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })

export const diet = (day) => dietRoster.find((d) => d.day === day)
export const exercise = (day) => exerciseRoster.find((d) => d.day === day)
export const clampDay = (day) => Math.min(Math.max(day, 1), profile.durationDays)

export function dayScore(entry = {}) {
  const done = HABITS.filter((h) => entry[h.id]).length
  return done / HABITS.length
}

/** Ingredient totals needed to cook the given plan days. */
export function requirements(days) {
  const totals = {}
  const add = (id, qty) => (totals[id] = (totals[id] || 0) + qty)
  for (const day of days) {
    const d = diet(day)
    if (!d) continue
    for (const m of MEALS) for (const [id, q] of Object.entries(recipes[d[m]] || {})) add(id, q)
    for (const [id, q] of Object.entries(recipes._daily)) add(id, q)
  }
  return totals
}

/** Logged weights as [{ day, w }] sorted by day, skipping blanks. */
export function weightSeries(weighIns = {}) {
  return Object.entries(weighIns)
    .map(([day, e]) => ({ day: Number(day), w: parseFloat(e?.weight) }))
    .filter((p) => !isNaN(p.w))
    .sort((a, b) => a.day - b.day)
}

/** Average of the weights logged in the 7 days ending on `day`. */
export function weekAverage(series, day) {
  const win = series.filter((p) => p.day > day - 7 && p.day <= day)
  return win.length ? win.reduce((s, p) => s + p.w, 0) / win.length : null
}

export const ingredient = (id) => inventory.find((i) => i.id === id)
export { profile, dietRoster, exerciseRoster, recipes, inventory }
