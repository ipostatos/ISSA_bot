// Проверяем настоящую физику тренажёра без Telegram, DOM или GPU.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { pageCode } from './_page_code.mjs'
import {
  adjust,
  attachment,
  cleats,
  force,
  label,
  limit,
  loads,
  secured,
  toggle,
  toggleOne,
} from './dock3d/lines.js'
import { lightSectors, resolutionScale } from './dock3d/scene.js'
import { conditions, sampleWaves } from './dock3d/dynamics.js'
import { Batch, vessel } from './dock3d/model.js'
import { Vector3 } from './vendor/three/three.module.min.js'
import { atmosphere } from './dock3d/sea.js'

const BOAT = createRequire(import.meta.url)('./boat.js')
const cfg = { windKn: 0, windDir: 0, curKn: 0, curDir: 0, wx: 'clear' }
let results = 0
const { newSim, step } = pageCode(
  'dock.html',
  [
    'HULLS',
    'buildScenario',
    'newSim',
    'step',
    'hullPoly',
    'worldPoly',
    'hullSamples',
    'collide',
    'closestOnSeg',
    'resolveHit',
    'angDiff',
    'HOLD_SECONDS',
    'goalStatus',
    'checkGoal',
  ],
  {
    DEG: Math.PI / 180,
    KN: 0.5144,
    BOAT,
    cfg,
    dockView: { loads },
    hap: () => {},
    clamp: (n, min, max) => Math.min(max, Math.max(min, n)),
    showResult: () => results++,
  },
)

for (cfg.hull of ['sail', 'cat', 'pow']) {
  for (cfg.scen of ['alongside', 'box', 'med', 'free']) {
    const s = newSim()
    assert.equal(toggle(s, false), 'dockCloser')
    s.u = 1
    assert.equal(toggle(s, true), 'dockSlow')
    s.u = 0
    toggle(s, true)
    s.y += 1.5
    const { fx, fy } = loads(s)
    assert.ok(fx * Math.sin(s.psi) + fy * Math.cos(s.psi) < 0)
    toggle(s, true)
    assert.ok(!s.lines.some(Boolean))
    const before = results
    if (s.sc.zone) {
      Object.assign(s, s.sc.zone.ghost)
      toggle(s, false)
      assert.ok(s.lines[0] && s.lines[1])
      const posts = cleats(
        s.sc.walls.find((w) => w.quay),
        s.sc.H,
      )
      assert.notEqual(s.lines[0].x, s.lines[1].x)
      for (const line of s.lines.slice(0, 2))
        assert.ok(posts.some((p) => line.x === p.x && line.y === p.y))
      assert.deepEqual(
        s.lines.slice(0, 2).map(label),
        cfg.scen === 'alongside'
          ? ['dockStern', 'dockBow']
          : ['dockPortSide', 'dockStbdSide'],
      )
      assert.deepEqual(loads(s), { fx: 0, fy: 0, moment: 0 })
      toggle(s, false)
    }
    for (let i = 0; i < 90; i++) step(s, 1 / 60)
    assert.equal(results - before, s.sc.zone ? 1 : 0, cfg.hull + ' ' + cfg.scen)
    assert.equal(s.failed, false)
  }
}
console.log(
  'dock OK: 3 корпуса × 4 сценария, якорь, швартовы и оценка манёвра.',
)

// Полные манёвры от старта в штиль. Управляем только двигателями
// и подрулькой, не меняя координаты, курс или скорости. Шаг — 1/60 с.
function maneuver(scenario, route) {
  cfg.hull = 'cat'
  cfg.scen = scenario
  const boat = newSim()
  boat.motion = conditions(boat, cfg)
  boat.started = true
  const before = results
  function engines(ticks, port, starboard = port, thruster = 0) {
    boat.thrT = [port, starboard]
    boat.thrusterDir = thruster
    for (let i = 0; i < ticks && !boat.done; i++) step(boat, 1 / 60)
  }
  route(boat, engines)
  assert.ok(boat.approach.slow && boat.approach.reachOk && boat.approach.inside)
  assert.ok(boat.zoneHold > 0 && !boat.done)
  engines(120, 0)
  assert.ok(boat.done && !boat.failed)
  assert.equal(boat.hits, 0)
  assert.equal(results - before, 1)
}

maneuver('box', (boat, engines) => {
  engines(304, 0.8)
  engines(306, -0.8)
  engines(120, 0)
  assert.equal(boat.approach.headOk, false)
  engines(833, 0.5, -0.65)
  engines(108, -0.65, 0.5)
  engines(60, 0)
  assert.ok(boat.approach.headOk && !boat.approach.inside)
  engines(960, 0.7)
  assert.equal(boat.zoneHold, 0)
  engines(384, -0.85)
})

