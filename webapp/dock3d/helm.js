// Coordinates in metres. Starboard = +X, aft = +Z. One shared station
// definition keeps the eyes, feet, hands and steering gear aligned.
import * as T from '../vendor/three/three.module.min.js'
const V = T.Vector3
const navy = 0x11283e,
  rubber = 0x17202b,
  silver = 0xd8e3ea,
  steel = 0x8195a3
const white = 0xfbf9ee,
  orange = 0xff5921,
  amber = 0xffbb39
const skin = 0xcd8a60,
  shadow = 0x994e35,
  hair = 0x38271e

function station(h) {
  if (h.vector)
    return { x: 0.59, z: 0.51, deck: 0.986, height: 1, r: 0.21, tilt: -0.39 }
  if (h.twin)
    return { x: 1.77, z: 2.98, deck: 1.93, height: 1.01, r: 0.35, tilt: -0.22 }
  return {
    x: h.B * 0.212,
    z: h.L * 0.365,
    deck: 1.17,
    height: 1,
    r: 0.424,
    tilt: -0.13,
  }
}

// Elliptical sections give clothing, head and shoes distinct silhouettes.
function loft(b, color, rows, n = 14) {
  const pos = [],
    index = []
  for (const [j, [y, w, d, z = 0, x = 0]] of rows.entries()) {
    for (let i = 0; i < n; i++) {
      const a = (i * Math.PI * 2) / n
      pos.push(x + Math.sin(a) * w, y, z + Math.cos(a) * d)
      if (!j) continue
      const u = j * n + i,
        v = j * n + ((i + 1) % n)
      index.push(u - n, v - n, u, v - n, v, u)
    }
  }
  const last = (rows.length - 1) * n
  for (let i = 2; i < n; i++)
    index.push(0, i, i - 1, last, last + i - 1, last + i)
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  g.setIndex(index)
  g.computeVertexNormals()
  b.add(g, color, 0, 0, 0)
}

