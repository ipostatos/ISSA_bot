import { attachment } from './lines.js'
import * as T from '../vendor/three/three.module.min.js'
import { vessel } from './model.js'
import { harbor } from './harbor.js'
import { sea } from './sea.js'

const { clamp } = T.MathUtils
const up = new T.Vector3(0, 1, 0)

function target(zone, poly, accent) {
  const group = new T.Group()
  if (!zone) return group
  const { x, y, w, h, ghost } = zone
  const fill = new T.Mesh(
    new T.PlaneGeometry(w, h),
    new T.MeshBasicMaterial({
      color: accent,
      transparent: true,
      opacity: 0.46,
      depthWrite: false,
    }),
  )
  fill.rotation.x = -Math.PI / 2
  fill.position.set(x + w / 2, 0.045, y + h / 2)
  group.add(fill)
  function outline(points) {
    const vertices = points
      .concat([points[0]])
      .map(([x, y]) => new T.Vector3(x, 0.074, y))
    const line = new T.Line(
      new T.BufferGeometry().setFromPoints(vertices),
      new T.LineDashedMaterial({
        color: 0xe9fff4,
        dashSize: 0.66,
        gapSize: 0.32,
      }),
    )
    line.computeLineDistances()
    group.add(line)
  }
  outline([
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ])
  const c = Math.cos(ghost.psi),
    s = Math.sin(ghost.psi)
  outline(
    poly.map(([u, v]) => [ghost.x + u * c - v * s, ghost.y + u * s + v * c]),
  )
  return group
}

