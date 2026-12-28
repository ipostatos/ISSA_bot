import { finishId } from './finish.js?v=1'
import { helm } from './helm.js?v=2'
import * as T from '../vendor/three/three.module.min.js'
const V = T.Vector3
export function random(seed = 200) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}
const unit = new T.BoxGeometry(),
  up = new V(0, 1, 0)
// Rounded surfaces only need positions and normals. A shared five-cell
// grid keeps 216 vertices instead of expanding the 300 triangles to 900.
// Batch.add copies each position immediately, so this template stays on CPU.
const rounded = new T.BoxGeometry(1, 1, 1, 5, 5, 5)
const corners = rounded.attributes.position.array.slice()
const directions = rounded.attributes.normal
for (let i = 0; i < directions.count; i++) {
  const n = new V().fromArray(corners, 3 * i)
  for (let axis = 0; axis < 3; axis++) {
    const k = 3 * i + axis
    corners[k] = Math.sign(corners[k])
    n.setComponent(axis, n.getComponent(axis) - corners[k] * 0.1)
  }
  n.normalize()
  directions.setXYZ(i, n.x, n.y, n.z)
}
const colors = new Map()
const spheres = new Map()
function rgb(color) {
  if (!colors.has(color)) colors.set(color, new T.Color(color))
  return colors.get(color)
}
// Bake static parts together so each material needs just one draw.
export class Batch {
  constructor(coated = false) {
    if (coated) this.finish = []
    this.indices = []
    this.pos = []
    this.col = []
    this.norm = []
  }
  add(geo, color, x, y, z, scale = [1, 1, 1], ax = 0, ay = 0, az = 0) {
    const q =
      ax instanceof T.Quaternion
        ? ax
        : new T.Quaternion().setFromEuler(new T.Euler(ax, ay, az))
    const p = new V(),
      n = new V(),
      s = new V(...scale),
      c = rgb(color)
    const { position, normal } = geo.attributes
    // Keep each source vertex once, including intentional normal seams.
    const base = this.pos.length / 3
    if (geo.index) {
      for (const index of geo.index.array) this.indices.push(base + index)
    }
    const id = this.finish && finishId(color)
    for (let j = 0; j < position.count; j++) {
      if (this.finish) this.finish.push(id)
      if (!geo.index) this.indices.push(base + j)
      p.fromBufferAttribute(position, j).multiply(s).applyQuaternion(q)
      n.fromBufferAttribute(normal, j).divide(s).applyQuaternion(q).normalize()
      this.pos.push(x + p.x, y + p.y, z + p.z)
      this.norm.push(n.x, n.y, n.z)
      this.col.push(c.r, c.g, c.b)
    }
  }
  box(c, x, y, z, w, h, l, ...rot) {
    this.add(unit, c, x, y, z, [w, h, l], ...rot)
  }
  round(c, x, y, z, w, h, l, r, ...rot) {
    const radius = Math.min(r, w / 2, h / 2, l / 2)
    const p = rounded.attributes.position
    for (let i = 0; i < p.count; i++) {
      p.setXYZ(
        i,
        corners[3 * i] * (w / 2 - radius) + directions.getX(i) * radius,
        corners[3 * i + 1] * (h / 2 - radius) + directions.getY(i) * radius,
        corners[3 * i + 2] * (l / 2 - radius) + directions.getZ(i) * radius,
      )
    }
    this.add(rounded, c, x, y, z, [1, 1, 1], ...rot)
  }
  cyl(c, x, y, z, rt, rb, h, k = 12) {
    this.add(new T.CylinderGeometry(rt, rb, h, k), c, x, y, z)
  }
  rod(c, a, b, r = 0.012, k = 6, r2 = r) {
    const v = new V(...b).sub(new V(...a))
    this.add(
      new T.CylinderGeometry(r2, r, v.length(), k),
      c,
      ...a.map((u, i) => (u + b[i]) / 2),
      [1, 1, 1],
      new T.Quaternion().setFromUnitVectors(up, v.normalize()),
    )
  }
  ball(c, x, y, z, w, h, l, k = 10) {
    if (!spheres.has(k))
      spheres.set(
        k,
        k === 6
          ? new T.IcosahedronGeometry(1, 0)
          : new T.SphereGeometry(1, k, 8),
      )
    this.add(spheres.get(k), c, x, y, z, [w, h, l])
  }
  face(c, a, b, d, e) {
    const n = new V(...b)
        .sub(new V(...a))
        .cross(new V(...d).sub(new V(...a)))
        .normalize(),
      f = rgb(c)
    const base = this.pos.length / 3
    this.indices.push(base, base + 1, base + 2)
    if (e) this.indices.push(base, base + 2, base + 3)
    for (const p of e ? [a, b, d, e] : [a, b, d]) {
      this.pos.push(...p)
      this.norm.push(n.x, n.y, n.z)
      this.col.push(f.r, f.g, f.b)
      if (this.finish) this.finish.push(finishId(c))
    }
  }
  build(opts = {}) {
    const geo = new T.BufferGeometry()
    geo.setIndex(this.indices)
    if (this.finish)
      geo.setAttribute('finishId', new T.Uint8BufferAttribute(this.finish, 1))
    for (const [name, data] of Object.entries({
      position: this.pos,
      normal: this.norm,
      color: this.col,
    }))
      geo.setAttribute(name, new T.Float32BufferAttribute(data, 3))
    const m = new T.Mesh(
      geo,
      new T.MeshPhongMaterial({
        vertexColors: true,
        side: T.DoubleSide,
        specular: 0x151515,
        ...opts,
      }),
    )
    m.receiveShadow = m.castShadow = true
    return m
  }
}
const rubber = 0x17202b,
  white = 0xfaf9ef,
  trim = 0x006f71,
  steel = 0xa7b4bd,
  spar = 0xb4bec5, // painted aluminium masts, deliberately without a finish
  glass = 0x10283b,
  teak = 0xc08a55