function skipper(Batch) {
  const b = new Batch()
  const cloth = 0x23415c,
    vest = 0xf84915
  for (const s of [-1, 1]) {
    const foot = 0.174 * s,
      stance = 0.073 * s
    // Deck shoes with rubber soles, trouser cuffs and bent knees.
    loft(
      b,
      white,
      [
        [0, 0.073, 0.147, stance - 0.053, foot],
        [0.036, 0.076, 0.148, stance - 0.053, foot],
        [0.07, 0.072, 0.135, stance - 0.05, foot],
        [0.105, 0.065, 0.09, stance, foot],
      ],
      10,
    )
    b.ball(navy, foot, 0.079, stance - 0.012, 0.067, 0.041, 0.092)
    for (const dz of [-0.104, -0.083, -0.062])
      b.box(white, foot, 0.107, stance + dz, 0.083, 0.01, 0.009)
    loft(
      b,
      cloth,
      [
        [0.092, 0.071, 0.084, stance, foot],
        [0.12, 0.081, 0.088, stance, foot],
        [0.3, 0.083, 0.089, stance * 0.6 - 0.025, s * 0.15],
        [0.44, 0.084, 0.093, stance * 0.5 - 0.067, s * 0.136],
        [0.493, 0.092, 0.102, stance * 0.5 - 0.067, s * 0.137],
        [0.55, 0.088, 0.104, stance * 0.45 - 0.06, s * 0.132],
        [0.76, 0.102, 0.127, 0, s * 0.105],
        [0.89, 0.103, 0.119, 0.015, s * 0.095],
      ],
      10,
    )
    b.rod(navy, [foot, 0.109, stance], [foot, 0.142, stance], 0.086, 10)
    b.box(navy, s * 0.212, 0.715, -0.012, 0.025, 0.146, 0.119, 0, 0, -s * 0.13)
    b.box(
      0x435972,
      s * 0.217,
      0.763,
      -0.012,
      0.031,
      0.033,
      0.125,
      0,
      0,
      -s * 0.13,
    )
  }
  loft(b, cloth, [
    [0.785, 0.143, 0.106, 0.019],
    [0.85, 0.203, 0.151, 0.02],
    [0.968, 0.191, 0.132],
  ])
  loft(b, white, [
    [0.905, 0.208, 0.15],
    [0.988, 0.201, 0.144],
    [1.22, 0.227, 0.15, -0.045],
    [1.366, 0.247, 0.131, -0.057],
    [1.416, 0.116, 0.103, -0.063],
  ])
  // Flotation jacket with shoulder reflectors, split front and webbing.
  loft(b, vest, [
    [0.973, 0.216, 0.155],
    [1.025, 0.232, 0.17],
    [1.266, 0.256, 0.184, -0.04],
    [1.36, 0.242, 0.164, -0.056],
    [1.398, 0.19, 0.132, -0.068],
    [1.428, 0.115, 0.118, -0.069],
  ])
  for (const [y, z, w, d] of [
    [1.016, 0, 0.236, 0.174],
    [1.159, -0.019, 0.25, 0.185],
  ]) {
    loft(b, rubber, [
      [y - 0.022, w, d, z],
      [y + 0.022, w, d, z - 0.007],
    ])
    b.box(steel, 0, y, z - d, 0.084, 0.061, 0.021, 0.12)
    b.box(rubber, 0, y, z - d - 0.012, 0.055, 0.035, 0.01, 0.12)
  }
  b.rod(navy, [0, 1.02, -0.17], [0, 1.376, -0.227], 0.012, 8)
  for (const s of [-1, 1]) {
    b.rod(
      orange,
      [s * 0.132, 1.214, -0.18],
      [s * 0.14, 1.378, -0.126],
      0.062,
      9,
      0.055,
    )
    b.box(white, s * 0.131, 1.319, -0.209, 0.073, 0.088, 0.016, 0.32)
    b.box(orange, s * 0.126, 1.293, 0.115, 0.114, 0.157, 0.028, -0.19)
    b.box(silver, s * 0.126, 1.331, 0.127, 0.088, 0.054, 0.009, -0.19)
    b.box(navy, s * 0.151, 1.084, 0.119, 0.066, 0.059, 0.02, -0.1, s * 0.61)
  }
  b.box(navy, 0, 1.255, 0.147, 0.165, 0.062, 0.015, -0.17)
  b.box(white, 0, 1.254, 0.158, 0.121, 0.016, 0.008, -0.17)
  b.cyl(skin, 0, 1.46, -0.085, 0.073, 0.084, 0.14)
  // Jaw, nose, ears and temple pieces of wraparound sunglasses.
  loft(b, skin, [
    [1.458, 0.043, 0.058, -0.16],
    [1.485, 0.08, 0.094, -0.137],
    [1.56, 0.099, 0.113, -0.119],
    [1.648, 0.098, 0.11, -0.112],
    [1.704, 0.066, 0.076, -0.109],
  ])
  loft(b, hair, [
    [1.454, 0.046, 0.054, -0.168],
    [1.484, 0.084, 0.098, -0.14],
    [1.513, 0.093, 0.107, -0.128],
    [1.54, 0.094, 0.084, -0.116],
  ])
  b.ball(hair, 0, 1.61, -0.079, 0.104, 0.092, 0.101, 14)
  b.rod(skin, [0, 1.58, -0.227], [0, 1.536, -0.253], 0.012, 8, 0.021)
  b.ball(shadow, 0, 1.509, -0.236, 0.031, 0.005, 0.006)
  for (const s of [-1, 1]) {
    b.ball(skin, s * 0.101, 1.563, -0.105, 0.018, 0.036, 0.023)
    b.ball(rubber, s * 0.05, 1.587, -0.213, 0.055, 0.036, 0.025)
    b.ball(0x1e5266, s * 0.05, 1.588, -0.218, 0.051, 0.029, 0.023)
    b.box(0x89b3ba, s * 0.055, 1.6, -0.239, 0.041, 0.004, 0.004, 0, -s * 0.2)
    b.rod(rubber, [s * 0.094, 1.595, -0.215], [s * 0.108, 1.591, -0.103], 0.008)
  }
  b.box(navy, 0, 1.597, -0.233, 0.041, 0.008, 0.01)
  loft(
    b,
    navy,
    [
      [1.624, 0.116, 0.136, -0.11],
      [1.66, 0.117, 0.138, -0.11],
      [1.7, 0.095, 0.113, -0.11],
      [1.725, 0.038, 0.047, -0.11],
    ],
    18,
  )
  // Stitched cap panels and piping on the peak.
  for (const side of [-1, 1]) {
    const seam = [
      [0, 1.726, -0.11],
      [0.026 * side, 1.722, -0.148],
      [0.063 * side, 1.699, -0.199],
      [0.078 * side, 1.659, -0.214],
      [0.077 * side, 1.626, -0.213],
    ]
    for (let i = 1; i < seam.length; i++)
      b.rod(0x415c73, seam[i - 1], seam[i], 0.0023, 5)
    b.ball(steel, 0.104 * side, 1.666, -0.149, 0.003, 0.006, 0.006, 8)
  }
  b.ball(orange, 0, 1.73, -0.11, 0.014, 0.009, 0.014)
  b.ball(white, 0, 1.625, -0.235, 0.118, 0.012, 0.109, 16)
  b.ball(navy, 0, 1.63, -0.234, 0.117, 0.014, 0.107, 16)
  b.box(white, 0, 1.666, -0.247, 0.05, 0.019, 0.005, 0.31)
  b.box(steel, 0, 1.638, 0.025, 0.059, 0.015, 0.006)
  const body = b.build()
  body.name = 'skipper'
  return body
}

