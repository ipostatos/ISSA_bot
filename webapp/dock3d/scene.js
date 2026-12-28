import { finishes } from './finish.js?v=1'
import { attachment, force } from './lines.js'
import * as T from '../vendor/three/three.module.min.js'
import { vessel } from './model.js?v=4'
import { harbor } from './harbor.js?v=4'
import { sea, atmosphere } from './sea.js?v=4'
import { conditions, sampleWaves } from './dynamics.js'

const { clamp } = T.MathUtils
const up = new T.Vector3(0, 1, 0)

function target(zone, poly, accent) {
  const group = new T.Group()
  if (!zone) return group
  const { x, y, w, h, ghost } = zone
  const fill = new T.Mesh(
    new T.PlaneGeometry(w, h, Math.ceil(w * 2), Math.ceil(h * 2)),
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
    const vertices = []
    points.forEach(([x, y], i) => {
      const [a, b] = points[(i + 1) % points.length]
      const count = Math.ceil(Math.hypot(a - x, b - y) * 2)
      for (let j = 0; j < count; j++)
        vertices.push(
          new T.Vector3(
            x + ((a - x) * j) / count,
            0.074,
            y + ((b - y) * j) / count,
          ),
        )
    })
    vertices.push(vertices[0])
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

// Signed bearing of the observer relative to the bow, positive to starboard.
// These vessels manoeuvre under power. A quay line takes precedence over anchor.
export function lightSectors(bearing, lines) {
  const moored = Boolean(lines[0] || lines[1])
  const running = !moored && !lines[2]
  const angle = Math.atan2(Math.sin(bearing), Math.cos(bearing))
  const forward = Math.abs(angle) <= Math.PI * 0.625
  return {
    port: running && forward && angle <= 1e-8,
    starboard: running && forward && angle >= -1e-8,
    mast: running && forward,
    stern: running && !forward,
    anchor: !moored && Boolean(lines[2]),
  }
}

function navigationLights(boat, hull) {
  const { B, L, twin, vector } = hull
  const deck = twin ? 1.96 : vector ? 1.59 : 1.85
  const pole = twin ? -0.88 : vector ? -0.087 : (-0.65 * L) / 11.9
  const height = twin ? 15.1 : vector ? 3.17 : 14.85
  const starboard = B / 2 - 0.16
  const geometry = new T.SphereGeometry(0.084, 8, 6)
  function lens(x, y, z, color = 0xfff9d1) {
    const mesh = new T.Mesh(geometry, new T.MeshBasicMaterial({ color }))
    mesh.position.set(x, y, z)
    boat.add(mesh)
    return mesh
  }
  if (vector) {
    const support = new T.Mesh(
      new T.CylinderGeometry(0.019, 0.023, 0.96, 6),
      new T.MeshPhongMaterial({ color: 0xbec5ce }),
    )
    support.position.set(-1.04, 2.66, pole)
    boat.add(support)
  }
  const port = lens(-starboard, deck, -0.2 * L, 0xff4036)
  const green = lens(starboard, deck, -0.2 * L, 0x20ff82)
  const top = lens(vector ? -1.04 : 0, height, pole)
  const mast = !vector && lens(0, 5.45, pole - 0.153)
  const stern =
    !vector &&
    lens(twin ? 2.56 : 1.04, twin ? 1.94 : 1.83, twin ? 4.9 : L * 0.47)
  return (angle, lines, cockpit) => {
    const lit = lightSectors(angle, lines)
    port.visible = !cockpit && lit.port
    green.visible = !cockpit && lit.starboard
    // The small launch carries one all-round white light instead of two whites.
    top.visible =
      !cockpit && (lit.anchor || (vector && (lit.stern || lit.mast)))
    if (mast) mast.visible = !cockpit && lit.mast
    if (stern) stern.visible = !cockpit && lit.stern
  }
}

// Reduce pixel cost only after sustained slow frames. Require several
// smooth seconds before increasing it again, so a single spike or background
// resume doesn't repeatedly resize the drawing buffer.
export function resolutionScale() {
  const scales = [1, 0.84, 0.7]
  let level = 0,
    elapsed = 0,
    frames = 0,
    smooth = 0
  return function sample(dt) {
    if (dt <= 0) {
      elapsed = frames = smooth = 0
      return scales[level]
    }
    elapsed += dt
    frames++
    if (elapsed >= 1) {
      const fps = frames / elapsed
      smooth = fps >= 48 ? smooth + 1 : 0
      if (fps < 27 && level < scales.length - 1) level++
      if (smooth >= 5 && level > 0) {
        level--
        smooth = 0
      }
      elapsed = frames = 0
    }
    return scales[level]
  }
}

export function createView(canvas, marker, sim, cfg, poly) {
  const eco = cfg.graphics === 'eco'
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: !eco,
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
  camera.layers.enable(1) // Rain is visible only to the player.
  const { hull, sc } = sim,
    quay = sc.walls.find((w) => w.quay)
  const sky = atmosphere(cfg)
  const { night, dusk, fog } = sky
  scene.fog = fog
    ? new T.Fog(sky.horizon, 1, 30)
    : new T.FogExp2(sky.horizon, cfg.wx === 'rain' ? 0.009 : 0.0045)
  const sun = new T.DirectionalLight(sky.key, sky.intensity)
  const sunOffset = sky.light.clone().multiplyScalar(44)
  renderer.shadowMap.enabled = !fog && !eco
  renderer.shadowMap.type = T.PCFSoftShadowMap
  renderer.shadowMap.autoUpdate = false
  sun.castShadow = true
  sun.shadow.mapSize.setScalar(soft ? 768 : 1024)
  Object.assign(sun.shadow.camera, {
    left: -14,
    right: 14,
    bottom: -14,
    top: 14,
    near: 1,
    far: 90,
  })
  sun.shadow.camera.updateProjectionMatrix()
  sun.position.copy(sunOffset)
  sun.shadow.normalBias = 0.05
  sun.shadow.bias = -0.00058
  scene.add(
    new T.HemisphereLight(
      sky.ambient,
      sky.bounce,
      night ? 1.02 : dusk ? 1.22 : 1.45,
    ),
    sun,
    sun.target,
  )
  const world = harbor(sc, night || dusk, eco)
  const neighbours = world.children.filter((obj) => obj.userData.mooring)
  const pose = {}
  const css = getComputedStyle(document.documentElement)
  const { boat, crew, station, updateHelm, updateFenders, updateFlag } = vessel(
    hull,
    new T.Color(css.getPropertyValue('--accent').trim()).getHex(),
  )
  const lights =
    night || dusk || fog || cfg.wx === 'rain'
      ? navigationLights(boat, hull)
      : null
  const goal = target(sc.zone, poly, css.getPropertyValue('--ok').trim())
  scene.add(world, boat, goal)
  // Reuse a subdivided cylinder for each line. Bend it in world gravity
  // when eased, and pull it straight under load without allocating new meshes.
  const tube = new T.CylinderGeometry(0.036, 0.036, 1, 6, 8, true)
  const rest = tube.attributes.position
  const down = new T.Vector3(),
    inverse = new T.Quaternion()
  const cables = Array.from({ length: 3 }, () => {
    const cable = new T.Mesh(tube.clone(), new T.MeshBasicMaterial())
    cable.frustumCulled = false
    scene.add(cable)
    return cable
  })
  const radius = new T.LineLoop(
    new T.BufferGeometry().setFromPoints(
      new T.EllipseCurve(0, 0, 1, 1).getPoints(96),
    ),
    new T.LineDashedMaterial({
      color: 0xffcf70,
      dashSize: 0.12,
      gapSize: 0.076,
    }),
  )
  radius.rotation.x = -Math.PI / 2
  radius.computeLineDistances()
  goal.add(radius)
  const reflect = sea(
    scene,
    renderer,
    soft,
    sky,
    (cfg.windDir * Math.PI) / 180,
    eco,
    goal,
  )
  const releaseFinish = finishes(
    scene,
    renderer,
    boat,
    sky,
    station,
    hull,
    reflect,
    eco,
  )
  const focus = sc.zone?.ghost || {
    x: quay.x + quay.w / 2,
    y: quay.y + quay.h / 2,
  }
  // The overview keeps the berth ahead even when approaching stern first.
  // Heading is clockwise from east in the simulator, clockwise from north here.
  const approach = Math.atan2(sc.start.x - focus.x, sc.start.y - focus.y)
  const p = new T.Vector3()
  const scaleForFrame = resolutionScale()
  let idleTime = 0,
    finished = false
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
    if (pinch)
      zoom = clamp((zoom * before) / span(), mode < 2 ? 0.18 : 0.64, 1.65)
    dirty = true
  }
  canvas.onlostpointercapture = (e) => fingers.delete(e.pointerId)
  canvas.onwheel = (e) => {
    zoom = clamp(zoom + e.deltaY * 0.001, mode < 2 ? 0.18 : 0.64, 1.65)
    dirty = true
  }
  function render(s, dt, showRadius) {
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    if (!w || !h) return
    // A new camera can inherit an already correctly sized drawing buffer.
    camera.aspect = w / h
    const portrait = w < h
    const scale = soft ? 1 : scaleForFrame(s.started && !s.done ? dt : 0)
    const ratio =
      scale *
      Math.min(
        soft || eco ? 1 : 1.6,
        devicePixelRatio,
        Math.sqrt(
          (soft && s.started ? 310000 : eco ? 520000 : 1600000) / (w * h),
        ),
      )
    if (
      canvas.width !== Math.floor(w * ratio) ||
      canvas.height !== Math.floor(h * ratio)
    ) {
      renderer.setSize(Math.floor(w * ratio), Math.floor(h * ratio), false)
      dirty = true
    }
    // Let the water move at 24 Hz while waiting for the first helm input.
    // Gestures and resizes always render immediately. Freeze the result.
    elapsed += dt
    idleTime += dt
    if (!dirty && s.done && finished) return
    if (!dirty && !s.started && (soft || idleTime < 1 / 24)) return
    const idleTimeBeforeRender = idleTime
    idleTime = 0
    finished = s.done
    frames++
    const heading = s.psi + Math.PI / 2
    const aft = mode === 3
    const onboard = mode === 2 || aft
    crew.visible = !onboard
    const m = s.motion
    if (!s.started) {
      m.clock += idleTimeBeforeRender
      sampleWaves(m, s)
    }
    for (const guest of neighbours) {
      sampleWaves(m, guest.userData.mooring, pose)
      guest.position.y = pose.heave
      guest.rotation.set(pose.pitch, guest.rotation.y, pose.roll, 'YXZ')
    }
    boat.position.set(s.x, m.heave, s.y)
    boat.rotation.set(m.pitch, -heading, m.roll + m.heel - s.r * 0.085, 'YXZ')
    updateFenders(m.fenders)
    updateFlag?.(s)
    updateHelm(s, mode === 2 || (!onboard && zoom < 0.66))
    cables.forEach((cable, i) => {
      const line = s.lines[i]
      cable.visible = !!line
      if (!line) return
      const a = attachment(s, line)
      const anchor = i === 2
      const gap = Math.hypot(line.x - a.x, line.y - a.y)
      const sag = anchor
        ? 0
        : Math.min(
            0.69,
            0.43 * Math.sqrt(Math.max(0, line.slack ** 2 - gap ** 2)),
          )
      cable.material.color.setHex(
        force(s, line).tension >= 50 ? 0xffa442 : 0xffe6a5,
      )
      cable.position
        .set(line.v, hull.twin ? 1.35 : 1.12, -line.u)
        .applyQuaternion(boat.quaternion)
        .add(boat.position)
      p.set(line.x, anchor ? -0.02 : 1, line.y).sub(cable.position)
      // Only show the emerging part of the rode above the water.
      if (anchor) {
        p.x *= 0.2
        p.z *= 0.2
      }
      cable.position.addScaledVector(p, 0.5)
      const length = p.length()
      cable.quaternion.setFromUnitVectors(up, p.normalize())
      down
        .set(0, -sag, 0)
        .applyQuaternion(inverse.copy(cable.quaternion).invert())
      const vertices = cable.geometry.attributes.position
      for (let j = 0; j < vertices.count; j++) {
        const t = rest.getY(j),
          curve = 1 - 4 * t * t
        vertices.setXYZ(
          j,
          rest.getX(j) + curve * down.x,
          t * length + curve * down.y,
          rest.getZ(j) + curve * down.z,
        )
      }
      vertices.needsUpdate = true
    })
    const anchorLine = s.lines[2]
    radius.visible = !!anchorLine && showRadius
    if (radius.visible) {
      radius.position.set(anchorLine.x, 0.085, anchorLine.y)
      radius.scale.setScalar(anchorLine.slack)
    }
    sun.position.set(s.x, 0, s.y).add(sunOffset)
    sun.target.position.set(s.x, 0, s.y)
    const orbit = (mode === 0 ? approach : -heading) + pan + (aft ? Math.PI : 0)
    // Cockpit view is inside the light sectors. Do not shine them at the helm.
    lights?.(Math.PI - orbit - heading, s.lines, onboard)
    camera.fov = onboard
      ? clamp((aft ? 86 : portrait ? 84 : 72) * zoom, 45, 102)
      : portrait
        ? 55
        : 49
    camera.updateProjectionMatrix()
    if (onboard) {
      // Keep the wheel and the horizon visible together.
      const offset = aft ? (hull.twin || hull.vector ? 0 : -0.8) : station.x
      camera.position
        .set(
          offset,
          aft
            ? hull.twin
              ? 3.29
              : hull.vector
                ? 2.54
                : 2.8
            : station.deck + 1.6,
          aft
            ? crew.position.z + 0.2
            : station.z +
                (hull.vector ? 0.84 : hull.twin ? 1.06 : 1.17) -
                (portrait ? 0 : 0.14),
        )
        .applyQuaternion(boat.quaternion)
        .add(boat.position)
      camera.rotation.set(
        clamp(
          (aft ? -0.48 : portrait ? -0.29 : -0.32) -
            tilt +
            0.48 * boat.rotation.x * Math.cos(orbit + heading),
          -1.54,
          0.19,
        ),
        orbit,
        0.5 * boat.rotation.z * Math.cos(orbit + heading),
        'YXZ',
      )
    } else {
      const elevation = clamp((portrait ? 0.345 : 0.32) + tilt, 0.112, 1.54)
      const radiusAtZoom =
        (portrait ? Math.max(23, ((mode === 0 ? 12.4 : 10) * h) / w) : 18) *
        zoom *
        (hull.twin ? 1.19 : hull.vector ? 0.78 : 1)
      // At close range orbit the skipper, instead of diving into the cabin.
      const close = 1 - T.MathUtils.smoothstep(zoom, 0.18, 0.66)
      const d = T.MathUtils.lerp(radiusAtZoom, portrait ? 2.45 : 2.1, close)
      p.set(station.x, station.deck + 1.1, station.z + 0.32)
        .applyQuaternion(boat.quaternion)
        .add(boat.position)
      camera.position.set(
        T.MathUtils.lerp(s.x, p.x, close) +
          d * Math.cos(elevation) * Math.sin(orbit),
        d * Math.sin(elevation) + T.MathUtils.lerp(0.9, p.y, close),
        T.MathUtils.lerp(s.y, p.z, close) +
          d * Math.cos(elevation) * Math.cos(orbit),
      )
      camera.rotation.set(
        -elevation + (portrait ? (h < 690 ? -0.03 : 0.009) : 0.012),
        orbit,
        0,
        'YXZ',
      )
    }
    if (fog) {
      // Moving the camera backwards should not move the fog onto our own deck.
      scene.fog.near = onboard ? 3 : camera.position.distanceTo(boat.position)
      scene.fog.far = scene.fog.near + 27
    }
    camera.updateMatrixWorld()
    const distance = Math.hypot(s.x - focus.x, s.y - focus.y)
    p.set(focus.x, 1.45, focus.y).project(camera)
    const hidden =
      !sc.zone ||
      distance < 6 ||
      p.z > 1 ||
      p.z < -1 ||
      Math.abs(p.x) > 1 ||
      Math.abs(p.y) > 1
    if (marker.hidden !== hidden) marker.hidden = hidden
    if (!hidden) {
      marker.style.left = clamp((p.x * 0.5 + 0.5) * w, 40, w - 40) + 'px'
      marker.style.top =
        clamp((0.5 - p.y * 0.5) * h, portrait ? 141 : 85, h - 80) + 'px'
      const label = distance.toFixed(distance < 10 ? 1 : 0) + ' ' + TUnit
      if (marker.textContent !== label) marker.textContent = label
    }
    renderer.shadowMap.needsUpdate =
      dirty || frames % (soft || scale < 0.8 ? 8 : scale < 1 ? 4 : 2) === 0
    reflect(
      camera,
      { time: elapsed, sim: s, angle: heading, quay },
      goal,
      dirty || frames % (soft || scale < 0.8 ? 5 : scale < 1 ? 3 : 2) === 0,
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
      if (obj.isInstancedMesh) obj.dispose()
      obj.geometry?.dispose()
      obj.material?.map?.dispose()
      obj.material?.dispose()
    })
    sun.shadow.dispose()
    releaseFinish()
    reflect.dispose()
    renderer.resetState()
    // WebGLRenderer reuses this canvas context when the next vessel is chosen.
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    renderer.dispose()
  }
  return {
    render,
    conditions,
    dispose,
    setCamera,
    cancelGesture: () => fingers.clear(),
    bearing: () => (-camera.rotation.y * 180) / Math.PI,
    invalidate() {
      dirty = true
    },
  }
}
