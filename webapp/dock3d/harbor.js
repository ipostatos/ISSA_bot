import { coastline } from './coast.js?v=1'
import { cleats } from './lines.js'
import * as T from '../vendor/three/three.module.min.js'
import { Batch, random, visitor } from './model.js?v=4'

// Soft halos share one tiny texture and one draw per group of lamps.
function halos() {
  const size = 64
  const pixels = new Uint8Array(size * size * 4)
  for (let i = 0; i < size * size; i++) {
    const x = ((i % size) + 0.5) / size - 0.5
    const y = (Math.floor(i / size) + 0.5) / size - 0.5
    const r = Math.hypot(x, y) * 2
    const alpha = Math.min(
      1,
      0.6 * Math.exp(-5 * r) + 1.2 * Math.exp(-195 * r * r),
    )
    pixels.set([255, 255, 255, Math.round(255 * alpha)], 4 * i)
  }
  const map = new T.DataTexture(pixels, size, size)
  map.magFilter = map.minFilter = T.LinearFilter
  map.needsUpdate = true
  return (positions, size, color) => {
    const geometry = new T.BufferGeometry().setFromPoints(positions)
    return new T.Points(
      geometry,
      new T.PointsMaterial({
        map,
        color,
        size,
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
      }),
    )
  }
}