function arm(Batch, body, side, station) {
  // Upper arm and forearm are rigid segments. Solve the elbow from the
  // shoulder and the moving grip, bending outwards and downwards.
  const upper = new Batch(),
    lower = new Batch()
  upper.ball(white, 0, 0, 0, 0.091, 0.09, 0.094)
  upper.rod(white, [0, 0, 0], [0, 0.186, 0], 0.094, 10, 0.079)
  upper.cyl(navy, 0, 0.182, 0, 0.081, 0.082, 0.022)
  upper.rod(skin, [0, 0.184, 0], [0, 0.326, 0], 0.067, 10, 0.051)
  lower.ball(skin, 0, 0, 0, 0.054, 0.054, 0.054)
  lower.rod(skin, [0, 0, 0], [0, 0.111, 0], 0.052, 10, 0.061)
  lower.rod(skin, [0, 0.111, 0], [0, 0.279, 0], 0.061, 10, 0.036)
  lower.cyl(navy, 0, 0.267, 0, 0.044, 0.046, 0.043)
  if (side < 0) {
    lower.ball(steel, -0.044, 0.259, 0, 0.009, 0.032, 0.032)
    lower.ball(navy, -0.05, 0.259, 0, 0.006, 0.027, 0.027)
    lower.rod(white, [-0.056, 0.241, 0.001], [-0.056, 0.26, 0.001], 0.002)
    lower.rod(amber, [-0.056, 0.26, 0.001], [-0.056, 0.269, 0.017], 0.002)
  }
  lower.ball(navy, 0, 0.315, 0, 0.048, 0.07, 0.049)
  lower.ball(skin, side * 0.037, 0.337, 0, 0.024, 0.044, 0.027)
  for (let i = 0; i < 4; i++)
    lower.ball(skin, 0, 0.362, (i - 1.5) * 0.022, 0.036, 0.016, 0.0105, 8)
  const a = upper.build(),
    b = lower.build()
  a.name = 'upperArm'
  b.name = 'forearm'
  body.add(a, b)
  const axis = new V(0, 1, 0),
    shoulder = new V(side * 0.226, 1.342, -0.053)
  const delta = new V(),
    bend = new V(),
    hand = new V(),
    elbow = new V()
  a.position.copy(shoulder)
  const u = 0.326,
    v = 0.33
  return (turn) => {
    // Feed the rim through both gloves beyond the natural range of the wrists.
    const theta = Math.PI / 2 - side * 0.98 + 0.36 * Math.tanh(turn / 0.36)
    const rise = station.r * Math.sin(theta)
    hand.set(
      station.r * Math.cos(theta),
      station.height + rise * Math.cos(station.tilt),
      -0.536 + rise * Math.sin(station.tilt),
    )
    delta.subVectors(hand, shoulder)
    const distance = delta.length()
    delta.normalize()
    bend.set(side * 0.48, -1, 0.18)
    bend.addScaledVector(delta, -bend.dot(delta)).normalize()
    const mid = (distance * distance + u * u - v * v) / (2 * distance)
    elbow
      .copy(shoulder)
      .addScaledVector(delta, mid)
      .addScaledVector(bend, Math.sqrt(Math.max(0, u * u - mid * mid)))
    a.quaternion.setFromUnitVectors(
      axis,
      delta.subVectors(elbow, shoulder).normalize(),
    )
    b.position.copy(elbow)
    b.quaternion.setFromUnitVectors(
      axis,
      delta.subVectors(hand, elbow).normalize(),
    )
  }
}

