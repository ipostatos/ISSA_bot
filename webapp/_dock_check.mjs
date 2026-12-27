// Проверяем настоящую физику тренажёра без Telegram, DOM или GPU.
import assert from 'node:assert/strict'
import { pageCode } from './_page_code.mjs'
import { loads, toggle } from './dock3d/lines.js'
import { lightSectors } from './dock3d/scene.js'
import { atmosphere } from './dock3d/sea.js'

const cfg = { windKn: 0, windDir: 0, curKn: 0, curDir: 0, wx: 'clear' }
let results = 0
const { newSim, step } = pageCode(
  'dock.html',
  [
    'HULLS',
    'buildScenario',
    'newSim',
    'blowVec',
    'step',
    'thrustOf',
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

// Заход в бокс от старта в штиль. Только две машинки газа, без правки
// координат, курса или скоростей. Длительности в шагах физики (60 Гц).
cfg.hull = 'cat'
cfg.scen = 'box'
const boat = newSim()
boat.started = true
const before = results
function engines(ticks, port, starboard = port) {
  boat.thrT = [port, starboard]
  for (let i = 0; i < ticks && !boat.done; i++) step(boat, 1 / 60)
}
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
assert.ok(boat.approach.slow && boat.approach.reachOk && boat.approach.inside)
assert.ok(boat.zoneHold > 0 && !boat.done)
engines(120, 0)
assert.ok(boat.done && !boat.failed)
assert.equal(boat.hits, 0)
assert.equal(results - before, 1)
console.log('dock OK: заход в бокс с разворотом и остановкой без касаний.')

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
drift.curKn = 1
drift.curDir = 270
drift.u = 0.5144
step(drift, 1 / 60)
assert.ok(Math.abs(drift.waterU) < 1e-8)
console.log('dock OK: секторы огней, освещение и скорость относительно воды.')