const stations = [
  [-5.85, 0.055],
  [-5, 0.54],
  [-4, 1],
  [-3, 1.34],
  [-2, 1.6],
  [-1, 1.76],
  [0, 1.85],
  [1, 1.87],
  [2, 1.85],
  [3, 1.8],
  [4, 1.72],
  [5, 1.62],
  [5.65, 1.54],
]
function beam(z) {
  for (let i = 1; i < stations.length; i++) {
    const [end, w] = stations[i],
      [start, v] = stations[i - 1]
    if (z <= end) return v + ((w - v) * (z - start)) / (end - start)
  }
  return 1.54
}
// A flaked line on a bench, clear of the working area around the wheel.
function coil(b, x, y, z) {
  for (let turn = 0; turn < 5; turn++) {
    b.add(
      new T.TorusGeometry(0.065 + turn * 0.019, 0.0095, 5, 21),
      turn % 2 ? 0xf9e9c2 : 0xe5cc97,
      x,
      y,
      z,
      [1, 1.43, 1],
      -Math.PI / 2,
    )
  }
  b.rod(0xe5cc97, [x - 0.15, y, z], [x - 0.15, y, z + 0.23], 0.009)
}

export function yacht(detail = true, stripe = trim) {
  const group = new T.Group(),
    b = new Batch(detail),
    m = new Batch(detail),
    rng = random()
  const bands = [
    [-0.62, 0.65, 0x293d49],
    [0.06, 0.87, stripe],
    [0.15, 0.89, white],
    [0.23, 0.9, stripe],
    [0.26, 0.91, white],
    [0.98, 0.988, stripe],
    [1.04, 0.995, white],
    [1.12, 1, teak],
    [1.16, 1, teak],
  ]
  for (const s of [-1, 1]) {
    for (let i = 1; i < stations.length; i++) {
      const [z0, w0] = stations[i - 1],
        [z1, w1] = stations[i]
      const pt = (z, w, j) => [s * w * bands[j][1], bands[j][0], z]
      for (let j = 1; j < bands.length; j++) {
        b.face(
          bands[j - 1][2],
          pt(z0, w0, j - 1),
          pt(z1, w1, j - 1),
          pt(z1, w1, j),
          pt(z0, w0, j),
        )
        if (i === stations.length - 1)
          b.face(
            j === 6 ? white : bands[j - 1][2],
            [0, bands[j - 1][0], z1],
            pt(z1, w1, j - 1),
            pt(z1, w1, j),
            [0, bands[j][0], z1],
          )
      }
      b.face(
        detail ? 0x774827 : teak,
        [0, 1.155, z0],
        [s * w0, 1.155, z0],
        [s * w1, 1.155, z1],
        [0, 1.155, z1],
      )
      m.rod(steel, [s * w0, 1.17, z0], [s * w1, 1.17, z1], 0.035)
    }
    for (const z of [-2.7, -1.7, -0.7, 0.3, 1.3, 2.3, 3.3, 4.3]) {
      const w = beam(z),
        tilt = Math.atan((beam(z + 0.4) - beam(z - 0.4)) / 0.8) * s
      b.box(
        glass,
        s * (w - 0.036),
        0.79,
        z,
        0.036,
        0.16,
        0.71,
        0,
        tilt,
        -0.1 * s,
      )
    }
    let prev
    for (const z of [-5.8, -5, -3.6, -2, -0.25, 1.5, 3.2, 4.6, 5.55]) {
      const x = (beam(z) - 0.055) * s
      m.rod(steel, [x, 1.16, z], [x, 1.84, z], 0.021)
      m.cyl(steel, x, 1.19, z, 0.037, 0.057, 0.065)
      for (const h of [1.5, 1.84])
        if (prev)
          m.rod(
            steel,
            [prev.x, h, prev.z],
            [x, h, z],
            z < -3 || z > 4 ? 0.022 : 0.009,
          )
      prev = { x, z }
    }
    for (const z of [-4, 0, 4]) {
      const x = (beam(z) - 0.19) * s
      m.box(steel, x, 1.208, z, 0.067, 0.08, 0.19)
      m.rod(steel, [x, 1.25, z - 0.19], [x, 1.25, z + 0.19], 0.029)
    }
  }
  if (detail) {
    for (let j = 0; j < 20; j++) {
      const x = j * 0.089
      for (const s of [-1, 1]) {
        const zs = stations.filter(([, w]) => w > x + 0.145)
        if (!zs.length) continue
        const first = stations.indexOf(zs[0]),
          last = stations.indexOf(zs.at(-1))
        function edge(i, k) {
          if (!stations[k]) return stations[i][0] - 0.05
          const [a, u] = stations[i],
            [d, v] = stations[k]
          return a + ((d - a) * (x + 0.145 - u)) / (v - u)
        }
        const z1 = edge(first, first - 1),
          z2 = edge(last, last + 1)
        b.box(
          [0xce9961, 0xd7a369, 0xd6a16b, 0xc58e59][Math.floor(rng() * 4)],
          s * (x + 0.0445),
          1.16,
          (z1 + z2) / 2,
          0.083,
          0.012,
          z2 - z1,
        )
      }
    }
  }
  // Cabin trunk, smoked glazing, companionway, skylights.
  b.round(white, 0, 1.32, -0.37, 2.59, 0.48, 4.42, 0.22)
  b.round(glass, 0, 1.62, -0.3, 2.48, 0.46, 4.05, 0.21)
  b.round(white, 0, 1.86, -0.31, 2.37, 0.22, 4, 0.1)
  b.round(white, 0, 1.54, 1.65, 2.45, 0.78, 0.26, 0.12)
  b.round(0x66442e, 0, 1.54, 1.8, 0.87, 0.79, 0.07, 0.03)
  b.box(glass, 0, 1.565, 1.85, 0.75, 0.73, 0.02)
  for (const z of [-3.35, -1.56, 0.54, 1.27]) {
    const h = z < -3 ? 1.18 : 1.99
    b.round(steel, 0, h, z, 0.79, 0.065, 0.63, 0.03)
    b.round(glass, 0, h + 0.033, z, 0.69, 0.055, 0.54, 0.025)
  }
  for (const s of [-1, 1]) {
    m.rod(steel, [s * 0.93, 2, -1.76], [s * 0.93, 2, 1.49], 0.026)
    for (const z of [-1.76, 0, 1.49])
      m.cyl(steel, s * 0.93, 1.97, z, 0.02, 0.02, 0.096)
    b.round(white, s, 1.38, 2.66, 0.57, 0.45, 1.81, 0.095)
    b.round(0xe4d7bf, s * 0.94, 1.61, 2.63, 0.52, 0.085, 1.67, 0.036)
    b.round(white, s * 1.285, 1.51, 3.07, 0.23, 0.69, 2.77, 0.094)
    b.box(teak, s * 1.287, 1.865, 3.05, 0.17, 0.035, 2.45)
    for (const [x, y, z] of [
      [s * 0.91, 1.99, 1.32],
      [s * 1.26, 1.89, 2.4],
      [s * 1.26, 1.89, 4.08],
    ]) {
      m.cyl(steel, x, y + 0.095, z, 0.092, 0.145, 0.19)
      b.cyl(rubber, x, y + 0.198, z, 0.127, 0.127, 0.063)
      m.cyl(steel, x, y + 0.23, z, 0.07, 0.07, 0.019)
    }
    b.round(white, s * 1.03, 1.34, 5.447, 0.84, 0.38, 0.288, 0.065)
    b.box(teak, s * 1.03, 1.54, 5.447, 0.796, 0.035, 0.267)
    m.rod(steel, [s * 1.5, 1.84, 5.55], [s * 0.64, 1.84, 5.55], 0.024)
    m.rod(steel, [s * 0.64, 1.16, 5.55], [s * 0.64, 1.84, 5.55], 0.023)
  }
  if (detail) {
    coil(b, -0.94, 1.666, 2.38)
    for (const sign of [-1, 1]) {
      // Companionway runners, grab handles and the edges of the side lights.
      const x = sign * 0.436
      m.rod(steel, [x, 1.2, 1.856], [x, 1.936, 1.856], 0.016)
      for (const dz of [-1.23, 0.51, 1.338])
        m.box(rubber, sign * 1.243, 1.632, dz, 0.02, 0.254, 0.038)
      for (let k = 0; k < 3; k++) {
        const cx = sign * (0.552 + k * 0.074)
        b.rod(
          [0x30628a, 0xe0c490, 0xd05336][k],
          [cx, 2.007, -0.48],
          [cx, 2.008, 1.56],
          0.012,
        )
        b.box(rubber, cx, 2.031, 1.45, 0.052, 0.054, 0.21)
      }
    }
    m.rod(steel, [-0.288, 1.83, 1.885], [0.288, 1.83, 1.885], 0.017)
  }
  b.round(white, 0, 0.265, 5.82, 2.96, 0.14, 0.49, 0.068)
  for (let i = 0; i < 5; i++)
    b.box(teak, 0, 0.34, 5.66 + 0.084 * i, 2.81, 0.018, 0.078)
  for (const x of [-0.27, 0.27])
    m.rod(steel, [x, 0.36, 5.91], [x, 0.38, 5.51], 0.026)
  for (let i = 0; i < 3; i++)
    m.rod(
      steel,
      [-0.27, 0.39, 5.7 + i * 0.1],
      [0.27, 0.39, 5.7 + i * 0.1],
      0.021,
    )
  // Spars, spreaders, stays, running rigging and mainsail cover.
  m.cyl(spar, 0, 8.35, -0.65, 0.067, 0.111, 12.85)
  for (const h of [6.8, 10.8]) {
    const w = h === 6.8 ? 1.56 : 1.12
    m.rod(steel, [-w, h, -0.65], [w, h, -0.65], 0.033)
  }
  for (const s of [-1, 1]) {
    const path = [
      [s * 1.67, 1.2, -0.16],
      [s * 1.56, 6.8, -0.65],
      [s * 1.12, 10.8, -0.65],
      [0, 14.7, -0.65],
    ]
    for (let i = 0; i < 3; i++) {
      m.rod(steel, path[i], path[i + 1], 0.012)
      if (detail) m.rod(steel, path[i], [0, path[i + 1][1], -0.65], 0.009)
    }
    m.rod(steel, [s * 1.47, 1.2, 5.47], [0, 14.74, -0.65], 0.012)
    m.rod(white, [s * 1.28, 1.88, 2.39], [0, 3.33, 2.58], 0.018)
    for (const z of [1.25, 2.69])
      m.rod(steel, [s * 0.14, 3.59, z], [0, 10.8, -0.65], 0.009)
  }
  m.rod(0xe5e5e2, [0, 1.15, -5.75], [0, 14.68, -0.65], 0.044)
  m.rod(steel, [0, 3.23, -0.65], [0, 3.23, 3.23], 0.072)
  b.round(stripe, 0, 3.44, 1.34, 0.381, 0.46, 3.89, 0.18)
  for (const z of [0.05, 1.2, 2.35, 3.02])
    b.round(0x0d5255, 0, 3.44, z, 0.39, 0.472, 0.06, 0.025)
  m.rod(steel, [0.89, 1.39, 5.48], [0.89, 2.63, 5.8], 0.026)
  group.add(b.build(), m.build({ specular: 0x999999, shininess: 45 }))
  if (detail) {
    const canvas = document.createElement('canvas')
    canvas.width = 512
    canvas.height = 112
    const ctx = canvas.getContext('2d')
    ctx.textAlign = 'center'
    ctx.fillStyle = '#102842'
    ctx.font = 'bold 70px Georgia'
    ctx.fillText('A U R O R A', 256, 78)
    const plate = new T.Mesh(
      new T.PlaneGeometry(1.81, 0.39),
      new T.MeshBasicMaterial({
        map: new T.CanvasTexture(canvas),
        transparent: true,
      }),
    )
    plate.position.set(0, 0.719, 5.658)
    group.add(plate)
  }
  return group
}
// Neighbouring boats only need their silhouette and a few fittings at berth distances.
export function visitor(stripe) {
  const b = new Batch(),
    p = [
      [-5.65, 0.04],
      [-3, 1.3],
      [0, 1.79],
      [3, 1.78],
      [5.6, 1.49],
    ]
  for (const side of [-1, 1]) {
    const row = p.map(([z, w]) => [w * side, z])
    for (let i = 1; i < row.length; i++) {
      const [x, z] = row[i],
        [u, v] = row[i - 1]
      for (const [a, d, c] of [
        [-0.25, 0.12, stripe],
        [0.12, 0.88, white],
        [0.88, 1, stripe],
        [1, 1.12, white],
      ]) {
        const l = 0.88 + a * 0.1,
          h = 0.88 + d * 0.1
        b.face(c, [x * l, a, z], [x * h, d, z], [u * h, d, v], [u * l, a, v])
      }
      b.face(teak, [x, 1.12, z], [u, 1.12, v], [0, 1.12, v], [0, 1.12, z])
      b.rod(steel, [u, 1.71, v], [x, 1.71, z], 0.017, 3)
      b.rod(steel, [x, 1.71, z], [x, 1.12, z], 0.023, 3)
    }
    for (const z of [-1, 2.4]) {
      b.cyl(white, 1.79 * side, 0.69, z, 0.127, 0.127, 0.81, 5)
      b.rod(steel, [1.79 * side, 1.06, z], [1.68 * side, 1.72, z], 0.017, 3)
    }
    b.rod(steel, [side * 1.72, 1.17, 0], [side * 1.37, 7, 0], 0.017, 3)
    b.rod(steel, [side * 1.37, 7, 0], [0, 14.4, -0.54], 0.017, 3)
    b.rod(steel, [side * 1.43, 1.17, 5.6], [0, 14.4, -0.54], 0.017, 3)
    b.box(white, side * 1.06, 1.35, 3.04, 0.52, 0.45, 3.4)
  }
  b.box(white, 0, 0.49, 5.55, 2.89, 1.19, 0.1)
  b.box(white, 0, 1.29, -0.47, 2.46, 0.42, 4.14)
  b.box(glass, 0, 1.61, -0.41, 2.34, 0.34, 3.86)
  b.box(white, 0, 1.82, -0.41, 2.35, 0.17, 3.92)
  b.box(glass, 0, 1.91, 0.54, 0.75, 0.05, 0.5)
  b.cyl(spar, 0, 8.17, -0.54, 0.069, 0.112, 12.63, 6)
  b.rod(steel, [-1.42, 7, 0], [1.42, 7, 0], 0.034, 4)
  b.rod(white, [0, 1.15, -5.64], [0, 14.37, -0.54], 0.047, 4)
  b.rod(stripe, [0, 3.14, -0.54], [0, 3.14, 3.23], 0.223, 8)
  return b.build()
}

