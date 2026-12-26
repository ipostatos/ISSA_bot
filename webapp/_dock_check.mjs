// Проверяем настоящую физику тренажёра без Telegram, DOM или GPU.
import assert from 'node:assert/strict'
import { pageCode } from './_page_code.mjs'
import { loads, toggle } from './dock3d/lines.js'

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