maneuver('med', (boat, engines) => {
  engines(337, 0.8)
  engines(327, -0.8)
  engines(120, 0)
  // Разворот влево до курса 000°, заход кормой, торможение передним ходом.
  engines(1093, -0.65, 0.5)
  engines(108, 0.5, -0.65)
  engines(60, 0)
  assert.ok(boat.approach.headOk && !boat.approach.inside)
  engines(911, -0.85)
  assert.ok(boat.u < 0 && !boat.approach.slow)
  engines(351, 0.7)
})

maneuver('alongside', (boat, engines) => {
  engines(534, 0.5, -0.65)
  engines(108, -0.65, 0.5)
  engines(60, 0)
  engines(948, 0.7)
  engines(383, -0.85)
  engines(120, 0)
  engines(683, -0.65, 0.5)
  engines(108, 0.5, -0.65)
  engines(60, 0)
  assert.ok(boat.approach.headOk && !boat.approach.reachOk)
  // Сдвиг к причалу правым бортом. Компенсируем момент подрульки винтами.
  engines(685, -0.46, 0.35, 1)
  assert.ok(boat.v > 0 && !boat.approach.slow)
  engines(211, 0.35, -0.46, -1)
})
console.log('dock OK: бокс, кормой и лагом от старта до зачёта без касаний.')

// Видимость секторов с внешней камеры, включая разворот через 360°.
function visible(degrees, lines = []) {
  const lamps = lightSectors((degrees * Math.PI) / 180, lines)
  return Object.keys(lamps).filter((key) => lamps[key])
}
assert.deepEqual(visible(0), ['port', 'starboard', 'mast'])
assert.deepEqual(visible(-112.4), ['port', 'mast'])
assert.deepEqual(visible(112.4), ['starboard', 'mast'])
assert.deepEqual(visible(450), ['starboard', 'mast'])
for (const angle of [-112.6, 112.6, -180, 180]) {
  assert.deepEqual(visible(angle), ['stern'])
}
for (const angle of [0, 90, 180, 270]) {
  assert.deepEqual(visible(angle, [null, null, {}]), ['anchor'])
  assert.deepEqual(visible(angle, [{}, {}, {}]), [])
}
for (const tod of ['day', 'dusk', 'night']) {
  const clear = atmosphere({ tod, wx: 'clear' })
  const fog = atmosphere({ tod, wx: 'fog' })
  assert.ok(Math.abs(clear.light.length() - 1) < 1e-8)
  assert.ok(clear.light.y > 0 && clear.intensity > fog.intensity)
}
const drift = newSim()
drift.psi = 0 // нос направлен по течению, курс 090°
drift.curKn = 1
drift.curDir = 270
drift.u = 0.5144
step(drift, 1 / 60)
assert.ok(Math.abs(drift.waterU) < 1e-8)
console.log('dock OK: секторы огней, освещение и скорость относительно воды.')

// Свободный понтон с двух сторон. Каждый конец и якорь независимы.
cfg.scen = 'free'
cfg.hull = 'sail'
for (const side of [1, -1]) {
  const s = newSim()
  Object.assign(s, { x: 22, y: 30 - side * 4.1, psi: 0 })
  toggle(s, false)
  const [stern, bow] = s.lines
  assert.equal(Math.sign(bow.v), side)
  assert.equal(bow.side, side)
  assert.ok(bow.y > 28 && bow.y < 32)
  assert.equal(force(s, stern).tension, 0)
  adjust(s, 0, -1)
  assert.ok(force(s, stern).tension > 0)
  assert.equal(force(s, bow).tension, 0)
  for (let i = 0; i < 10; i++) adjust(s, 0, -1)
  assert.equal(adjust(s, 0, -1), 'dockTaut')
  assert.ok(force(s, stern).tension <= 1800.01)
  adjust(s, 0, 1)
  adjust(s, 0, 1)
  assert.equal(force(s, stern).tension, 0)
  toggleOne(s, 0)
  assert.ok(!s.lines[0] && secured(s, false))
  s.u = 0.31
  assert.equal(toggleOne(s, 0), 'dockSlow')
  s.u = 0
  toggleOne(s, 0)
  assert.equal(s.lines[1], bow)
  assert.notEqual(s.lines[0].x, bow.x)
  toggle(s, true)
  toggle(s, false)
  assert.ok(secured(s, true) && !secured(s, false))
  for (let i = 0; i < 60; i++) adjust(s, 2, 1)
  assert.equal(s.lines[2].slack, limit(2).max)
  for (let i = 0; i < 60; i++) adjust(s, 2, -1)
  assert.ok(Math.abs(s.lines[2].slack - limit(2).min) < 1e-8)
}
const partial = newSim()
Object.assign(partial, { x: 33, y: 34.1, psi: 0 })
toggle(partial, false)
assert.ok(partial.lines[0] && !partial.lines[1])
assert.equal(toggleOne(partial, 1), 'dockCloser')