// Motor launch and sailing catamaran. Local bow points along -Z.
// Hull beam and length come directly from the simulation.
function launch(hull, colour) {
  const b = new Batch(true),
    twin = hull.twin,
    L = hull.L,
    B = hull.B
  const z = (f) => L * f
  const half = twin ? 0.675 : B / 2
  // Stations are fractions of length and local half-beam. A raked stem
  // and a rising sheer distinguish the planing hull from the cat's fine bows.
  const frames = [
    [-0.5, 0.006],
    [-0.475, twin ? 0.245 : 0.34],
    [-0.44, twin ? 0.401 : 0.541],
    [-0.386, twin ? 0.594 : 0.737],
    [-0.32, twin ? 0.76 : 0.862],
    [-0.23, twin ? 0.904 : 0.951],
    [-0.13, 0.986],
    [0.12, 1],
    [0.32, 0.979],
    [twin ? 0.43 : 0.48, 0.93],
  ]
  const deck = twin ? 1.31 : 0.98
  const lift = (f) =>
    (twin ? 0.085 : 0.237) * Math.max(0, (-0.13 - f) / 0.37) ** 2
  const layers = [
    [-0.32, twin ? 0.56 : 0.27, colour],
    [0.035, 0.775, colour],
    [0.092, 0.816, white],
    [deck * 0.48, 0.924, white],
    [deck - 0.18, 0.989, colour],
    [deck - 0.119, 1, white],
    [deck - 0.048, 1, rubber],
    [deck - 0.024, 1.004, white],
    [deck, 1, teak],
  ]
  const end = frames.at(-1)[0]
  for (const x of twin ? [-B / 2 + half, B / 2 - half] : [0]) {
    for (let i = 1; i < frames.length; i++) {
      const [a, u] = frames[i - 1],
        [d, v] = frames[i]
      for (const s of [-1, 1]) {
        const pt = (f, w, k) => {
          const [y, beam] = layers[k]
          const height = Math.max(0, y / deck)
          return [
            x + s * half * w * beam,
            y + lift(f) * height,
            z(f) + lift(f) * (1 - height) * 2.65,
          ]
        }
        for (let j = 1; j < layers.length; j++) {
          const p = pt(a, u, j - 1),
            q = pt(d, v, j - 1),
            r = pt(d, v, j),
            t = pt(a, u, j)
          b.face(layers[j - 1][2], p, q, r, t)
          if (d === end) b.face(white, q, r, [x, r[1], r[2]], [x, q[1], q[2]])
          if (i === 1) b.face(white, p, t, [x, t[1], t[2]], [x, p[1], p[2]])
          if (j === 4 && a >= -0.23 && d <= 0.32) {
            // Tint follows the hull panel, including its flare and taper.
            const windowAt = (k, l) => {
              const out = []
              for (let axis = 0; axis < 3; axis++)
                out.push(
                  (1 - l) * (p[axis] * (1 - k) + q[axis] * k) +
                    l * (t[axis] * (1 - k) + r[axis] * k),
                )
              out[0] += s * 0.009
              return out
            }
            const n = d - a > 0.21 ? 2 : 1
            for (let w = 0; w < n; w++)
              b.face(
                glass,
                windowAt((w + 0.12) / n, 0.24),
                windowAt((w + 0.89) / n, 0.24),
                windowAt((w + 0.89) / n, 0.73),
                windowAt((w + 0.18) / n, 0.73),
              )
          }
        }
        const top = layers.length - 1
        b.face(teak, pt(a, 0, top), pt(a, u, top), pt(d, v, top), pt(d, 0, top))
        b.rod(steel, pt(a, u, top), pt(d, v, top), 0.019)
      }
    }
    if (!twin) b.box(teak, x, 0.32, z(0.489), half * 1.8, 0.09, 0.16)
    const windlass = twin ? -0.385 : -0.402
    b.cyl(
      steel,
      x,
      deck + lift(windlass) + 0.066,
      z(windlass),
      0.086,
      0.126,
      0.132,
      12,
    )
    b.cyl(
      rubber,
      x,
      deck + lift(windlass) + 0.116,
      z(windlass),
      0.091,
      0.091,
      0.032,
      12,
    )
    b.rod(
      steel,
      [x, deck + lift(windlass) + 0.076, z(windlass)],
      [x, deck + lift(-0.5) + 0.047, z(-0.5)],
      0.024,
    )
  }
  for (const s of [-1, 1]) {
    let prev
    for (const [f, w] of frames) {
      if (f === -0.5) continue
      const x = s * ((twin ? B / 2 - half : 0) + half * w - 0.081)
      const y = deck + lift(f)
      const post = [x, y + 0.58, z(f)]
      if (prev) {
        b.rod(steel, prev, post, 0.021)
        if (twin)
          b.rod(
            steel,
            [prev[0], prev[1] - 0.285, prev[2]],
            [x, y + 0.295, z(f)],
            0.009,
          )
      }
      if (f !== -0.44 && f !== -0.32) {
        b.rod(steel, [x, y, z(f)], post, 0.017, 7)
        b.cyl(steel, x, y + 0.027, z(f), 0.036, 0.054, 0.054, 8)
      }
      prev = post
    }
  }
  if (twin) {
    b.round(white, 0, 1.08, 0.72, B - 1, 0.46, L * 0.71, 0.11)
    b.box(teak, 0, 1.314, 1.12, B - 1.1, 0.015, L * 0.63)
    for (let i = -22; i <= 22; i++)
      b.box(steel, i * 0.101, 1.23, z(-0.35), 0.014, 0.016, 2.54)
    for (let i = 0; i < 20; i++)
      b.box(steel, 0, 1.228, -3.3 - i * 0.102, 4.49, 0.012, 0.014)
    b.rod(steel, [-2.53, 1.29, z(-0.46)], [2.53, 1.29, z(-0.46)], 0.091)
    // Raised starboard helm and steps to the bridge deck.
    b.round(white, 1.77, 1.61, 3.245, 1.24, 0.59, 1.27, 0.046)
    b.box(teak, 1.77, 1.917, 3.245, 1.2, 0.026, 1.23)
    for (let i = 0; i < 2; i++) {
      b.box(
        white,
        1.023 - i * 0.245,
        1.425 - i * 0.05,
        3.442,
        0.257,
        0.548 - i * 0.28,
        0.756,
      )
      b.box(
        teak,
        1.023 - i * 0.245,
        1.708 - i * 0.19,
        3.442,
        0.251,
        0.027,
        0.75,
      )
    }
    b.round(white, 0, 1.73, -0.081, 4.76, 0.86, 4.79, 0.32)
    b.round(glass, 0, 2.347, -0.12, 4.58, 0.81, 4.56, 0.29)
    b.round(white, 0, 2.794, -0.11, 4.78, 0.208, 4.7, 0.1)
    b.box(steel, -0.22, 2.025, 2.31, 1.76, 1.405, 0.047)
    b.box(glass, -0.22, 2.025, 2.347, 1.67, 1.349, 0.031)
    b.box(steel, -0.22, 2.025, 2.371, 0.034, 1.35, 0.032)
    b.rod(steel, [-0.315, 1.92, 2.394], [-0.315, 2.18, 2.394], 0.021)
    for (const x of [-1.97, -1.47, 0.96, 1.48, 1.97])
      b.box(white, x, 2.383, 2.155, 0.054, 0.673, 0.05)
    for (const s of [-1, 1]) {
      for (const pos of [-1.59, -0.18, 1.26])
        b.box(white, s * 2.293, 2.36, pos, 0.047, 0.68, 0.054)
      b.rod(steel, [s * 2.536, 1.32, 3.7], [s * 2.536, 2.115, 3.7], 0.025)
      b.rod(steel, [s * 2.536, 2.115, 3.7], [s * 2.536, 2.115, 2.34], 0.025)
      b.round(glass, s * 1.13, 2.915, -0.77, 1.2, 0.06, 0.82, 0.028)
      b.round(white, s * 1.55, 1.58, 4.22, 1.58, 0.56, 0.63, 0.1)
      b.round(colour, s * 1.55, 1.884, 4.22, 1.56, 0.1, 0.61, 0.05)
      b.rod(steel, [s * 2.99, 1.41, 1], [0, 15, -0.88], 0.017)
      b.rod(steel, [s * 2.32, 1.32, 4.88], [0, 15, -0.88], 0.013)
    }
    coil(b, -1.62, 1.951, 4.22)
    for (const s of [-1, 1]) {
      const x = s * 2.56
      b.rod(steel, [x, 1.32, 4.87], [x, 1.94, 4.87], 0.021)
      b.rod(steel, [x, 1.94, 4.87], [s * 3.052, 1.89, 4.945], 0.022)
      b.rod(steel, [s * 1.02, 1.33, 4.69], [s * 1.02, 1.95, 4.69], 0.023)
      b.rod(steel, [s * 1.02, 1.95, 4.69], [x, 1.94, 4.87], 0.02)
    }
    b.cyl(spar, 0, 8.94, -0.88, 0.071, 0.11, 12.16)
    b.rod(white, [0, 1.3, -5.22], [0, 15, -0.88], 0.043)
    b.rod(steel, [0, 3.535, -0.88], [0, 3.535, 3.72], 0.068, 10)
    b.round(colour, 0, 3.79, 1.42, 0.396, 0.421, 4.6, 0.184)
    for (const z of [-0.61, 0.71, 2.1, 3.48])
      b.round(0x204363, 0, 3.79, z, 0.4, 0.425, 0.069, 0.03)
    b.rod(steel, [0, 3.59, 3.69], [0, 14.95, -0.88], 0.011)
    for (const side of [-1, 1]) {
      b.rod(
        steel,
        [side * 1.971, 2.994, -2.047],
        [side * 1.971, 2.994, 1.938],
        0.019,
      )
      for (const z of [-2.047, 0, 1.938])
        b.cyl(steel, side * 1.971, 2.945, z, 0.019, 0.027, 0.099, 7)
    }
    b.rod(steel, [-1.81, 8, -0.88], [1.81, 8, -0.88], 0.031)
  } else {
    b.round(white, 0, 1.067, -1.23, 1.873, 0.292, 2.16, 0.128)
    for (const s of [-1, 1]) {
      b.rod(
        steel,
        [s * 0.767, 1.277, -1.992],
        [s * 0.767, 1.277, -0.389],
        0.021,
      )
      for (const z of [-1.992, -0.389])
        b.cyl(steel, s * 0.767, 1.24, z, 0.021, 0.029, 0.08, 7)
      for (let i = 0; i < 4; i++)
        b.box(
          0xdbc69e,
          s * (0.109 + i * 0.186),
          1.517,
          3.12,
          0.011,
          0.014,
          0.565,
        )
    }
    b.round(glass, 0, 1.225, -1.48, 0.64, 0.041, 0.56, 0.021)
    b.round(white, 0, 1.308, -0.06, 2.26, 0.68, 0.58, 0.13)
    // Open centre passage and framed wrap-around windshields.
    for (const sign of [-1, 1]) {
      b.rod(
        steel,
        [sign * 0.211, 1.605, -0.322],
        [sign * 1.056, 1.605, -0.322],
        0.019,
      )
      for (const edge of [0.211, 1.056])
        b.rod(
          steel,
          [sign * edge, 1.605, -0.322],
          [sign * edge, 2.182, -0.087],
          0.019,
        )
      b.rod(
        steel,
        [sign * 1.056, 2.182, -0.087],
        [sign * 1.153, 1.43, 0.95],
        0.024,
      )
      b.round(white, sign * 0.859, 0.632, 3.813, 0.679, 0.099, 0.46, 0.042)
      for (let i = 0; i < 5; i++)
        b.box(teak, sign * 0.859, 0.687, 3.643 + i * 0.08, 0.59, 0.015, 0.069)
    }
    b.rod(steel, [-1.06, 2.18, -0.087], [1.06, 2.18, -0.087], 0.032)
    for (const s of [-1, 1]) {
      b.cyl(steel, s * 0.61, 1.24, 1.67, 0.065, 0.09, 0.55)
      b.round(0xfaf3e3, s * 0.61, 1.55, 1.67, 0.68, 0.18, 0.66, 0.085)
      b.round(white, s * 0.61, 1.77, 1.94, 0.68, 0.58, 0.19, 0.085)
      b.round(white, s * 1.127, 1.207, 1.72, 0.24, 0.46, 3.3, 0.085)
    }
    b.round(white, 0, 1.221, 3.12, 2.23, 0.48, 0.69, 0.1)
    b.round(colour, 0, 1.45, 3.12, 2.1, 0.12, 0.59, 0.06)
    b.box(steel, 0, 0.61, 3.79, 0.402, 0.43, 0.194)
  }
  // Caulk seams, aft mooring cleats and folding swim ladder.
  for (let i = -10; i <= 10; i++) {
    const x = i * (twin ? 0.247 : 0.113)
    b.box(
      0x815635,
      x,
      twin ? 1.324 : 0.983,
      twin ? 3.39 : 1.961,
      0.009,
      0.005,
      twin ? 2.54 : 3.34,
    )
  }
  for (const side of [-1, 1]) {
    const x = side * (B / 2 - 0.233),
      dz = z(0.412)
    for (const offset of [-0.058, 0.058])
      b.cyl(steel, x, deck + 0.039, dz + offset, 0.024, 0.031, 0.072, 8)
    b.rod(
      steel,
      [x, deck + 0.079, dz - 0.137],
      [x, deck + 0.079, dz + 0.137],
      0.021,
    )
    if (twin)
      for (let j = 0; j < 3; j++) {
        const x = side * 2.52,
          dz = 5.1 + j * 0.235,
          y = 1.065 - j * 0.289
        b.box(white, x, y / 2, dz, 1.16, y, 0.269)
        b.box(teak, x, y + 0.015, dz, 1.109, 0.032, 0.224)
      }
  }
  const lx = twin ? -2.52 : -0.855,
    lz = twin ? 5.754 : 4.05,
    ly = twin ? 0.48 : 0.674
  for (const dx of [-0.168, 0.168]) {
    b.rod(
      steel,
      [lx + dx, ly + 0.06, lz - 0.326],
      [lx + dx, ly + 0.06, lz],
      0.023,
    )
    b.rod(steel, [lx + dx, ly + 0.06, lz], [lx + dx, ly - 0.39, lz], 0.023)
  }
  for (let i = 0; i < 3; i++)
    b.box(steel, lx, ly - 0.172 * i, lz, 0.34, 0.032, 0.05)
  const result = b.build()
  if (hull.vector) {
    const glass = new Batch(true)
    for (const s of [-1, 1]) {
      glass.face(
        0x467c94,
        [s * 0.211, 1.605, -0.322],
        [s * 1.056, 1.605, -0.322],
        [s * 1.056, 2.182, -0.087],
        [s * 0.211, 2.182, -0.087],
      )
    }
    const screen = glass.build({
      transparent: true,
      opacity: 0.43,
      depthWrite: false,
      forceSinglePass: true,
    })
    screen.castShadow = false
    result.add(screen)
  }
  return result
}