export function harbor(sc, lights, eco = false) {
  const world = new T.Group(),
    b = new Batch(),
    far = new Batch(),
    rng = random(703)
  const lampPositions = []
  const lit = new Batch()
  const windowSeed = random(486)
  const glow = lights && halos()
  const pick = (a) => a[Math.floor(rng() * a.length)]
  function pier(x, z, w, l, along = true) {
    b.box(0x41332c, x, 0.383, z, w, 0.53, l)
    b.box(0x895738, x, 0.666, z, w + 0.035, 0.205, l + 0.035)
    const count = Math.floor((along ? l : w) * 5.5)
    for (let i = 0; i < count; i++) {
      const h = pick([0xd1a065, 0xc3905e, 0xd1a276, 0xbd8750, 0xc59365])
      const y = (i + 0.5) / count - 0.5
      const cx = x + (along ? 0 : y * w),
        cz = z + (along ? y * l : 0),
        dx = (along ? w : w / count - 0.008) / 2,
        dz = (along ? l / count - 0.008 : l) / 2
      b.face(
        h,
        [cx - dx, 0.78, cz - dz],
        [cx - dx, 0.78, cz + dz],
        [cx + dx, 0.78, cz + dz],
        [cx + dx, 0.78, cz - dz],
      )
    }
    for (const s of [-1, 1]) {
      for (let i = 0; i <= (along ? l : w) - 1; i += 2) {
        const x1 = along ? x + (s * w) / 2 : x - w / 2 + 0.5 + i,
          z1 = along ? z - l / 2 + 1 + i : z + (s * l) / 2
        b.cyl(0x342c28, x1, 0.16, z1, 0.107, 0.121, 1.39, 6)
        b.cyl(0xbbb8a9, x1, 0.83, z1, 0.113, 0.113, 0.071, 6)
        if (i % 4 === 0) {
          b.box(0x1e2c32, x1, 0.437, z1, 0.27, 0.54, 0.25)
          b.box(0xdad7c8, x1, 0.58, z1, 0.275, 0.04, 0.255)
        }
      }
    }
  }
  // Coordinates use the same metre grid as dock.html. Only the distant
  // scenery is rotated to put the breakwater behind the target quay.
  const quay = sc.walls.find((w) => w.quay)
  const { x, y, w, h } = quay
  if (quay.wood) pier(x + w / 2, y + h / 2, w, h, false)
  else {
    b.box(0x938776, x + w / 2, 0.27, y + h / 2, w, 0.92, h)
    for (let i = 0; i < w; i++) {
      b.box(
        pick([0xc3bca9, 0xcac1ae, 0xb9b19f]),
        x + i + 0.5,
        0.77,
        y + h / 2,
        0.987,
        0.1,
        h,
      )
    }
    for (let i = 1.6; i < w - 0.8; i += 3.2)
      b.add(
        new T.TorusGeometry(0.33, 0.096, 8, 18),
        0x212327,
        x + i,
        0.41,
        y - 0.025,
      )
  }
  for (const post of cleats(quay, sc.H)) {
    b.cyl(0x263336, post.x, 0.89, post.y, 0.095, 0.15, 0.22)
    b.cyl(0x405669, post.x, 1.015, post.y, 0.154, 0.154, 0.04)
  }
  for (const p of sc.poles) {
    b.cyl(0x815b3a, p.x, 0.92, p.y, p.r, p.r, 2.1)
    b.cyl(0xfaf1d1, p.x, 1.77, p.y, p.r + 0.008, p.r + 0.008, 0.22)
    b.cyl(0x344354, p.x, 2, p.y, p.r + 0.02, p.r + 0.02, 0.08)
  }
  for (const box of sc.boats) {
    const guest = visitor(pick([0x203b55, 0x195380, 0x775139, 0x1f3946]))
    guest.rotation.y = box.h > box.w ? 0 : -Math.PI / 2
    guest.scale.set(
      Math.min(box.w, box.h) / 3.6,
      1,
      Math.max(box.h, box.w) / 11.3,
    )
    guest.position.set(box.x + box.w / 2, 0, box.y + box.h / 2)
    // The lines fix the berth position but the neighbours still ride the waves.
    guest.userData.mooring = {
      x: guest.position.x,
      y: guest.position.z,
      psi: -guest.rotation.y - Math.PI / 2,
      hull: { L: Math.max(box.w, box.h), B: Math.min(box.w, box.h) },
    }
    world.add(guest)
  }
  // Buoy line at the soft limits of the exercise area.
  const floats = new Batch()
  for (let i = 1; i < sc.H; i += 4)
    for (const edge of [0, sc.W]) {
      floats.ball(0xeb5b25, edge, 0.1, i, 0.21, 0.3, 0.21, 6)
      floats.cyl(0xffffff, edge, 0.23, i, 0.19, 0.198, 0.072, 6)
    }
  for (let i = 1; i < sc.W; i += 4) {
    floats.ball(0xeb5b25, i, 0.1, 0, 0.2, 0.3, 0.2, 6)
    if (sc.kind === 'free')
      floats.ball(0xeb5b25, i, 0.1, sc.H, 0.2, 0.3, 0.2, 6)
  }
  const buoys = floats.build()
  buoys.name = 'buoys'
  buoys.castShadow = false
  world.add(buoys)
  for (let i = x + 3; i < x + w - 1; i += 9) {
    b.cyl(0x273b4d, i, 1.41, y + 0.62, 0.068, 0.084, 1.29)
    b.cyl(0xffefd0, i, 2.08, y + 0.62, 0.106, 0.106, 0.21)
    b.cyl(0x344354, i, 2.22, y + 0.62, 0.12, 0.12, 0.09)
    if (lights) {
      lampPositions.push(new T.Vector3(i, 2.08, y + 0.62))
      if (!eco)
        world.add(
          new T.PointLight(0xffc26e, 14, 7)
            .translateX(i)
            .translateY(2.15)
            .translateZ(y + 0.52),
        )
    }
  }
  if (lights) world.add(glow(lampPositions, 4.5, 0xffc880))
  world.add(b.build())
  const coastMesh = new Batch()
  const detail = eco ? null : coastline(random(571), lights)
  function tree(x, y, z, size) {
    if (detail) return detail.tree(x, y, z, size)
    if (rng() < 0.5)
      far.ball(
        pick([0x23412c, 0x294838, 0x345031]),
        x,
        y + size * 0.6,
        z,
        0.105 * size,
        0.68 * size,
        0.107 * size,
        6,
      )
    else
      for (let j = 0; j < 3; j++)
        far.ball(
          pick([0x59782e, 0x2b5332, 0x3d6438, 0x819532]),
          x + (rng() - 0.5) * size * 0.6,
          y + size * (0.6 + rng() * 0.22),
          z + (rng() - 0.5) * size * 0.5,
          size * 0.31,
          size * 0.22,
          size * 0.31,
          6,
        )
  }
  function house(x, y, z, w, h) {
    const l = w * 0.8,
      top = y + h,
      roof = pick([0xbc532f, 0x9a4227, 0xcf633b, 0x98482c]),
      wall = pick([0xffe6be, 0xfffcf2, 0xffefcf, 0xffd995, 0xf5c297, 0xf5ebd9])
    far.box(wall, x, y + h / 2, z, w, h, l)
    if (!eco) far.box(0xead8b5, x, top, z, w + 0.28, 0.23, l + 0.3)
    for (const s of [-1, 1]) {
      far.box(
        roof,
        x,
        top + l * 0.086,
        z + s * l * 0.22,
        w + 0.48,
        0.24,
        l * 0.58,
        s * 0.36,
      )
      far.face(
        wall,
        [x + s * w * 0.5, top, z - l * 0.4],
        [x + s * w * 0.5, top, z + l * 0.4],
        [x + s * w * 0.5, top + l * 0.165, z],
      )
    }
    if (!eco) far.box(wall, x + w * 0.29, top + 1, z, 0.59, 2, 0.56)
    if (detail) {
      far.box(0x9b775e, x, top - 0.24, z, w + 0.14, 0.19, l + 0.14)
      far.box(0xab9678, x, y + 0.31, z, w + 0.08, 0.62, l + 0.08)
      return detail.facade(x, y, z, w, h, l)
    }
    const dark = pick([0x254942, 0x293d49, 0x4c5754])
    function pane(x, y, z, dx, dz) {
      const on = lights && windowSeed() < 0.41
      const pane = on ? lit : far
      pane.face(
        on ? (windowSeed() < 0.5 ? 0xffca80 : 0xffe6c3) : dark,
        [x - dx, y - 0.81, z - dz],
        [x + dx, y - 0.81, z + dz],
        [x + dx, y + 0.81, z + dz],
        [x - dx, y + 0.81, z - dz],
      )
    }
    for (let j = 0; j < Math.floor(h / 2.75); j++) {
      for (let i = -1; i <= 1; i++)
        for (const side of [-1, 1])
          pane(
            x + w * 0.29 * i,
            top - j * 2.85 - 1.6,
            z + side * (l / 2 + 0.065),
            0.56,
            0,
          )
      for (const s of [-1, 1])
        for (const a of [-1, 1])
          pane(
            x + s * (w / 2 + 0.065),
            top - j * 2.85 - 1.6,
            z + l * 0.235 * a,
            0,
            0.535,
          )
    }
  }
  for (const s of [-1, 1]) {
    coastMesh.box(0x988b78, 64 * s, 0.12, 0, 31, 2, 114)
    coastMesh.box(0xbeb9a3, 64 * s, 1.16, 0, 31, 0.18, 114)
    for (let j = 0; j < 2; j++)
      for (let i = -6; i < 6; i++) {
        house((57 + j * 6) * s, 1, i * 9 + 2, 7 + rng() * 2, 6 + rng() * 6)
        tree((51 + j * 6) * s, 1, i * 9 - 1, rng() * 5 + 6)
      }
  }
  coastMesh.box(0x897562, 0, 0.2, 53, 100, 2, 9)
  for (let j = -5; j <= 5; j++) {
    house(j * 9, 1, 55, 8, 7)
    tree(j * 9 - 4, 1, 50, 6)
  }
  // Sloping waterfront village and a small breakwater light.
  function coast(x, z, y) {
    far.box(0x817968, x, y * 0.5 - 1, z, 14, y + 2, 15)
    house(x, y, z, 6 + rng() * 4, 5 + rng() * 6)
    for (let k = 0; k < 2; k++)
      tree(x + (rng() - 0.5) * 11, y, z + 4 + rng() * 2, 4 + rng() * 5)
  }
  for (let j = 0; j < 5; j++)
    for (let i = 0; i < 9; i++)
      coast(
        -34 - 11 * i - j * 3,
        -83 - 11 * j - 6 * Math.cos(i * 0.6),
        2 + j * 3 + Math.sin(i * 0.68) * j * 0.82,
      )
  for (let i = 0; i < 17; i++)
    coast(24 + i * 10, -98 - 14 * Math.sin(i * 0.15), 2)
  for (let i = 0; i < 26; i++) {
    const x = 2 + i * 1.8,
      z = -62 + rng() * 4
    coastMesh.add(
      new T.DodecahedronGeometry(1),
      pick([0x938776, 0xa39b88, 0x726857]),
      x,
      0.15,
      z,
      [2 + rng(), 1 + rng(), 2 + rng()],
      rng(),
      rng(),
      0,
    )
  }
  const lx = 3,
    lz = -62
  coastMesh.cyl(0xd4c4a4, lx, 1, lz, 3.3, 4, 2.4, 16)
  for (let i = 0; i < 3; i++)
    coastMesh.cyl(
      i === 1 ? 0xce3926 : 0xfff8e6,
      lx,
      4 + i * 3.6,
      lz,
      1.99 - i * 0.24,
      2.23 - i * 0.24,
      3.6,
      24,
    )
  coastMesh.cyl(0xf4eadc, lx, 13, lz, 1.99, 1.69, 0.55, 24)
  coastMesh.cyl(0x323d45, lx, 13.4, lz, 2, 2, 0.28, 24)
  if (lights) lit.cyl(0xffefb5, lx, 14.46, lz, 1.1, 1.15, 2)
  else coastMesh.cyl(0x465964, lx, 14.46, lz, 1.1, 1.15, 2)
  coastMesh.cyl(0xbb311e, lx, 15.92, lz, 0.16, 1.57, 1, 20)
  coastMesh.cyl(0x3e3a37, lx, 16.9, lz, 0.048, 0.048, 1.15)
  for (let i = 0; i < 16; i++) {
    const pos = (j, r, y) => [
      lx + r * Math.sin((j * Math.PI) / 8),
      y,
      lz + r * Math.cos((j * Math.PI) / 8),
    ]
    coastMesh.rod(0x262b2c, pos(i, 1.91, 13.52), pos(i, 1.91, 14.4), 0.038)
    coastMesh.rod(0x262b2c, pos(i, 1.91, 14.4), pos(i + 1, 1.91, 14.4), 0.045)
    if (i % 2 === 0)
      coastMesh.rod(0x23252a, pos(i, 1.13, 13.52), pos(i, 1.13, 15.57), 0.069)
  }
  for (let j = 0; j < 3; j++)
    coastMesh.box(
      0x263336,
      lx,
      4.4 + j * 3.5,
      lz + 2.11 - 0.24 * j,
      0.55,
      1.07,
      0.2,
    )
  for (const [x, z, k] of [
    [-11, -104, 1],
    [-19, -138, 0.6],
    [-4, -178, 0.77],
    [16, -112, 0.69],
  ]) {
    far.rod(0xeee9e2, [x, 0, z], [x, k * 13, z], 0.05)
    far.face(
      0xfffcf2,
      [x - 0.1, k * 12, z],
      [x - 0.1, k * 1.6, z],
      [x - k * 4, k * 1.6, z],
    )
    far.face(
      0xfffcf2,
      [x + 0.1, k * 11, z],
      [x + 0.1, k * 1.5, z],
      [x + k * 3, k * 1.5, z],
    )
    far.box(0xede8de, x, 0.3, z, k * 9, 0.8, 2)
  }
  for (let j = 0; j < (eco ? 2 : 3); j++) {
    let prev
    const segments = eco ? 96 : 220
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2,
        r = 155 + j * 76
      const h =
        (20 +
          9 * Math.sin(5 * a + j * 2) +
          4 * Math.cos(a * 17 + j * 4) +
          3 * Math.sin(a * 43) +
          rng() * 2 +
          j * 6) *
        (1 - 0.8 * Math.pow(Math.max(0, Math.cos(a + 0.12)), 60))
      const col = [0x30504a, 0x345570, 0x354968][j]
      const row = []
      for (let k = 0; k <= 8; k++) {
        const rr = r + k * 7 + rng() * 4
        row.push([
          Math.sin(a) * rr,
          k === 0 ? -2 : (h * k) / 8 + rng() * 3,
          -Math.cos(a) * rr,
        ])
        if (k && prev) far.face(col, prev[k - 1], prev[k], row[k], row[k - 1])
      }
      prev = row
    }
  }
  const backdrop = far.build()
  backdrop.castShadow = false
  backdrop.receiveShadow = false
  const shore = new T.Group()
  shore.add(coastMesh.build(), backdrop)
  if (detail) shore.add(detail.build())
  if (lights) {
    const windows = lit.build()
    windows.material.dispose()
    windows.material = new T.MeshBasicMaterial({
      vertexColors: true,
      side: T.DoubleSide,
    })
    windows.receiveShadow = windows.castShadow = false
    shore.add(
      windows,
      glow([new T.Vector3(lx, 14.48, lz + 1.25)], 13, 0xffe0a0),
    )
  }
  shore.rotation.y = Math.PI
  shore.position.set(sc.W / 2, 0, sc.H / 2)
  world.add(shore)
  return world
}
