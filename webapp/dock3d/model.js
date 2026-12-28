import * as T from '../vendor/three/three.module.min.js'
import { RoundedBoxGeometry } from '../vendor/three/RoundedBoxGeometry.js'
const V = T.Vector3
export function random(seed = 200) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}
const unit = new T.BoxGeometry(),
  up = new V(0, 1, 0)
const colors = new Map()
const spheres = new Map()
function rgb(color) {
  if (!colors.has(color)) colors.set(color, new T.Color(color))
  return colors.get(color)
}
// Bake static parts together so each material needs just one draw.
export class Batch {
  constructor() {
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
    for (let j = 0; j < position.count; j++) {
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
    this.add(
      new RoundedBoxGeometry(w, h, l, 2, r),
      c,
      x,
      y,
      z,
      [1, 1, 1],
      ...rot,
    )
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
    }
  }
  build(opts = {}) {
    const geo = new T.BufferGeometry()
    geo.setIndex(this.indices)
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
const white = 0xfaf9ef,
  trim = 0x006f71,
  steel = 0xa7b4bd,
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
export function yacht(detail = true, stripe = trim) {
  const group = new T.Group(),
    b = new Batch(),
    m = new Batch(),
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
    b.round(white, s, 1.38, 3.08, 0.57, 0.45, 2.65, 0.095)
    b.round(0xe4d7bf, s * 0.94, 1.61, 3.05, 0.52, 0.085, 2.51, 0.036)
    b.round(white, s * 1.285, 1.51, 3.07, 0.23, 0.69, 2.77, 0.094)
    b.box(teak, s * 1.287, 1.865, 3.05, 0.17, 0.035, 2.45)
    for (const [x, y, z] of [
      [s * 0.91, 1.99, 1.32],
      [s * 1.26, 1.89, 2.4],
      [s * 1.26, 1.89, 4.08],
    ]) {
      m.cyl(steel, x, y + 0.095, z, 0.092, 0.145, 0.19)
      b.cyl(glass, x, y + 0.198, z, 0.127, 0.127, 0.063)
      m.cyl(steel, x, y + 0.23, z, 0.07, 0.07, 0.019)
    }
    b.round(white, s * 1.03, 1.34, 5.33, 0.84, 0.38, 0.53, 0.065)
    b.box(teak, s * 1.03, 1.54, 5.33, 0.796, 0.035, 0.47)
    m.rod(steel, [s * 1.5, 1.84, 5.55], [s * 0.64, 1.84, 5.55], 0.024)
    m.rod(steel, [s * 0.64, 1.16, 5.55], [s * 0.64, 1.84, 5.55], 0.023)
    if (detail) {
      b.round(white, s * 0.794, 1.51, 4.36, 0.31, 0.71, 0.36, 0.076)
      b.round(stripe, s * 0.794, 1.89, 4.36, 0.34, 0.18, 0.28, 0.05)
      b.box(0x6ab6cb, s * 0.794, 1.91, 4.504, 0.235, 0.097, 0.022)
      const wheel = new Batch()
      wheel.add(new T.TorusGeometry(0.466, 0.031, 7, 48), glass, 0, 0, 0)
      for (let i = 0; i < 6; i++)
        wheel.rod(
          steel,
          [0, 0, 0],
          [
            0.46 * Math.cos((i * Math.PI) / 3),
            0.46 * Math.sin((i * Math.PI) / 3),
            0,
          ],
          0.014,
        )
      wheel.ball(steel, 0, 0, 0, 0.082, 0.082, 0.072)
      const obj = wheel.build()
      obj.position.set(s * 0.794, 1.67, 4.61)
      obj.name = 'wheel'
      group.add(obj)
    }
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
  m.cyl(0xd6d9db, 0, 8.35, -0.65, 0.067, 0.111, 12.85)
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
  b.cyl(steel, 0, 8.17, -0.54, 0.069, 0.112, 12.63, 6)
  b.rod(steel, [-1.42, 7, 0], [1.42, 7, 0], 0.034, 4)
  b.rod(white, [0, 1.15, -5.64], [0, 14.37, -0.54], 0.047, 4)
  b.rod(stripe, [0, 3.14, -0.54], [0, 3.14, 3.23], 0.223, 8)
  return b.build()
}

// A standing helmsman. Coordinates are relative to the starboard wheel.
export function skipper() {
  const b = new Batch(),
    navy = 0x1b2b42,
    skin = 0xc38660,
    red = 0xff6419,
    shirt = 0xf5f2e7
  for (const s of [-1, 1]) {
    const hip = [s * 0.105, 2.01, 0],
      knee = [s * 0.128, 1.63, -0.06],
      heel = [s * 0.16, 1.266, 0.034 * s]
    b.rod(navy, hip, knee, 0.112, 10, 0.083)
    b.ball(navy, ...knee, 0.085, 0.092, 0.084)
    b.rod(navy, knee, heel, 0.081, 10, 0.057)
    b.ball(white, heel[0], 1.22, heel[2] - 0.067, 0.077, 0.061, 0.137)
    b.ball(0x9b7856, heel[0], 1.19, heel[2] - 0.067, 0.078, 0.024, 0.139)
    const shoulder = [s * 0.196, 2.512, -0.062],
      elbow = [s * 0.291, 2.22, -0.16],
      wrist = [s * 0.293, 2.048, -0.42]
    b.ball(shirt, ...shoulder, 0.097, 0.097, 0.102)
    b.rod(shirt, shoulder, [s * 0.252, 2.338, -0.113], 0.099, 10, 0.084)
    b.rod(skin, [s * 0.252, 2.338, -0.113], elbow, 0.065, 10, 0.052)
    b.ball(skin, ...elbow, 0.055, 0.055, 0.055)
    b.rod(skin, elbow, wrist, 0.058, 10, 0.038)
    b.ball(skin, ...wrist, 0.051, 0.056, 0.076)
    b.rod(
      red,
      [s * 0.116, 2.32, -0.043],
      [s * 0.14, 2.59, -0.068],
      0.092,
      10,
      0.069,
    )
  }
  b.ball(navy, 0, 2.017, 0, 0.209, 0.152, 0.151)
  b.ball(shirt, 0, 2.29, -0.042, 0.216, 0.338, 0.156)
  b.ball(red, 0, 2.387, -0.044, 0.24, 0.286, 0.173)
  b.round(red, 0, 2.375, 0.044, 0.39, 0.395, 0.185, 0.07, 0.095)
  b.box(navy, 0, 2.261, 0.135, 0.38, 0.041, 0.018, 0.095)
  b.box(0xefe9d8, 0, 2.475, 0.128, 0.194, 0.029, 0.022, 0.095)
  b.cyl(skin, 0, 2.652, -0.08, 0.079, 0.086, 0.165)
  b.ball(skin, 0, 2.769, -0.106, 0.108, 0.145, 0.122)
  b.ball(0x4c3227, 0, 2.794, -0.058, 0.113, 0.11, 0.099)
  b.ball(navy, 0, 2.864, -0.103, 0.123, 0.082, 0.14)
  b.ball(navy, 0, 2.843, -0.212, 0.124, 0.016, 0.099)
  const obj = b.build()
  obj.position.set(0.794, 0, 5.048)
  return obj
}

// Motor launch and sailing catamaran. Local bow points along -Z.
// Hull beam and length come directly from the simulation.
function launch(hull, colour) {
  const b = new Batch(),
    twin = hull.twin,
    L = hull.L,
    B = hull.B
  const z = (f) => L * f
  const half = twin ? 0.675 : B / 2
  const frames = [
    [-0.5, 0.032],
    [-0.44, 0.52],
    [-0.32, 0.81],
    [-0.13, 0.97],
    [0.12, 1],
    [0.48, 0.93],
  ]
  const deck = twin ? 1.31 : 0.98
  for (const x of twin ? [-B / 2 + half, B / 2 - half] : [0]) {
    for (let i = 1; i < frames.length; i++) {
      const [a, u] = frames[i - 1],
        [d, v] = frames[i]
      const layers = [
        [-0.28, 0.6, colour],
        [0.12, 0.8, white],
        [deck - 0.22, 0.97, colour],
        [deck - 0.15, 1, white],
        [deck, 1, teak],
      ]
      for (const s of [-1, 1]) {
        for (let j = 1; j < layers.length; j++) {
          const pt = (f, w, k) => [
            x + s * half * w * layers[k][1],
            layers[k][0],
            z(f),
          ]
          b.face(
            layers[j - 1][2],
            pt(a, u, j - 1),
            pt(d, v, j - 1),
            pt(d, v, j),
            pt(a, u, j),
          )
        }
        b.face(
          teak,
          [x, deck, z(a)],
          [x + s * half * u, deck, z(a)],
          [x + s * half * v, deck, z(d)],
          [x, deck, z(d)],
        )
      }
    }
    b.box(white, x, deck / 2, z(0.48), half * 1.83, deck, 0.025)
    b.box(teak, x, 0.32, z(0.489), half * 1.8, 0.09, 0.16)
    for (const s of [-1, 1])
      for (const f of [-0.12, 0.08, 0.28]) {
        b.box(
          glass,
          x + s * half * 0.962,
          deck - 0.38,
          z(f),
          0.044,
          0.18,
          L * 0.129,
        )
      }
  }
  for (const s of [-1, 1]) {
    const rail = twin ? B / 2 - 0.16 : B / 2 - 0.13
    for (const f of [-0.23, 0, 0.225, 0.45]) {
      b.cyl(steel, s * rail, deck + 0.292, z(f), 0.019, 0.024, 0.585)
      b.cyl(steel, s * (rail - 0.11), deck + 0.051, z(f), 0.065, 0.086, 0.102)
    }
    b.rod(
      steel,
      [s * rail, deck + 0.58, z(-0.23)],
      [s * rail, deck + 0.58, z(0.45)],
      0.022,
    )
    b.rod(
      steel,
      [s * rail, deck + 0.58, z(-0.23)],
      [s * (twin ? rail - 0.56 : 0.12), deck + 0.58, z(-0.482)],
      0.021,
    )
  }
  if (twin) {
    b.round(white, 0, 1.08, 0.72, B - 1, 0.46, L * 0.71, 0.11)
    b.box(teak, 0, 1.314, 1.12, B - 1.1, 0.015, L * 0.63)
    for (let i = -22; i <= 22; i++)
      b.box(steel, i * 0.101, 1.23, z(-0.35), 0.014, 0.016, 2.54)
    b.rod(steel, [-2.53, 1.29, z(-0.46)], [2.53, 1.29, z(-0.46)], 0.091)
    b.round(white, 0, 1.73, -0.081, 4.76, 0.86, 4.79, 0.32)
    b.round(glass, 0, 2.347, -0.12, 4.58, 0.81, 4.56, 0.29)
    b.round(white, 0, 2.794, -0.11, 4.78, 0.208, 4.7, 0.1)
    for (const s of [-1, 1]) {
      b.round(glass, s * 1.13, 2.915, -0.77, 1.2, 0.06, 0.82, 0.028)
      b.round(white, s * 1.55, 1.58, 4.22, 1.58, 0.56, 0.63, 0.1)
      b.round(colour, s * 1.55, 1.884, 4.22, 1.56, 0.1, 0.61, 0.05)
      b.rod(steel, [s * 2.99, 1.41, 1], [0, 15, -0.88], 0.017)
      b.rod(steel, [s * 2.32, 1.32, 4.88], [0, 15, -0.88], 0.013)
    }
    b.cyl(steel, 0, 8.94, -0.88, 0.071, 0.11, 12.16)
    b.rod(white, [0, 1.3, -5.22], [0, 15, -0.88], 0.043)
    b.rod(colour, [0, 3.8, -0.88], [0, 3.8, 3.72], 0.207, 12)
    b.rod(steel, [-1.81, 8, -0.88], [1.81, 8, -0.88], 0.031)
  } else {
    b.round(white, 0, 1.08, -1.23, 1.95, 0.28, 2.16, 0.128)
    b.round(glass, 0, 1.225, -1.48, 0.64, 0.041, 0.56, 0.021)
    b.round(white, 0, 1.308, -0.06, 2.26, 0.68, 0.58, 0.13)
    b.box(0x6097ab, 0, 1.89, -0.21, 2.12, 0.62, 0.05, 0.38)
    b.rod(steel, [-1.06, 2.18, -0.087], [1.06, 2.18, -0.087], 0.032)
    for (const s of [-1, 1]) {
      b.cyl(steel, s * 0.61, 1.24, 1.48, 0.065, 0.09, 0.55)
      b.round(0xfaf3e3, s * 0.61, 1.55, 1.48, 0.68, 0.18, 0.66, 0.085)
      b.round(white, s * 0.61, 1.77, 1.75, 0.68, 0.58, 0.19, 0.085)
      b.round(white, s * 1.127, 1.207, 1.72, 0.24, 0.46, 3.3, 0.085)
    }
    b.round(white, 0, 1.221, 3.12, 2.23, 0.48, 0.69, 0.1)
    b.round(colour, 0, 1.45, 3.12, 2.1, 0.12, 0.59, 0.06)
    b.round(glass, 0, 0.77, 3.86, 0.61, 1.12, 0.49, 0.136)
    b.box(steel, 0, 1.148, 4.1, 0.32, 0.052, 0.021)
  }
  return b.build()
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
  b.cyl(white, 0, 0, 0, 1, 1, 0.5)
  for (const sign of [-1, 1]) {
    b.ball(white, 0, sign * 0.25, 0, 1, 0.12, 1)
    b.cyl(dark, 0, sign * 0.337, 0, 0.68, 0.68, 0.052)
    b.ball(dark, 0, sign * 0.37, 0, 0.41, 0.06, 0.41)
  }
  b.rod(0xe9dec6, [0, 0.39, 0], [-1.6, top - 0.65, 0], 0.026)
  const part = b.build()
  const rack = new T.InstancedMesh(part.geometry, part.material, 8)
  rack.frustumCulled = false
  rack.receiveShadow = true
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
  const crew = skipper()
  if (hull.twin) crew.position.set(1.47, 0.16, 3.45)
  else if (hull.vector) crew.position.set(0.61, -0.18, 0.81)
  else crew.position.set(0.72, 0, 4.455)
  boat.add(crew)
  const wheels = []
  boat.traverse((part) => {
    if (part.name === 'wheel') wheels.push(part)
  })
  return {
    boat,
    crew,
    wheels,
    updateFenders: rigFenders(boat, hull),
    updateFlag: hull.twin || hull.vector ? null : pennant(boat, hull),
  }
}
