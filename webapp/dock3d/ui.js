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
    loading = false,
    contextLost = false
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
    el('spatialSetup').hidden = cfg.mode !== '3d'
    el('viewTips').hidden = cfg.mode !== '3d'
    modes.forEach((b) => {
      const selected = b.dataset.mode === cfg.mode
      b.classList.toggle('on', selected)
      b.setAttribute('aria-pressed', selected)
    })
  }
  wireChips('fenderChips', 'fenders', 'fenders')
  wireChips('graphicsChips', 'graphics', 'graphics')
  const wave = el('waveHeight'),
    gust = el('gustPct'),
    from = el('waveDir')
  for (const [name, degrees] of DIRS)
    from.add(new Option(name, String(degrees)))
  from.value = String(cfg.waveDir)
  wave.value = Math.round(cfg.waveHeight * 100)
  gust.value = cfg.gustPct
  function readConditions() {
    cfg.waveDir = from.value === 'wind' ? 'wind' : Number(from.value)
    cfg.waveHeight = Number(wave.value) / 100
    cfg.gustPct = Number(gust.value)
    const value = cfg.waveHeight.toFixed(2)
    const label =
      cfg.waveHeight < 0
        ? T('dockAuto')
        : (I18N.lang === 'en' ? value : value.replace('.', ',')) +
          ' ' +
          T('dockMeter')
    el('waveValue').textContent = label
    wave.setAttribute('aria-valuetext', label)
    el('gustValue').textContent = '±' + cfg.gustPct + '%'
  }
  readConditions()
  wave.oninput =
    gust.oninput =
    from.onchange =
      () => {
        readConditions()
        saveCfg()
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
    if (spatial) cx2.clearRect(0, 0, cv.width, cv.height)
    el('modeBtn').disabled = loading || contextLost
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
      const on = !!(sim && lines && lines.secured(sim, k === 2))
      el(id).classList.toggle('secured', on)
      el(id).setAttribute('aria-pressed', on)
    }
    marker.hidden = true
    el('approach').hidden = true
    view?.invalidate()
  }
  function failed(error) {
    cancelHelmGestures()
    closeRig()
    console.warn('3D view unavailable', error)
    request++
    view?.dispose()
    view = null
    camera = 0
    spatial = loading = false
    select('2d')
    saveCfg()
    controls()
    notice('dockUnavailable')
  }
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault()
    contextLost = true
    if (view || loading) failed('WebGL context lost')
    else controls()
  })
  canvas.addEventListener('webglcontextrestored', () => {
    contextLost = false
    controls()
  })
  async function change(on) {
    cancelHelmGestures()
    closeRig()
    view?.cancelGesture()
    if (on && contextLost) {
      notice('dockUnavailable')
      return
    }
    const token = ++request
    if (on && !view) {
      loading = true
      controls()
      notice('dockLoading', 0)
      try {
        const [scene, ropes] = await Promise.all([
          import('./scene.js?v=6'),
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
    if (on) sim.motion ??= view.conditions(sim, cfg)
    spatial = on
    loading = false
    lastTs = 0
    controls()
    if (spatial) notice(sim.sc.zone ? 'dockViewTip' : 'dockS4D')
    else notice('dockPlan', 1000)
  }
  el('modeBtn').onclick = () => change(!spatial)
  const cameras = ['dockView', 'dockChase', 'dockCockpit', 'dockAftView']
  el('cameraBtn').onclick = () => {
    if (!view) return
    closeRig()
    camera = (camera + 1) % cameras.length
    view.setCamera(camera)
    notice(cameras[camera], 1200)
  }
  // The first tap secures any reachable lines. Subsequent taps only open or
  // collapse the controls, so checking tension cannot accidentally cast off.
  const panel = el('rigPanel')
  let rig = null
  function closeRig() {
    panel.hidden = true
    if (rig) view?.invalidate()
    rig = null
    el('linesBtn').setAttribute('aria-expanded', 'false')
    el('anchorBtn').setAttribute('aria-expanded', 'false')
  }
  function rigButton(text, action, label = text) {
    const b = document.createElement('button')
    b.type = 'button'
    b.textContent = text
    b.setAttribute('aria-label', label)
    b.onclick = () => {
      if (sim && !sim.done && !paused && !loading && spatial && rig) action()
    }
    return b
  }
  function renderRig() {
    if (!rig) return
    for (const { i, reading, minus, plus } of rig.rows) {
      const line = sim.lines[i]
      if (!line) continue
      const kN = lines.force(sim, line).tension / 1000
      const text =
        line.slack.toFixed(i === 2 ? 2 : 1) +
        ' ' +
        T('dockMeter') +
        ' · ' +
        (kN < 0.05 ? T('dockSlack') : kN.toFixed(1) + ' ' + T('dockKNForce'))
      if (reading.textContent !== text) reading.textContent = text
      reading.classList.toggle('loaded', kN >= 0.05)
      const { min, max } = lines.limit(i)
      const atMin = line.slack <= min + 0.001
      const atMax = line.slack >= max - 0.001
      if (minus.disabled !== atMin) minus.disabled = atMin
      if (plus.disabled !== atMax) plus.disabled = atMax
    }
  }
  function openRig(anchor) {
    closeRig()
    el(anchor ? 'anchorBtn' : 'linesBtn').setAttribute('aria-expanded', 'true')
    const rows = []
    const pair = anchor ? null : lines.pair(sim)
    panel.replaceChildren()
    for (const i of anchor ? [2] : [0, 1]) {
      const row = document.createElement('div')
      const info = document.createElement('div')
      const name = T(anchor ? 'dockSwing' : lines.label(pair[i]))
      const label = document.createElement('strong')
      label.textContent = name
      const reading = document.createElement('span')
      info.append(label, reading)
      row.append(info)
      const active = !!sim.lines[i]
      const adjust = (direction) => {
        const warning = lines.adjust(sim, i, direction)
        if (warning) notice(warning, 1200)
        renderRig()
        view?.invalidate()
      }
      if (active) {
        const minus = rigButton(
          '−',
          () => adjust(-1),
          name + ' · ' + T('dockHaul'),
        )
        const plus = rigButton(
          '+',
          () => adjust(1),
          name + ' · ' + T('dockEase'),
        )
        row.append(minus, plus)
        rows.push({ i, reading, minus, plus })
      }
      const action = T(anchor ? 'dockWeigh' : active ? 'dockSlip' : 'dockBelay')
      const button = rigButton(
        action,
        () => {
          const warning = anchor
            ? lines.toggle(sim, true)
            : lines.toggleOne(sim, i)
          if (warning) {
            notice(warning, 1200)
            return
          }
          if (lines.secured(sim, anchor)) openRig(anchor)
          else {
            closeRig()
            notice(anchor ? 'dockRaised' : 'dockCastOff', 1300)
          }
          controls()
        },
        name + ' · ' + action,
      )
      button.className = active ? 'release' : 'makeFast'
      row.append(button)
      panel.append(row)
    }
    rig = { anchor, rows }
    panel.hidden = false
    view.invalidate()
    renderRig()
  }
  function toggle(anchor) {
    if (!sim || !lines || sim.done || paused || loading) return
    if (spatial && lines.secured(sim, anchor)) {
      if (rig?.anchor === anchor) closeRig()
      else openRig(anchor)
      return
    }
    const warning = lines.toggle(sim, anchor)
    if (warning) {
      notice(warning, 1600)
      return
    }
    if (spatial) {
      openRig(anchor)
      // Replace the introductory hint with the live readout.
      el('goalTip').style.opacity = 0
    } else {
      notice(
        anchor
          ? lines.secured(sim, true)
            ? 'dockDropped'
            : 'dockRaised'
          : lines.secured(sim, false)
            ? 'dockFast'
            : 'dockCastOff',
        1600,
      )
    }
    controls()
  }
  canvas.addEventListener('pointerdown', closeRig)
  el('anchorBtn').onclick = () => toggle(true)
  el('linesBtn').onclick = () => toggle(false)

  const sidePicker = el('fenderSide')
  const sideChoices = document.querySelectorAll('[data-fenders]')
  for (const button of sideChoices) {
    sidePicker.add(new Option(T(button.dataset.i18n), button.dataset.fenders))
  }
  sidePicker.onchange = () => {
    if (!paused || !spatial || !sim?.motion) return
    const ok = sim.motion.refit(sim, sidePicker.value)
    el('fenderBlocked').hidden = ok
    if (!ok) {
      sidePicker.value = cfg.fenders
      return
    }
    for (const button of sideChoices) {
      if (button.dataset.fenders === sidePicker.value) button.click()
    }
    view.invalidate()
  }
  function pause(on) {
    el('fenderPause').hidden = !spatial
    el('fenderBlocked').hidden = true
    sidePicker.value = cfg.fenders
    view?.cancelGesture()
    paused = on
    cancelHelmGestures()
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
    else if (rig) closeRig()
    else toSetup()
    return true
  }
  function reset() {
    closeRig()
    controls()
    view?.setCamera(0)
    if (view && spatial) sim.motion = view.conditions(sim, cfg)
    camera = 0
    pause(false)
  }
  function begin() {
    reset()
    if (cfg.mode === '3d') change(true)
  }
  function end() {
    closeRig()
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
    const squeeze = Math.round(s.motion.compression * 100)
    const hidden =
      s.done ||
      (!squeeze &&
        (!a ||
          !Number.isFinite(a.gap) ||
          !goal ||
          Math.hypot(s.x - goal.x, s.y - goal.y) > 1.5 * s.hull.L))
    if (panel.hidden !== hidden) panel.hidden = hidden
    if (hidden) return
    el('gap').classList.toggle('loaded', squeeze >= 50)
    const gap = squeeze
      ? T('dockCompression') + ' ' + squeeze + '%'
      : T('dockQuay') + ' ' + a.gap.toFixed(1) + ' ' + T('dockMeter')
    let hint
    if (!goal || !a) hint = T('dockFenders')
    else if (!a.headOk)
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
  function rotateNeedle(id, angle) {
    const needle = el(id)
    const next = 'rotate(' + angle.toFixed(1) + ' 12 12)'
    if (needle.getAttribute('transform') !== next)
      needle.setAttribute('transform', next)
  }
  function render(s, dt) {
    if (!spatial) return false
    try {
      view.render(s, dt, !!rig?.anchor)
      renderRig()
      showApproach(s)
      const heading = ((Math.round(s.psi / DEG + 90) % 360) + 360) % 360
      const bearing = view.bearing()
      rotateNeedle('northTick', -bearing)
      rotateNeedle('bowNeedle', heading - bearing)
      el('courseChip').classList.toggle('astern', s.u < -0.05)
      hudText('course', String(heading).padStart(3, '0') + '°')
      // The full scene has its own shower. Only the economy one, which has
      // none, borrows the 2D canvas as a weather layer.
      if (cfg.wx === 'rain' && cfg.graphics === 'eco') {
        cx2.clearRect(0, 0, cv.width, cv.height)
        drawRain(cx2, s, cv.width, cv.height, view.bearing())
      }
      return true
    } catch (error) {
      failed(error)
      return false
    }
  }
  function drawLines(ctx, s) {
    ctx.save()
    ctx.lineWidth = 2 * dpr
    s.lines.forEach((line) => {
      if (!line) return
      ctx.strokeStyle =
        lines.force(s, line).tension >= 50 ? '#ffa442' : '#ffe6a5'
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