// Positive rudder moves the trailing edge to starboard. The motor launch
// steers the entire leg, while the cat has a blade under each hull.
function steeringGear(boat, hull, colour) {
  const gear = []
  for (const x of hull.twin ? [-2.525, 2.525] : [0]) {
    const b = new Batch(true)
    if (hull.vector) {
      b.round(0x162938, 0, 0.984, 0.201, 0.616, 0.795, 0.67, 0.136)
      b.round(colour, 0, 1.106, 0.201, 0.622, 0.073, 0.676, 0.03)
      b.round(0x2a3c4a, 0, 1.349, 0.192, 0.503, 0.084, 0.545, 0.04)
      for (let i = 0; i < 3; i++)
        b.box(rubber, 0, 1.199 + i * 0.031, 0.534, 0.303, 0.019, 0.022)
      b.rod(steel, [0, 0.78, 0.208], [0, -0.254, 0.255], 0.158, 10, 0.087)
      b.box(rubber, 0, -0.147, 0.233, 0.33, 0.043, 0.464)
      b.rod(steel, [0, -0.28, 0.05], [0, -0.28, 0.454], 0.078, 12)
      for (let i = 0; i < 3; i++) {
        const a = (i * 2 * Math.PI) / 3
        b.rod(
          steel,
          [0, -0.28, 0.418],
          [0.16 * Math.sin(a), -0.28 + 0.16 * Math.cos(a), 0.404],
          0.046,
          6,
          0.026,
        )
      }
    } else {
      b.cyl(steel, 0, 0.015, 0, 0.045, 0.045, 0.53)
      b.box(0x142e41, 0, -0.602, 0.132, 0.075, 1.08, 0.495, -0.16)
    }
    const mesh = b.build()
    mesh.position.set(x, 0, hull.vector ? 3.79 : hull.L * 0.409)
    mesh.name = hull.vector ? 'outboard' : 'rudder'
    gear.push(mesh)
    boat.add(mesh)
  }
  return gear
}

