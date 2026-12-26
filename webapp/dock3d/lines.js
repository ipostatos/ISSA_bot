// Three independent attachment points. u is forward, v is starboard.
// Forces use the same body frame, units (N, m) and yaw sign as dock.html.
export function attachment(s, { u, v }) {
  const c = Math.cos(s.psi),
    d = Math.sin(s.psi)
  return { x: s.x + c * u - d * v, y: s.y + d * u + c * v }
}

export function toggle(s, anchor) {
  const { L, B } = s.hull
  if (anchor ? s.lines[2] : s.lines[0]) {
    if (anchor) s.lines[2] = null
    else s.lines[0] = s.lines[1] = null
    return
  }
  if (Math.hypot(s.u, s.v) > 0.33) return 'dockSlow'
  if (anchor) {
    const line = { u: L * 0.48, v: 0, slack: 0.65 }
    s.lines[2] = { ...line, ...attachment(s, line) }
  } else {
    const q = s.sc.walls.find((w) => w.quay)
    const side = s.y < q.y ? 1 : -1
    const edge = side > 0 ? q.y : q.y + q.h
    const along = Math.abs(Math.sin(s.psi)) < 0.707
    const lines = [-1, 1].map((k) => {
      const point = along
        ? { u: k * 0.36 * L, v: side * Math.sign(Math.cos(s.psi)) * 0.43 * B }
        : { u: side * Math.sign(Math.sin(s.psi)) * 0.45 * L, v: k * 0.4 * B }
      const a = attachment(s, point)
      const x = Math.max(
        q.x + 0.35,
        Math.min(q.x + q.w - 0.35, a.x + Math.sign(a.x - s.x) * 0.8),
      )
      const y = edge + side * 0.44
      return { ...point, x, y, slack: Math.hypot(a.x - x, a.y - y) + 0.08 }
    })
    if (lines.some((l) => l.slack > 4.5)) return 'dockCloser'
    ;[s.lines[0], s.lines[1]] = lines
  }
  s.started = true
}

export function loads(s) {
  let fx = 0,
    fy = 0,
    moment = 0
  const c = Math.cos(s.psi),
    d = Math.sin(s.psi)
  for (const line of s.lines) {
    if (!line) continue
    const a = attachment(s, line),
      x = line.x - a.x,
      y = line.y - a.y
    const len = Math.hypot(x, y)
    if (len <= line.slack) continue
    const u = (c * x + d * y) / len,
      v = (c * y - d * x) / len
    const arm = line.u * v - line.v * u
    const rate = u * s.u + v * s.v + arm * s.r
    const tension = Math.max(0, 9000 * (len - line.slack) - 6500 * rate)
    fx += u * tension
    fy += v * tension
    moment += arm * tension
  }
  return { fx, fy, moment }
}