// Порывистый ветер при разном радиусе. Закреплённая точка не движется.
for (cfg.hull of ['sail', 'cat', 'pow']) {
  const s = newSim()
  Object.assign(s, { windKn: 14, windDir: 270, gust: 2, psi: 0 })
  toggle(s, true)
  const line = s.lines[2]
  const { x, y } = line
  adjust(s, 2, 1)
  let peak = 0
  for (let tick = 0; tick < 1800; tick++) {
    step(s, 1 / 60)
    const a = attachment(s, line)
    peak = Math.max(peak, Math.hypot(a.x - x, a.y - y))
  }
  assert.ok(peak > line.slack && peak < line.slack + 1, cfg.hull + ' ' + peak)
  assert.equal(line.x, x)
  assert.equal(line.y, y)
  assert.equal(s.hits, 0)
  toggle(s, true)
  assert.deepEqual(loads(s), { fx: 0, fy: 0, moment: 0 })
}
console.log(
  'dock OK: кнехты, работа с одним концом и нагрузка на якорь при ветре 14 узлов.',
)

// Approaching the quay broadside. Only the side actually touching it
// should cushion the impact. A fast collision still reaches the hull.
cfg.scen = 'alongside'
function sideContact(fenders, v, reversed = false) {
  const s = newSim()
  Object.assign(s, {
    x: 22,
    y: 58 - s.hull.B / 2 - 0.38,
    psi: reversed ? Math.PI : 0,
    v: reversed ? -v : v,
    started: true,
  })
  s.motion = conditions(s, { fenders })
  let peak = 0
  for (let i = 0; i < 220 && !s.done; i++) {
    step(s, 1 / 60)
    peak = Math.max(peak, s.motion.compression)
  }
  return { hits: s.hits, damage: s.damage, peak }
}
for (cfg.hull of ['sail', 'cat', 'pow']) {
  const rig = newSim()
  rig.motion = conditions(rig, { fenders: 'none' })
  assert.ok(rig.motion.refit(rig, 'port'))
  assert.ok(rig.motion.fenders.every((f) => f.v < 0))
  Object.assign(rig, { x: 22, y: 58 - rig.hull.B / 2 - 0.1, psi: 0 })
  assert.equal(rig.motion.refit(rig, 'both'), false)
  assert.equal(rig.motion.fenders.length, 4)
  rig.psi = Math.PI
  step(rig, 1 / 60)
  assert.ok(rig.motion.compression > 0)
  assert.equal(rig.motion.refit(rig, 'none'), false)
  const protectedSide = sideContact('starboard', 0.25)
  assert.ok(protectedSide.peak > 0 && protectedSide.peak < 1)
  assert.equal(protectedSide.hits, 0)
  assert.equal(sideContact('port', 0.25, true).hits, 0)
  const bare = sideContact('none', 0.25)
  assert.ok(bare.hits > 0 && bare.peak === 0)
  assert.deepEqual(sideContact('port', 0.25), bare)
  assert.deepEqual(sideContact('both', 0.25), protectedSide)
  const hard = sideContact('both', 2.8)
  assert.ok(hard.damage > 0 && hard.peak === 1)
  assert.ok(hard.damage < sideContact('none', 2.8).damage)
}
console.log('dock OK: кранцы на выбранном борту, сжатие и предел защиты.')

// The same spectrum drives the water shader and hull. Reversing the
// wave direction reverses the initial slope at the origin.
cfg.hull = 'sail'
cfg.scen = 'free'
const sampleBoat = newSim()
Object.assign(sampleBoat, { x: 0, y: 0, psi: 0 })
const seaFrom = (waveDir) =>
  conditions(sampleBoat, { waveHeight: 0.6, waveDir })
const west = seaFrom(270),
  east = seaFrom(90)
