// Metres, seconds and newtons. World axes are east and south. Wave and wind
// directions are compass bearings FROM which the sea approaches.
const rad = Math.PI / 180
const gravity = 9.81
const sinc = (x) => (Math.abs(x) < 1e-6 ? 1 : Math.sin(x) / x)

function spectrum(height, from) {
  // A short, sheltered fetch. The amplitude sum is half the selected
  // crest-to-trough height. The components disperse at different speeds.
  return [
    [0, 1, 0.66],
    [24, 0.67, 0.23],
    [-37, 0.41, 0.11],
  ].map(([angle, length, weight], i) => {
    const k = (2 * Math.PI) / ((10 + 20 * height) * length)
    const dir = (from + angle) * rad
    return {
      x: -k * Math.sin(dir),
      y: k * Math.cos(dir),
      amplitude: height * 0.5 * weight,
      frequency: Math.sqrt(gravity * k),
      offset: i * 2.25,
    }
  })
}

// One phase for the shader, the hull and the force integrator. Average the
// surface over a rectangular waterplane rather than balancing a long yacht
// on a single point. Short waves largely cancel under the hull.
export function sampleWaves(m, s, pose = m) {
  const c = Math.cos(s.psi),
    d = Math.sin(s.psi)
  const { L, B, m: mass, twin } = s.hull
  let z = 0,
    pitch = 0,
    roll = 0,
    yaw = 0
  for (const w of m.waves) {
    const phase = w.x * s.x + w.y * s.y + w.offset - w.frequency * m.clock
    const ku = w.x * c + w.y * d
    const kv = w.y * c - w.x * d
    const along = ku * L * 0.39
    const across = kv * B * 0.43
    const a =
      w.amplitude * sinc(along) * (twin ? Math.cos(across) : sinc(across))
    const slope = a * Math.cos(phase)
    const elevation = a * Math.sin(phase)
    z += elevation
    pitch += ku * slope
    roll += kv * slope
    yaw += ku * kv * elevation
  }
  pose.heave = z
  pose.pitch = pitch
  pose.roll = roll
  if (pose !== m) return
  // Filtered horizontal wave excitation and yaw from the difference in
  // transverse acceleration at bow and stern. This is a harbour approximation.
  m.fx = -mass * gravity * 0.2 * pitch
  m.fy = -mass * gravity * 0.32 * roll
  m.moment = (mass * gravity * 0.18 * yaw * L * L) / 12
}

// Four hanging cylinders per selected side. The same stations and
// compression are used by the instanced model, plan view and contact solver.
function fenders(hull, side) {
  const out = []
  if (side === 'none') return out
  for (const sign of [-1, 1]) {
    if ((side === 'port' && sign > 0) || (side === 'starboard' && sign < 0))
      continue
    const widths = hull.twin
      ? [0.99, 1, 0.99, 0.97]
      : hull.vector
        ? [0.96, 1, 0.986, 0.91]
        : [0.94, 0.99, 0.99, 0.87]
    const radius = hull.vector ? 0.115 : 0.145
    for (const [i, station] of [-0.34, -0.15, 0.02, 0.17].entries()) {
      out.push({
        u: station * hull.L,
        v: sign * ((widths[i] * hull.B) / 2 + radius),
        radius,
        compression: 0,
      })
    }
  }
  return out
}

function contact(m, f, nx, ny, depth, s) {
  const arm = f.u * ny - f.v * nx
  const approach = -(s.u * nx + s.v * ny + s.r * arm)
  const ratio = Math.min(1, depth / (2 * f.radius))
  // Progressive spring with viscous loss. No suction on separation and
  // limited energy absorption: the original hull collision still applies.
  const load = Math.max(
    0,
    Math.min(7600, 2600 * ratio + 4400 * ratio * ratio + 5100 * approach),
  )
  m.fx += nx * load
  m.fy += ny * load
  m.moment += arm * load
  f.compression = Math.max(f.compression, ratio)
  m.compression = Math.max(m.compression, ratio)
}

function advance(s, dt, windForce) {
  const m = s.motion
  m.clock += dt
  sampleWaves(m, s)
  const { twin, vector, m: mass } = s.hull
  const stability = twin ? 3.2 : vector ? 0.78 : 1.05
  const height = twin ? 1.95 : vector ? 1.05 : 1.65
  const heel = Math.atan((-windForce * height) / (mass * gravity * stability))
  m.heel += (heel - m.heel) * (1 - Math.exp(-dt / 0.85))
  contacts(m, s)
}

function contacts(m, s) {
  const c = Math.cos(s.psi),
    d = Math.sin(s.psi)
  m.compression = 0
  for (const f of m.fenders) {
    f.compression = 0
    const x = s.x + f.u * c - f.v * d
    const y = s.y + f.u * d + f.v * c
    for (const ob of m.obstacles) {
      const reach = f.radius + (ob.r || 0)
      const right = ob.x + (ob.w || 0),
        bottom = ob.y + (ob.h || 0)
      if (
        x < ob.x - reach ||
        x > right + reach ||
        y < ob.y - reach ||
        y > bottom + reach
      )
        continue
      let dx = x - Math.max(ob.x, Math.min(right, x))
      let dy = y - Math.max(ob.y, Math.min(bottom, y))
      const dist = Math.hypot(dx, dy)
      if (dist >= reach) continue
      let depth = reach - dist
      if (dist > 0) {
        dx /= dist
        dy /= dist
      } else {
        // The centre of a crushed fender can pass the pier face before
        // the hull reaches it. Keep the restoring force on that face.
        const edge = Math.min(x - ob.x, right - x, y - ob.y, bottom - y)
        dx = edge === x - ob.x ? -1 : edge === right - x ? 1 : 0
        dy = dx ? 0 : edge === y - ob.y ? -1 : 1
        depth += edge
      }
      contact(m, f, dx * c + dy * d, dy * c - dx * d, depth, s)
    }
  }
}

// Do not insert a fender into an occupied gap or pull one from under load.
function refit(s, side) {
  const m = s.motion
  const proposed = fenders(s.hull, side)
  const probe = {
    fenders: proposed,
    obstacles: m.obstacles,
    fx: 0,
    fy: 0,
    moment: 0,
  }
  contacts(probe, s)
  if (m.compression > 0 || probe.compression > 0) return false
  m.fenders = proposed
  return true
}

export function conditions(s, cfg) {
  const height =
    cfg.waveHeight >= 0
      ? Math.max(0, Math.min(0.6, Number(cfg.waveHeight) || 0))
      : Math.min(0.45, s.windKn * 0.016)
  const m = {
    clock: s.time,
    height,
    heel: 0,
    compression: 0,
    gust: Math.min(50, Math.max(0, Number(cfg.gustPct ?? 30))) / 100,
    waves: spectrum(
      height,
      Number.isFinite(cfg.waveDir) ? cfg.waveDir : s.windDir,
    ),
    fenders: fenders(s.hull, cfg.fenders),
    obstacles: [
      ...s.sc.walls.filter((w) => !w.soft),
      ...s.sc.boats,
      ...s.sc.poles,
    ],
    advance,
    refit,
  }
  sampleWaves(m, s)
  return m
}