export function createView(canvas, marker, sim, cfg, poly) {
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
  })
  const gl = renderer.getContext(),
    debug = gl.getExtension('WEBGL_debug_renderer_info')
  const soft =
    debug &&
    /swiftshader|llvmpipe|software/i.test(
      gl.getParameter(debug.UNMASKED_RENDERER_WEBGL),
    )
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(54, 1, 0.08, 800)
  const { hull, sc } = sim,
    quay = sc.walls.find((w) => w.quay)
  const night = cfg.tod === 'night',
    dusk = cfg.tod === 'dusk',
    fog = cfg.wx === 'fog'
  const tint = night ? 0x193449 : dusk ? 0xe9b28d : 0xc4e0ea
  scene.fog = new T.FogExp2(tint, fog ? 0.033 : 0.0055)
  const sun = new T.DirectionalLight(
    dusk ? 0xffbc8a : 0xfff1de,
    night ? 0.34 : dusk ? 1.7 : 2.16,
  )
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFSoftShadowMap
  renderer.shadowMap.autoUpdate = false
  sun.castShadow = true
  sun.shadow.mapSize.setScalar(soft ? 768 : 1024)
  Object.assign(sun.shadow.camera, {
    left: -21,
    right: 21,
    bottom: -21,
    top: 21,
    near: 1,
    far: 90,
  })
  sun.shadow.normalBias = 0.034
  sun.shadow.bias = -0.0003
  scene.add(
    new T.HemisphereLight(0xe4f0ff, 0xa0b9cc, night ? 0.85 : 1.75),
    sun,
    sun.target,
  )
  const world = harbor(sc, night || dusk)
  const css = getComputedStyle(document.documentElement)
  const { boat, crew, wheels } = vessel(
    hull,
    new T.Color(css.getPropertyValue('--accent').trim()).getHex(),
  )
  // Small self-lit lenses mounted at the rails. Keep the 2D red/green convention.
  if (night || dusk) {
    const deck = hull.twin ? 1.96 : hull.vector ? 1.56 : 1.76
    for (const side of [-1, 1]) {
      const lamp = new T.Mesh(
        new T.SphereGeometry(0.085, 8, 6),
        new T.MeshBasicMaterial({ color: side > 0 ? 0x20ff82 : 0xff4036 }),
      )
      lamp.position.set(side * (hull.B / 2 - 0.16), deck, -0.2 * hull.L)
      boat.add(lamp)
    }
    const stern = new T.Mesh(
      new T.SphereGeometry(0.08, 8, 6),
      new T.MeshBasicMaterial({ color: 0xfff9d1 }),
    )
    stern.position.set(0, hull.twin ? 1.32 : 1.08, hull.L * 0.48)
    boat.add(stern)
  }
  const goal = target(sc.zone, poly, css.getPropertyValue('--ok').trim())
  scene.add(world, boat, goal)
  const reflect = sea(scene, renderer, soft)
  const cables = Array.from({ length: 3 }, () => {
    const cable = new T.Mesh(
      new T.CylinderGeometry(0.038, 0.038, 1, 6),
      new T.MeshBasicMaterial({ color: 0xf9cb75 }),
    )
    scene.add(cable)
    return cable
  })
  const focus = sc.zone?.ghost || {
    x: quay.x + quay.w / 2,
    y: quay.y + quay.h / 2,
  }
  // The overview keeps the berth ahead even when approaching stern first.
  // Heading is clockwise from east in the simulator, clockwise from north here.
  const approach = Math.atan2(sc.start.x - focus.x, sc.start.y - focus.y)
  const p = new T.Vector3()
  let mode = 0,
    pan = 0,
    tilt = 0,
    zoom = 1,
    dirty = true,
    frames = 0,
    elapsed = 0
  function setCamera(index) {
    fingers.clear()
    mode = index
    pan = 0
    tilt = 0
    zoom = 1
    dirty = true
  }
  // Only track contacts that start on the water, never the helm or throttles.
  const fingers = new Map()
  function span() {
    const [a, b] = fingers.values()
    return Math.max(12, Math.hypot(a.x - b.x, a.y - b.y))
  }
  canvas.onpointerdown = (e) => {
    if (fingers.size >= 2) return
    canvas.setPointerCapture(e.pointerId)
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
  }
  canvas.onpointermove = (e) => {
    const point = fingers.get(e.pointerId)
    if (!point) return
    const pinch = fingers.size === 2
    const before = pinch && span()
    if (!pinch) {
      pan -= (e.clientX - point.x) * 0.008
      tilt = clamp(tilt + (e.clientY - point.y) * 0.006, -0.28, 1.26)
    }
    point.x = e.clientX
    point.y = e.clientY
    if (pinch) zoom = clamp((zoom * before) / span(), 0.64, 1.65)
    dirty = true
  }
  canvas.onlostpointercapture = (e) => fingers.delete(e.pointerId)
  canvas.onwheel = (e) => {
    zoom = clamp(zoom + e.deltaY * 0.001, 0.64, 1.65)
    dirty = true
  }
  function render(s, dt) {
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    const portrait = w < h
    const ratio = Math.min(
      soft ? 1 : 1.6,
      devicePixelRatio,
      Math.sqrt((soft && s.started ? 310000 : 1600000) / (w * h)),
    )
    if (
      canvas.width !== Math.floor(w * ratio) ||
      canvas.height !== Math.floor(h * ratio)
    ) {
      renderer.setSize(Math.floor(w * ratio), Math.floor(h * ratio), false)
      camera.aspect = w / h
      dirty = true
    }
    if (soft && !dirty && (!s.started || s.done)) return
    frames++
    elapsed += dt
    const heading = s.psi + Math.PI / 2
    crew.visible = mode !== 2
    boat.position.set(s.x, Math.sin(elapsed * 1.6) * 0.035, s.y)
    boat.rotation.set(
      Math.sin(elapsed) * 0.006,
      -heading,
      Math.cos(elapsed * 1.35) * 0.012 - s.r * 0.085,
      'YXZ',
    )
    wheels.forEach((w) => (w.rotation.z = -s.rud * 7))
    cables.forEach((cable, i) => {
      const line = s.lines[i]
      cable.visible = !!line
      if (!line) return
      const a = attachment(s, line)
      cable.position.set(a.x, hull.twin ? 1.35 : 1.12, a.y)
      p.set(line.x, i === 2 ? -4 : 1, line.y).sub(cable.position)
      cable.position.addScaledVector(p, 0.5)
      cable.scale.y = p.length()
      cable.quaternion.setFromUnitVectors(up, p.normalize())
    })
    sun.position.set(s.x + 20, 34, s.y - 17)
    sun.target.position.set(s.x, 0, s.y)
    const orbit = (mode === 0 ? approach : -heading) + pan
    camera.fov = mode === 2 ? clamp(76 * zoom, 45, 98) : portrait ? 55 : 49
    camera.updateProjectionMatrix()
    if (mode === 2) {
      camera.position
        .set(
          crew.position.x,
          hull.twin ? 3.29 : hull.vector ? 2.54 : 2.8,
          crew.position.z,
        )
        .applyAxisAngle(up, -heading)
        .add(boat.position)
      camera.rotation.set(-0.19 - tilt, orbit, 0, 'YXZ')
    } else {
      const elevation = clamp((portrait ? 0.345 : 0.32) + tilt, 0.112, 1.54)
      const d =
        (portrait ? Math.max(23, ((mode === 0 ? 12.4 : 10) * h) / w) : 18) *
        zoom *
        (hull.twin ? 1.19 : hull.vector ? 0.78 : 1)
      camera.position.set(
        s.x + d * Math.cos(elevation) * Math.sin(orbit),
        d * Math.sin(elevation) + 0.9,
        s.y + d * Math.cos(elevation) * Math.cos(orbit),
      )
      camera.rotation.set(
        -elevation + (portrait ? (h < 690 ? -0.03 : 0.009) : 0.012),
        orbit,
        0,
        'YXZ',
      )
    }
    camera.updateMatrixWorld()
    const distance = Math.hypot(s.x - focus.x, s.y - focus.y)
    p.set(focus.x, 1.45, focus.y).project(camera)
    marker.hidden =
      !sc.zone ||
      distance < 6 ||
      p.z > 1 ||
      p.z < -1 ||
      Math.abs(p.x) > 1 ||
      Math.abs(p.y) > 1
    marker.style.left = clamp((p.x * 0.5 + 0.5) * w, 40, w - 40) + 'px'
    marker.style.top =
      clamp((0.5 - p.y * 0.5) * h, portrait ? 141 : 85, h - 80) + 'px'
    marker.textContent = distance.toFixed(distance < 10 ? 1 : 0) + ' ' + TUnit
    renderer.shadowMap.needsUpdate = dirty || frames % (soft ? 8 : 2) === 0
    reflect(
      camera,
      {
        time: elapsed,
        wind: s.wSpdNow,
        u: s.u,
        x: s.x,
        z: s.y,
        angle: heading,
        quay,
        hull,
      },
      goal,
      dirty || frames % (soft ? 5 : 2) === 0,
    )
    renderer.render(scene, camera)
    dirty = false
  }
  const TUnit = marker.dataset.unit
  function dispose() {
    canvas.onpointerdown =
      canvas.onpointermove =
      canvas.onlostpointercapture =
      canvas.onwheel =
        null
    scene.traverse((obj) => {
      obj.geometry?.dispose()
      obj.material?.map?.dispose()
      obj.material?.dispose()
    })
    sun.shadow.dispose()
    reflect.dispose()
    renderer.resetState()
    // WebGLRenderer reuses this canvas context when the next vessel is chosen.
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    renderer.dispose()
  }
  return {
    render,
    dispose,
    setCamera,
    cancelGesture: () => fingers.clear(),
    bearing: () => (-camera.rotation.y * 180) / Math.PI,
    invalidate() {
      dirty = true
    },
  }
}