assert.ok(west.pitch > 0 && Math.abs(west.pitch + east.pitch) < 1e-10)
assert.ok(Math.abs(west.pitch) > Math.abs(west.roll))
assert.ok(Math.abs(seaFrom(0).roll) > Math.abs(seaFrom(0).pitch))
assert.ok(
  Math.abs(west.waves.reduce((n, w) => n + 2 * w.amplitude, 0) - 0.6) < 1e-10,
)
const level = west.heave
west.clock += 0.4
sampleWaves(west, sampleBoat)
assert.notEqual(level, west.heave)
const calm = conditions(sampleBoat, { waveHeight: 0 })
assert.ok(calm.heave === 0 && calm.fy === 0 && calm.moment === 0)
for (cfg.hull of ['sail', 'cat', 'pow']) {
  const s = newSim()
  Object.assign(s, { windKn: 15, windDir: 0, gust: 0, psi: 0 })
  s.motion = conditions(s, { gustPct: 0, waveHeight: 0 })
  step(s, 1 / 60)
  assert.equal(s.wDirNow, 0)
  assert.ok(Math.abs(s.wSpdNow - 15) < 1e-8 && s.motion.heel < 0 && s.v > 0)
  s.motion = conditions(s, { waveHeight: 0.6, waveDir: 90, gustPct: 50 })
  toggle(s, true)
  for (let i = 0; i < 3600; i++) {
    step(s, 1 / 60)
    assert.ok(s.wSpdNow >= 7.5 && s.wSpdNow <= 22.5)
    assert.ok(Math.abs(s.motion.heave) <= 0.3 && Math.abs(s.motion.roll) < 0.2)
  }
  assert.ok(
    Number.isFinite(s.r) && Number.isFinite(s.u) && Number.isFinite(s.v),
  )
  assert.ok(s.lines[2] && s.hits === 0)
}
console.log(
  'dock OK: направление волны, крен и 60 с на якоре при волне 0,60 м.',
)

// Адаптивное разрешение. Одиночная задержка не меняет масштаб, после
// паузы не считаем прошедшее в фоне время, восстановление постепенное.
const sample = resolutionScale()
const frames = (count, dt) => {
  let scale
  for (let i = 0; i < count; i++) scale = sample(dt)
  return scale
}
assert.equal(sample(0.1), 1)
assert.equal(frames(100, 1 / 60), 1)
sample(0)
assert.equal(frames(20, 1 / 20), 0.84)
assert.equal(frames(60, 1 / 20), 0.7)
assert.equal(frames(250, 1 / 60), 0.7)
assert.equal(sample(0), 0.7)
assert.equal(frames(320, 1 / 60), 0.84)
assert.equal(frames(320, 1 / 60), 1)

// Грани и геометрия Three.js могут чередоваться в одном буфере.
// Индексы не должны переиспользовать позиции соседних деталей.
const batch = new Batch()
batch.face(0xffffff, [0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0])
batch.box(0x808080, 3, 0, 0, 1, 1, 1)
batch.face(0xffffff, [5, 0, 0], [6, 0, 0], [6, 1, 0])
const mesh = batch.build()
const g = mesh.geometry
assert.equal(g.attributes.position.count, 31)
assert.equal(g.index.count, 45)
assert.deepEqual(Array.from(g.index.array.slice(0, 6)), [0, 1, 2, 0, 2, 3])
assert.ok(g.index.array.slice(6, -3).every((n) => n >= 4 && n < 28))
assert.deepEqual(Array.from(g.index.array.slice(-3)), [28, 29, 30])
mesh.geometry.dispose()
mesh.material.dispose()
console.log('dock OK: адаптивное разрешение и индексы 3D-моделей.')

// Отпускание чужого пальца не должно прерывать манёвр. После паузы
// оставшийся на экране палец не управляет новой попыткой.
const helmsman = newSim()
helmsman.hull = { ...helmsman.hull, thruster: 900 }
const { bindDrag, cancelHelmGestures, setThruster } = pageCode(
  'dock.html',
  ['bindDrag', 'setThruster', 'cancelHelmGestures'],
  {
    activeDrags: new Map(),
    thrusterInputs: new Map(),
    sim: helmsman,
    dockView: { blocked: () => false },
    rudCtl: { cancelTap() {} },
  },
)
function dragControl() {
  const events = {}
  const seen = []
  bindDrag(
    {
      addEventListener: (type, fn) => (events[type] = fn),
      setPointerCapture() {},
    },
    (e) => seen.push(e.pointerId),
  )
  return { seen, send: (type, pointerId) => events[type]({ pointerId }) }
}
const left = dragControl(),
  right = dragControl()
