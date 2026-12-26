// Adapt the existing dock.html simulation to a lazily loaded renderer.
// Neither the view nor the camera owns a timer or a second set of controls.
var dockView = (function () {
  'use strict'
  const el = (id) => document.getElementById(id)
  const wrap = el('wrap'),
    canvas = el('perspective'),
    marker = el('target3d')
  const modes = document.querySelectorAll('[data-mode]')
  let view = null,
    lines = null,
    spatial = false,
    paused = false,
    loading = false
  let camera = 0,
    request = 0,
    tipTimeout

  function notice(key, delay = 3300) {
    clearTimeout(tipTimeout)
    const tip = el('goalTip')
    tip.classList.toggle('intro', key === 'dockViewTip' || key === 'dockS4D')
    tip.textContent = T(key)
    tip.style.opacity = 1
    if (delay) tipTimeout = setTimeout(() => (tip.style.opacity = 0), delay)
  }

  function select(mode) {
    cfg.mode = mode === '3d' ? '3d' : '2d'
    modes.forEach((b) => {
      const selected = b.dataset.mode === cfg.mode
      b.classList.toggle('on', selected)
      b.setAttribute('aria-pressed', selected)
    })
  }
  select(cfg.mode)
  modes.forEach(
    (b) =>
      (b.onclick = () => {
        select(b.dataset.mode)
        saveCfg()
      }),
  )
  for (const [id, key] of Object.entries({
    cameraBtn: 'dockCamera',
    pauseBtn: 'dockPause',
    exitBtn: 'dockToSetup',
    rstBtn: 'dockAgain',
    anchorBtn: 'dockAnchor',
    linesBtn: 'dockLines',
  }))
    el(id).setAttribute('aria-label', T(key))

  el('thrL').setAttribute('aria-label', T('dockThrusterLbl') + ' ◀')
  el('thrR').setAttribute('aria-label', T('dockThrusterLbl') + ' ▶')

  function controls() {
    wrap.classList.toggle('spatial', spatial)
    el('modeBtn').disabled = loading
    el('modeBtn').textContent = spatial ? '2D' : '3D'
    el('courseChip').classList.toggle('hidden', !spatial)
    el('helmTools').classList.toggle(
      'hidden',
      !sim || !lines || (!spatial && !sim.lines.some(Boolean)),
    )
    for (const [id, k] of [
      ['anchorBtn', 2],
      ['linesBtn', 0],
    ]) {
      const on = !!sim?.lines[k]
      el(id).classList.toggle('secured', on)
      el(id).setAttribute('aria-pressed', on)
    }
    marker.hidden = true
    el('approach').hidden = true
    view?.invalidate()
  }
  function failed(error) {
    console.warn('3D view unavailable', error)
    request++
    view?.dispose()
    view = null
    spatial = loading = false
    select('2d')
    saveCfg()
    controls()
    notice('dockUnavailable')
  }
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault()
    if (view) failed('WebGL context lost')
  })
  async function change(on) {
    view?.cancelGesture()
    const token = ++request
    if (on && !view) {
      loading = true
      controls()
      notice('dockLoading', 0)
      try {
        const [scene, ropes] = await Promise.all([
          import('./scene.js?v=2'),
          import('./lines.js'),
        ])
        if (token !== request) return
        marker.dataset.unit = T('dockMeter')
        view = scene.createView(canvas, marker, sim, cfg, hullPoly(sim.hull))
        lines = ropes
      } catch (error) {
        if (token === request) failed(error)
        return
      }
    }
    spatial = on
    loading = false
    lastTs = 0
    controls()
    if (spatial) notice(sim.sc.zone ? 'dockViewTip' : 'dockS4D')
    else notice('dockPlan', 1000)
  }
  el('modeBtn').onclick = () => change(!spatial)
  el('cameraBtn').onclick = () => {
    if (!view) return
    camera = (camera + 1) % 3
    view.setCamera(camera)
    notice(['dockView', 'dockChase', 'dockCockpit'][camera], 1200)
  }
  function toggle(anchor) {
    if (!sim || !lines || sim.done) return
    const warn = lines.toggle(sim, anchor)
    notice(
      warn ||
        (anchor
          ? sim.lines[2]
            ? 'dockDropped'
            : 'dockRaised'
          : sim.lines[0]
            ? 'dockFast'
            : 'dockCastOff'),
      1600,
    )
    controls()
  }
  el('anchorBtn').onclick = () => toggle(true)
  el('linesBtn').onclick = () => toggle(false)

  function pause(on) {
    view?.cancelGesture()
    paused = on
    if (sim) {
      sim.thrusterDir = 0
      sim.keyDiff = 0
    }
    lastTs = 0
    el('pauseLayer').classList.toggle('hidden', !paused)
  }
  el('pauseBtn').onclick = () => pause(true)
  el('resumeBtn').onclick = () => pause(false)
  el('pauseSetup').onclick = toSetup
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && sim && !sim.done) pause(true)
  })
  window.__navBack = () => {
    if (!sim) return false
    if (paused) pause(false)
    else toSetup()
    return true
  }
  function reset() {
    controls()
    view?.setCamera(0)
    camera = 0
    pause(false)
  }
  function begin() {
    wrap.classList.toggle('twin', sim.hull.twin)
    reset()
    if (cfg.mode === '3d') change(true)
  }
  function end() {
    request++
    view?.dispose()
    view = null
    lines = null
    spatial = loading = false
    pause(false)
    controls()
  }

  function showApproach(s) {
    const panel = el('approach')
    const goal = s.sc.zone?.ghost
    const a = s.approach
    panel.hidden =
      !a ||
      !Number.isFinite(a.gap) ||
      s.done ||
      !goal ||
      Math.hypot(s.x - goal.x, s.y - goal.y) > 1.5 * s.hull.L
    if (panel.hidden) return
    const gap = T('dockQuay') + ' ' + a.gap.toFixed(1) + ' ' + T('dockMeter')
    let hint
    if (!a.headOk)
      hint = T('dockDeviation') + ' ' + Math.round(a.error / DEG) + '°'
    else if (!a.inside) hint = T('dockAlign')
    else if (!a.reachOk) hint = T('dockCloser')
    else if (!a.slow) hint = T('dockStopMotion')
    else hint = T('dockHold')
    if (el('gap').textContent !== gap) el('gap').textContent = gap
    if (el('approachHint').textContent !== hint)
      el('approachHint').textContent = hint
    el('holdBar').style.transform = 'scaleX(' + s.zoneHold / HOLD_SECONDS + ')'
  }
  function render(s, dt) {
    if (!spatial) return false
    try {
      view.render(s, dt)
      showApproach(s)
      const heading = ((Math.round(s.psi / DEG + 90) % 360) + 360) % 360
      el('course').textContent = String(heading).padStart(3, '0') + '°'
      // The 2D canvas doubles as the weather layer, never as the 3D surface.
      cx2.clearRect(0, 0, cv.width, cv.height)
      const tint = { night: 'rgba(3,13,39,.63)', dusk: 'rgba(157,74,63,.23)' }[
        cfg.tod
      ]
      if (tint) {
        cx2.fillStyle = tint
        cx2.fillRect(0, 0, cv.width, cv.height)
      }
      if (cfg.wx === 'rain') drawRain(cx2, s, cv.width, cv.height)
      return true
    } catch (error) {
      failed(error)
      return false
    }
  }
  function drawLines(ctx, s) {
    ctx.save()
    ctx.strokeStyle = '#ffcf70'
    ctx.lineWidth = 2 * dpr
    s.lines.forEach((line) => {
      if (!line) return
      const a = lines.attachment(s, line)
      ctx.beginPath()
      ctx.moveTo(...W2S(a.x, a.y))
      ctx.lineTo(...W2S(line.x, line.y))
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(...W2S(line.x, line.y), 4 * dpr, 0, 2 * Math.PI)
      ctx.stroke()
    })
    ctx.restore()
  }
  return {
    begin,
    end,
    reset,
    notice,
    render,
    drawLines,
    blocked: () => paused || loading,
    bearing: () => (spatial ? view.bearing() : 0),
    loads: (s) => lines.loads(s),
  }
})()
