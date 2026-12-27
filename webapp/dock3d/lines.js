// Three independent attachment points. u is forward, v is starboard.
// Forces use the same body frame, units (N, m) and yaw sign as dock.html.
export function attachment(s, { u, v }) {
  const c = Math.cos(s.psi),
    d = Math.sin(s.psi)
  return { x: s.x + c * u - d * v, y: s.y + d * u + c * v }
}

// Cleats and cables share the same metre grid. The isolated pontoon can be
// approached from either side, the other quays only from the north.
export function cleats(q, height) {
  const points = []
  for (const side of q.y + q.h < height ? [1, -1] : [1]) {
    const y = side > 0 ? q.y + 0.44 : q.y + q.h - 0.44
    for (let x = q.x + 2; x < q.x + q.w - 1; x += 2) points.push({ x, y, side })
  }
  return points
}

export function label(point) {
  if (point.along) return point.u < 0 ? 'dockStern' : 'dockBow'
  return point.v < 0 ? 'dockPortSide' : 'dockStbdSide'
}

// Keep the same pair of fairleads until the last line is cast off, including
// when a spring pivots the hull past 45 degrees.
export function pair(s) {
  const { L, B } = s.hull
  const quay = s.sc.walls.find((wall) => wall.quay)
  const held = s.lines[0] || s.lines[1]
  const south = quay.y + quay.h < s.sc.H && s.y > quay.y + quay.h / 2
  const side = held?.side ?? (south ? -1 : 1)
  const along = held?.along ?? Math.abs(Math.sin(s.psi)) < Math.SQRT1_2
  const points = cleats(quay, s.sc.H).filter((p) => p.side === side)
  const used = new Set(
    s.lines
      .slice(0, 2)
      .filter(Boolean)
      .map((l) => l.x),
  )
  return [-1, 1].map((k, i) => {
    if (s.lines[i]) return s.lines[i]
    const point = along
      ? {
          u: k * 0.36 * L,
          v: held?.v ?? side * Math.sign(Math.cos(s.psi)) * 0.43 * B,
        }
      : {
          u: held?.u ?? side * Math.sign(Math.sin(s.psi)) * 0.45 * L,
          v: k * 0.4 * B,
        }
    const a = attachment(s, point)
    const aim = a.x + Math.sign(a.x - s.x) * 0.8
    let best
    for (const p of points) {
      if (used.has(p.x)) continue
      if (!best || Math.abs(aim - p.x) < Math.abs(aim - best.x)) best = p
    }
    used.add(best.x)
    const slack = Math.hypot(a.x - best.x, a.y - best.y) + 0.08
    return { ...point, ...best, along, slack }
  })
}

export function secured(s, anchor) {
  return Boolean(anchor ? s.lines[2] : s.lines[0] || s.lines[1])
}

const tooFast = (s) => Math.hypot(s.u, s.v) > 0.6 * 0.5144
export function toggle(s, anchor) {
  if (secured(s, anchor)) {
    if (anchor) s.lines[2] = null
    else s.lines[0] = s.lines[1] = null
    return
  }
  if (tooFast(s)) return 'dockSlow'
  if (anchor) {
    const line = { u: s.hull.L * 0.48, v: 0, slack: 0.65 }
    s.lines[2] = { ...line, ...attachment(s, line) }
  } else {
    const candidates = pair(s)
    for (const [i, line] of candidates.entries())
      if (line.slack <= 4.5) s.lines[i] = line
    if (!secured(s, false)) return 'dockCloser'
  }
  s.started = true
}

export function toggleOne(s, i) {
  if (s.lines[i]) {
    s.lines[i] = null
    return
  }
  if (tooFast(s)) return 'dockSlow'
  const line = pair(s)[i]
  if (line.slack > 4.5) return 'dockCloser'
  s.lines[i] = line
  s.started = true
}

// Lengths are horizontal. For the anchor this models swinging room at the
// bow, without pretending the simulator knows the local depth or rode scope.
export function limit(i) {
  return i === 2
    ? { min: 0.15, max: 12.15, step: 0.5 }
    : { min: 0.4, max: 9, step: 0.2 }
}
export function adjust(s, i, direction) {
  const line = s.lines[i]
  if (!line) return
  const { min, max, step } = limit(i)
  // Never create a large impulse by repeatedly hauling a taut line.
  const a = attachment(s, line)
  const floor = Math.max(min, Math.hypot(line.x - a.x, line.y - a.y) - 0.2)
  if (direction < 0 && line.slack <= floor + 0.001) return 'dockTaut'
  line.slack =
    direction < 0
      ? Math.max(floor, line.slack - step)
      : Math.min(max, line.slack + step)
}

export function force(s, line) {
  const a = attachment(s, line)
  const x = line.x - a.x,
    y = line.y - a.y
  const len = Math.hypot(x, y)
  if (len <= line.slack) return { fx: 0, fy: 0, moment: 0, tension: 0 }
  const c = Math.cos(s.psi),
    d = Math.sin(s.psi)
  const u = (c * x + d * y) / len,
    v = (c * y - d * x) / len
  const arm = line.u * v - line.v * u
  const rate = u * s.u + v * s.v + arm * s.r
  const tension = Math.max(0, 9000 * (len - line.slack) - 6500 * rate)
  return { fx: u * tension, fy: v * tension, moment: arm * tension, tension }
}
export function loads(s) {
  const result = { fx: 0, fy: 0, moment: 0 }
  for (const line of s.lines) {
    if (!line) continue
    const f = force(s, line)
    result.fx += f.fx
    result.fy += f.fy
    result.moment += f.moment
  }
  return result
}