// The stern pennant streams with apparent wind, including the motion
// of the stern when the yacht pivots. A slack pennant hangs by its hoist.
function pennant(boat, hull) {
  const mesh = new T.Mesh(
    new T.PlaneGeometry(1, 1, 12, 1),
    new T.MeshBasicMaterial({ color: 0xe53726, side: T.DoubleSide }),
  )
  const positions = mesh.geometry.attributes.position
  positions.setUsage(T.DynamicDrawUsage)
  mesh.frustumCulled = false
  mesh.position.set((0.89 * hull.B) / 3.74, 2.61, (5.8 * hull.L) / 11.9)
  boat.add(mesh)
  return (s) => {
    const wind = s.wSpdNow * 0.5144
    const a = ((s.wDirNow + 90) * Math.PI) / 180 - s.psi
    const x = wind * Math.sin(a) - s.v + s.r * mesh.position.z
    const z = -wind * Math.cos(a) + s.u - s.r * mesh.position.x
    const speed = Math.hypot(x, z)
    const stretch = speed / Math.hypot(speed, 1.3)
    const drop = Math.sqrt(1 - stretch * stretch)
    const dx = x / (speed || 1),
      dz = z / (speed || 1)
    for (let i = 0; i < 13; i++) {
      const t = i / 12
      const billow =
        stretch *
        0.065 *
        t *
        Math.sin(10 * t - s.motion.clock * (3 + Math.min(12, speed)))
      for (let j = 0; j < 2; j++) {
        positions.setXYZ(
          i + j * 13,
          t * 0.76 * stretch * dx + dz * billow,
          -j * 0.44 - t * 0.76 * drop,
          t * 0.76 * stretch * dz - dx * billow - j * 0.11,
        )
      }
    }
    positions.needsUpdate = true
  }
}

