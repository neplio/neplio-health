import { profile, weightSeries, weekAverage } from '../lib/plan'

export default function WeightChart({ weighIns }) {
  const pts = weightSeries(weighIns)
  const avg = pts.map((p) => ({ day: p.day, w: weekAverage(pts, p.day) }))
  const W = 320, H = 120, P = 24
  const target = profile.startWeightKg - profile.targetLossKg
  const min = Math.min(target, ...pts.map((p) => p.w)) - 1
  const max = Math.max(profile.startWeightKg, ...pts.map((p) => p.w)) + 1
  const x = (d) => P + ((d - 1) / (profile.durationDays - 1)) * (W - P * 2)
  const y = (w) => P / 2 + ((max - w) / (max - min)) * (H - P)
  const last = pts.at(-1)
  const ticks = [1, 15, 29, 43, 57, 71, 85, profile.durationDays]

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="Daily weight with 7-day average">
      <line x1={P} x2={W - P} y1={y(target)} y2={y(target)} className="chart-target" />
      <text x={W - P} y={y(target) - 4} textAnchor="end" className="chart-label">goal {target} kg</text>
      {pts.map((p) => <circle key={p.day} cx={x(p.day)} cy={y(p.w)} r="1.8" className="chart-dot chart-faint" />)}
      <polyline points={avg.map((p) => `${x(p.day)},${y(p.w)}`).join(' ')} className="chart-line" />
      {last && <text x={x(last.day)} y={y(last.w) - 7} textAnchor="middle" className="chart-label">{last.w}</text>}
      {ticks.map((d) => (
        <text key={d} x={x(d)} y={H - 2} textAnchor="middle" className="chart-axis">D{d}</text>
      ))}
    </svg>
  )
}