left.send('pointerdown', 1)
right.send('pointerdown', 2)
left.send('pointerdown', 3)
left.send('pointerup', 3)
left.send('pointermove', 1)
right.send('lostpointercapture', 2)
right.send('pointermove', 2)
setThruster(4, 1)
setThruster(5, -1)
assert.equal(helmsman.thrusterDir, -1)
setThruster(5, 0)
assert.equal(helmsman.thrusterDir, 1)
cancelHelmGestures()
left.send('pointermove', 1)
assert.deepEqual(left.seen, [1, 1])
assert.deepEqual(right.seen, [2])
assert.equal(helmsman.thrusterDir, 0)
console.log(
  'dock OK: независимые указатели, сброс жестов и подруливающего устройства.',
)

// Test the rendered model transforms without a WebGL context. Only the nameplate
// and cockpit display need a canvas. Inspect the values sent to the latter.
const readouts = []
const ctx2d = {
  fillText: (text) => readouts.push(text),
  fillRect() {},
  beginPath() {},
  moveTo() {},
  lineTo() {},
  fill() {},
}
globalThis.document = { createElement: () => ({ getContext: () => ctx2d }) }
try {
  for (cfg.hull of ['sail', 'cat', 'pow']) {
    cfg.scen = 'alongside'
    const s = newSim()
    const { boat, wheels, crew, station, gear, updateHelm } = vessel(
      s.hull,
      0x3278cf,
    )
    const levers = boat.children.filter((m) => m.name === 'throttle')
    const forearms = crew.children.filter((m) => m.name === 'forearm')
    assert.equal(wheels.length, cfg.hull === 'sail' ? 2 : 1)
    assert.equal(gear.length, s.hull.twin ? 2 : 1)
    assert.equal(levers.length, gear.length)
    assert.equal(gear[0].name, s.hull.vector ? 'outboard' : 'rudder')
    assert.equal(forearms.length, 2)
    assert.equal(crew.position.y, station.deck)
    s.psi = -Math.PI
    s.u = 0.5144
    s.thr = [0.5, -0.5]
    readouts.length = 0
    for (const degrees of [0, -35, -5, 5, 35, 0]) {
      s.rud = (degrees * Math.PI) / 180
      s.time += 0.2
      updateHelm(s, true)
      boat.updateMatrixWorld(true)
      for (const w of wheels) assert.equal(w.rotation.z, -s.rud * 7)
      for (const item of gear) assert.equal(item.rotation.y, s.rud)
      assert.ok(levers[0].rotation.x < 0)
      if (s.hull.twin) assert.ok(levers[1].rotation.x > 0)
      for (const arm of forearms) {
        const hand = arm.localToWorld(new Vector3(0, 0.33, 0))
        const rim = wheels.at(-1).worldToLocal(hand)
        assert.ok(Math.abs(rim.z) < 0.001, cfg.hull + ' grip plane')
        assert.ok(
          Math.abs(Math.hypot(rim.x, rim.y) - station.r) < 0.001,
          cfg.hull + ' grip radius',
        )
      }
    }
    assert.ok(readouts.includes('270°') && readouts.includes('1.0'))
    s.time += 0.2
    updateHelm(s, true) // Same numbers: no redundant redraw.
    assert.equal(readouts.filter((t) => t === 'HDG').length, 6)
  }
} finally {
  delete globalThis.document
}
console.log(
  'dock OK: штурвалы, хват рук, перекладка руля, рычаги и приборы всех трёх судов.',
)

// Модули dock3d: одна версия ?v= на файл у всех, кто его импортирует (иначе
// браузер загрузит две копии или старую из кэша), и каждый есть в смоуке деплоя.
{
  const { readdirSync, readFileSync } = await import('node:fs')
  const dir = new URL('./dock3d/', import.meta.url)
  const smoke = readFileSync(new URL('../deploy/smoke.sh', import.meta.url), 'utf8')
  const seen = new Map()
  for (const file of readdirSync(dir)) {
    assert.ok(smoke.includes('dock3d/' + file), 'нет в deploy/smoke.sh: ' + file)
    const text = readFileSync(new URL(file, dir), 'utf8')
    for (const [, name, v = ''] of text.matchAll(/['"]\.\/(\w+\.js)(\?v=\d+)?['"]/g)) {
      assert.equal(seen.get(name) ?? v, v, file + ': другая версия ' + name)
      seen.set(name, v)
    }
  }
  console.log('dock OK: версии модулей 3D совпадают, все файлы в смоуке деплоя.')
}