function wheel(Batch, r, power) {
  const b = new Batch(true),
    grip = power ? 0.024 : 0.022
  b.add(new T.TorusGeometry(r, grip, 9, 64), rubber, 0, 0, 0)
  b.add(new T.TorusGeometry(r - grip * 0.86, 0.005, 5, 56), steel, 0, 0, 0.01)
  const count = power ? 3 : 8
  for (let i = 0; i < count; i++) {
    const angle = (i * Math.PI * 2) / count - Math.PI / 2
    const x = Math.cos(angle),
      y = Math.sin(angle)
    b.rod(
      silver,
      [0.047 * x, 0.047 * y, 0.021],
      [r * x, r * y, 0],
      power ? 0.024 : 0.011,
      8,
      power ? 0.016 : 0.009,
    )
    b.rod(
      steel,
      [(r - 0.059) * x, (r - 0.059) * y, 0.004],
      [r * x, r * y, 0],
      0.015,
      8,
    )
  }
  for (const [rad, z, c] of [
    [0.07, 0.021, steel],
    [0.061, 0.035, silver],
    [0.045, 0.049, navy],
  ])
    b.rod(c, [0, 0, z - 0.025], [0, 0, z], rad, 20)
  for (let i = 0; i < 6; i++)
    b.ball(
      rubber,
      0.053 * Math.cos((i * Math.PI) / 3),
      0.053 * Math.sin((i * Math.PI) / 3),
      0.036,
      0.005,
      0.005,
      0.003,
      6,
    )
  b.face(white, [-0.025, -0.017, 0.05], [0, 0.029, 0.05], [0, -0.017, 0.05])
  b.face(
    amber,
    [0.005, -0.017, 0.05],
    [0.005, 0.014, 0.05],
    [0.024, -0.017, 0.05],
  )
  // A wrapped top mark makes the direction of rotation legible at a glance.
  for (const [offset, len, c] of [
    [0, 0.087, amber],
    [-0.059, 0.012, white],
    [0.059, 0.012, white],
  ]) {
    b.add(
      new T.TorusGeometry(r, grip + 0.0015, 9, 9, len / r),
      c,
      0,
      0,
      0,
      [1, 1, 1],
      0,
      0,
      Math.PI / 2 + (offset - len / 2) / r,
    )
  }
  const mesh = b.build({ specular: 0x474747, shininess: 38 })
  mesh.name = 'wheel'
  return mesh
}

// A single small, throttled display texture, only updated at the helm.
// Values use the same units and axes as the game's HUD.
function display(parent, positions, y, z, width) {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 96
  const ctx = canvas.getContext('2d')
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.generateMipmaps = false
  map.minFilter = T.LinearFilter
  const screen = new T.Mesh(
    new T.PlaneGeometry(width, (width * 96) / 256),
    new T.MeshBasicMaterial({ map, toneMapped: false }),
  )
  screen.position.set(positions[0], y, z)
  screen.rotation.x = -0.31
  parent.add(screen)
  if (positions.length === 2) {
    const second = screen.clone()
    second.position.x = positions[1]
    parent.add(second)
  }
  let last = -1,
    prev = ''
  return (s, onboard) => {
    if (!onboard && last >= 0) return
    if (last >= 0 && s.time >= last && s.time - last < 0.12 && !s.done) return
    last = s.time
    const heading =
      String(
        (((Math.round((s.psi * 180) / Math.PI) + 90) % 360) + 360) % 360,
      ).padStart(3, '0') + '°'
    const speed = (Math.hypot(s.u, s.v) / 0.5144).toFixed(1)
    const rud = Math.round((s.rud * 180) / Math.PI)
    const key = heading + speed + '/' + rud
    if (key === prev) return
    prev = key
    ctx.fillStyle = '#061725'
    ctx.fillRect(0, 0, 256, 96)
    ctx.fillStyle = '#82d5de'
    ctx.font = 'bold 19px sans-serif'
    ctx.fillText('HDG', 10, 21)
    ctx.fillText('SOG  kn', 148, 21)
    ctx.fillStyle = '#f6faf8'
    ctx.font = 'bold 44px sans-serif'
    ctx.fillText(heading, 9, 65)
    ctx.fillText(speed, 146, 65)
    for (let i = -7; i <= 7; i++) {
      ctx.fillStyle = i === 0 ? 'white' : i > 0 ? '#29db9b' : '#f87567'
      ctx.fillRect(126 + i * 16, 80, 4, i % 7 ? 6 : 11)
    }
    const cx = 128 + rud * 3.2
    ctx.beginPath()
    ctx.moveTo(cx - 7, 71)
    ctx.lineTo(cx + 7, 71)
    ctx.lineTo(cx, 82)
    ctx.fillStyle = '#ffcb56'
    ctx.fill()
    map.needsUpdate = true
  }
}