// One instanced draw even with all eight fenders deployed. Local x is
// starboard, local -z is forward. As the casing flattens it bulges along z.
function rigFenders(boat, hull) {
  const b = new Batch()
  const top = hull.twin ? 1.89 : hull.vector ? 1.56 : 1.84
  const dark = 0x153753
  b.cyl(0xfaf5e9, 0, 0, 0, 1, 1, 0.5)
  for (const s of [-1, 1]) {
    b.cyl(0x315271, 0, s * 0.233, 0, 1.006, 1.006, 0.018)
    b.cyl(0xc3cecf, 0, s * 0.198, 0, 1.004, 1.004, 0.012)
  }
  for (const sign of [-1, 1]) {
    b.ball(white, 0, sign * 0.25, 0, 1, 0.12, 1)
    b.cyl(dark, 0, sign * 0.337, 0, 0.68, 0.68, 0.052)
    b.ball(dark, 0, sign * 0.37, 0, 0.41, 0.06, 0.41)
  }
  // The instance compresses sideways. Compensate for its narrow X/Z
  // scale to keep the tether thick enough to be visible from the helm.
  b.rod(0xe9dec6, [0, 0.39, 0], [-1.6, top - 0.65, 0], 0.054)
  const part = b.build()
  const rack = new T.InstancedMesh(part.geometry, part.material, 8)
  rack.frustumCulled = false
  rack.receiveShadow = rack.castShadow = true
  rack.instanceMatrix.setUsage(T.DynamicDrawUsage)
  boat.add(rack)
  const item = new T.Object3D()
  return (list) => {
    rack.count = list.length
    for (let i = 0; i < list.length; i++) {
      const f = list[i],
        side = Math.sign(f.v)
      const squeeze = Math.min(0.76, f.compression)
      item.position.set(f.v - side * f.radius * squeeze, 0.65, -f.u)
      item.scale.set(
        f.radius * (1 - squeeze),
        1,
        f.radius * (1 + 0.38 * squeeze),
      )
      item.rotation.y = side < 0 ? Math.PI : 0
      item.updateMatrix()
      rack.setMatrixAt(i, item.matrix)
    }
    rack.instanceMatrix.needsUpdate = true
  }
}

export function vessel(hull, colour) {
  const boat = new T.Group()
  if (hull.vector || hull.twin) boat.add(launch(hull, colour))
  else {
    const sail = yacht(true, colour)
    sail.scale.set(hull.B / 3.74, 1, hull.L / 11.9)
    boat.add(sail)
  }
  const controls = helm(boat, hull, Batch, colour)
  const gear = steeringGear(boat, hull, colour)
  return {
    boat,
    ...controls,
    gear,
    updateHelm(s, onboard) {
      controls.steer(s, onboard)
      for (const item of gear) item.rotation.y = s.rud
    },
    updateFenders: rigFenders(boat, hull),
    updateFlag: hull.twin || hull.vector ? null : pennant(boat, hull),
  }
}