export function helm(boat, hull, Batch, colour) {
  const st = station(hull),
    { x, z, deck, height, r, tilt } = st
  const y = deck + height
  const b = new Batch(true),
    wheels = [],
    grips = []
  const power = hull.vector,
    twin = hull.twin
  const panelY = power ? 0.244 : twin ? 0.175 : 0.235,
    width = power ? 0.258 : 0.34
  const positions = power || twin ? [x] : [-x, x]
  for (const sx of positions) {
    // Pedestal with a protective rail, recessed instrument pod and engine controls.
    if (power) {
      b.round(white, sx + 0.06, y - 0.292, z - 0.334, 0.779, 0.57, 0.327, 0.062)
    } else {
      b.cyl(steel, sx, deck + 0.039, z - 0.237, 0.214, 0.221, 0.08, 16)
      b.cyl(white, sx, deck + 0.494, z - 0.237, 0.119, 0.172, 0.918, 16)
      b.cyl(navy, sx, y - 0.143, z - 0.237, 0.14, 0.138, 0.049, 16)
      for (const sign of [-1, 1]) {
        const side = sx + sign * 0.259
        b.rod(steel, [side, deck, z - 0.3], [side, y + 0.344, z - 0.3], 0.019)
        b.rod(
          silver,
          [side, y + 0.344, z - 0.3],
          [sx + sign * 0.2, y + 0.417, z - 0.3],
          0.019,
        )
      }
      b.rod(
        silver,
        [sx - 0.2, y + 0.417, z - 0.3],
        [sx + 0.2, y + 0.417, z - 0.3],
        0.019,
      )
    }
    b.round(
      white,
      sx,
      y + 0.068,
      z - 0.267,
      power ? 0.52 : 0.458,
      0.39,
      0.244,
      0.056,
    )
    b.rod(
      steel,
      [sx, y - 0.04, z - 0.175],
      [sx, y + 0.014, z + 0.01],
      0.067,
      16,
    )
    b.round(
      navy,
      sx,
      y + panelY,
      z - 0.191,
      width + 0.068,
      width * 0.375 + 0.058,
      0.13,
      0.024,
      -0.31,
    )
    b.box(
      rubber,
      sx,
      y + panelY,
      z - 0.125,
      width + 0.022,
      width * 0.375 + 0.02,
      0.011,
      -0.31,
    )
    for (let i = -2; i <= 2; i++)
      b.rod(
        i === -2 ? 0xc3381a : i === 2 ? 0x12a47c : rubber,
        [sx + i * 0.045, y + panelY - 0.123, z - 0.157],
        [sx + i * 0.045, y + panelY - 0.123, z - 0.128],
        0.013,
        8,
      )
    const pivot = new T.Group()
    pivot.position.set(sx, y, z)
    pivot.rotation.x = tilt
    const rim = wheels.length ? wheels[0].clone() : wheel(Batch, r, power)
    wheels.push(rim)
    pivot.add(rim)
    boat.add(pivot)
  }
  const updateDisplay = display(
    boat,
    positions,
    y + panelY + 0.022,
    z - 0.116,
    width,
  )
  const levers = []
  const leverX = x + (power ? 0.347 : -0.36)
  b.rod(steel, [x, y - 0.095, z - 0.239], [leverX, y - 0.095, z - 0.239], 0.045)
  b.round(
    navy,
    leverX,
    y - 0.095,
    z - 0.239,
    twin ? 0.185 : 0.124,
    0.13,
    0.212,
    0.04,
  )
  for (const offset of twin ? [-0.046, 0.046] : [0]) {
    const handle = new Batch(true)
    handle.rod(silver, [0, 0, 0], [0, 0.175, 0], 0.016, 9)
    handle.rod(rubber, [-0.038, 0.169, 0], [0.038, 0.169, 0], 0.033, 12)
    handle.rod(colour, [-0.039, 0.169, 0], [-0.038, 0.169, 0], 0.019, 9)
    const obj = handle.build()
    obj.name = 'throttle'
    obj.position.set(leverX + offset, y - 0.063, z - 0.239)
    levers.push(obj)
    boat.add(obj)
  }
  const consoleMesh = b.build()
  consoleMesh.name = 'binnacle'
  const crew = skipper(Batch)
  crew.position.set(x, deck, z + 0.536)
  for (const side of [-1, 1]) grips.push(arm(Batch, crew, side, st))
  boat.add(consoleMesh, crew)
  let angle
  function steer(s, onboard) {
    const turn = -s.rud * 7
    if (turn !== angle) {
      angle = turn
      for (const w of wheels) w.rotation.z = turn
      for (const grip of grips) grip(turn)
    }
    for (let i = 0; i < levers.length; i++) {
      const diff = twin ? (i === 0 ? 1 : -1) * s.keyDiff : 0
      levers[i].rotation.x = -0.7 * T.MathUtils.clamp(s.thr[i] + diff, -1, 1)
    }
    updateDisplay(s, onboard)
  }
  return { crew, wheels, steer, station: st }
}
