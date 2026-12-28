import * as T from '../vendor/three/three.module.min.js'
import { random } from './model.js?v=4'
// A periodic height field and its analytical derivatives. Integer frequencies
// keep all four edges continuous. Share CPU data across vessel changes and let
// the GPU filter distant ripples with mipmaps instead of evaluating 28 waves.
let field
export function waveField() {
  if (field) return field
  const rng = random(302),
    n = 256
  const table = new Float32Array(n)
  for (let i = 0; i < n; i++) table[i] = Math.sin((i * 2 * Math.PI) / n)
  const waves = []
  for (let i = 0; i < 28; i++) {
    const k = 5 + i * 1.19
    const a = (rng() - 0.5) * 1.95
    const x = Math.round(k * Math.sin(a)),
      y = Math.round(k * Math.cos(a))
    waves.push({
      x,
      y,
      phase: Math.floor(rng() * n),
      gain: 1 / Math.hypot(x, y),
    })
  }
  field = new Uint8ClampedArray(n * n * 4)
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      let dx = 0,
        dy = 0,
        h = 0
      for (let i = 0; i < waves.length; i++) {
        const w = waves[i],
          phase = w.x * x + w.y * y + w.phase
        const slope = table[(phase + 64) & 255] * w.gain
        h += table[phase & 255]
        dx += slope * w.x
        dy += slope * w.y
      }
      const p = (y * n + x) * 4
      field[p] = rng() * 255
      field[p + 1] = 128 + 23 * dx
      field[p + 2] = 128 + 15 * dy
      field[p + 3] = 128 + 12 * h
    }
  field = new Uint8Array(field.buffer)
  return field
}
function noise() {
  const tex = new T.DataTexture(waveField(), 256, 256)
  tex.wrapS = tex.wrapT = T.RepeatWrapping
  tex.generateMipmaps = true
  tex.minFilter = T.LinearMipmapLinearFilter
  tex.magFilter = T.LinearFilter
  tex.needsUpdate = true
  return tex
}
const vertexShader = `
varying vec3 world;
void main(){
 world=(modelMatrix*vec4(position,1.)).xyz;
 gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
}`
// Keep a fine grid in the playable 44 × 64 m basin. Stretch only the
// outermost ring to the horizon. There is no per-frame CPU vertex upload.
function surfaceGrid(eco) {
  const segments = eco ? 48 : 72
  const grid = new T.PlaneGeometry(96, 96, segments, segments)
  const pos = grid.attributes.position
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      y = pos.getY(i)
    if (Math.abs(x) === 48) pos.setX(i, Math.sign(x) * 450)
    if (Math.abs(y) === 48) pos.setY(i, Math.sign(y) * 450)
  }
  grid.rotateX(-Math.PI / 2)
  grid.translate(22, 0, 32)
  return grid
}

const swellShader = `
uniform vec4 swell[3];
vec3 surface(vec2 p) {
  vec3 displacement=vec3(0.);
  for (int i=0;i<3;i++) {
    vec4 w=swell[i];
    float phase=dot(w.xy,p)+w.w;
    displacement+=vec3(sin(phase),w.xy*cos(phase))*w.z;
  }
  vec2 edge=abs(p-vec2(22.,32.));
  return displacement*(1.-smoothstep(36.,46.,max(edge.x,edge.y)));
}`
const surfaceVertex =
  swellShader +
  `
varying vec3 world;
varying vec2 gradient;
void main(){
 world=(modelMatrix*vec4(position,1.)).xyz;
 vec3 sea=surface(world.xz);
 world.y+=sea.x;
 gradient=sea.yz;
 gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
}`

// The target outline and anchor radius must remain on the moving surface.
function floatOverlay(object, swell) {
  if (!object?.material) return
  object.material.onBeforeCompile = (shader) => {
    shader.uniforms.swell = swell
    shader.vertexShader =
      swellShader +
      '\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
       vec3 pos=(modelMatrix*vec4(transformed,1.)).xyz;
       transformed+=vec3(modelMatrix[0].y,modelMatrix[1].y,modelMatrix[2].y)
         * surface(pos.xz).x / vec3(dot(modelMatrix[0].xyz,modelMatrix[0].xyz),
            dot(modelMatrix[1].xyz,modelMatrix[1].xyz),dot(modelMatrix[2].xyz,modelMatrix[2].xyz));`,
      )
  }
}

// Display colours are shared by the sky, distant water and Three's fog.
// Keep the sun direction in world space, including in the reflected camera.
export function atmosphere(cfg) {
  const night = cfg.tod === 'night'
  const dusk = cfg.tod === 'dusk'
  const rain = cfg.wx === 'rain'
  const fog = cfg.wx === 'fog'
  const cloud = fog ? 1 : rain ? 0.84 : 0
  const shade = (day, sunset, dark) =>
    new T.Color(night ? dark : dusk ? sunset : day)
  const haze = shade(0xb8cdd5, 0x9a8b91, 0x273b50)
  const horizon = shade(0xc3e0ee, 0xffa467, 0x314b6d).lerp(haze, cloud)
  const zenith = shade(0x156bc1, 0x504482, 0x050e24).lerp(
    shade(0x586f81, 0x4c495d, 0x111e31),
    cloud,
  )
  const light = new T.Vector3(
    ...(dusk
      ? [0.112, 0.122, 1]
      : night
        ? [-0.48, 0.52, 1]
        : [0.78, 0.86, -0.58]),
  ).normalize()
  return {
    horizon,
    zenith,
    light,
    cloud,
    fog,
    rain,
    night,
    dusk,
    intensity: (night ? 0.55 : dusk ? 3.38 : 3.02) * (1 - 0.87 * cloud),
    key: shade(0xffeed5, 0xff9f58, 0x9fc6ff),
    ambient: shade(0xe4f0ff, 0xffdcd7, 0x91b6f0),
    bounce: shade(0x71abb9, 0x646e95, 0x44638a),
    water: shade(0xffffff, 0x8781a0, 0x2a4268).lerp(
      shade(0xacc7cb, 0x808197, 0x2d4559),
      cloud,
    ),
  }
}

const skyShader = `
uniform sampler2D dimples;
uniform vec3 horizon,zenith,light;
uniform float time,cloud,night,dusk;
varying vec3 world;
float noiseAt(vec2 uv) { return texture2D(dimples,uv).r; }
void main(){
 vec3 d=normalize(world-cameraPosition);
 float h=max(.0,d.y);
 vec3 c=mix(horizon,zenith,1.-exp(-h*(4.1+dusk*1.6)));
 float radius=length(d-light);
 float glow=exp(-radius*3.4);
 vec3 sunlight=mix(vec3(1.,.86,.63),vec3(.69,.78,1.),night);
 c+=sunlight*glow*(.21+.18*dusk)*(1.-cloud);
 // Multi-scale noise on a high cloud layer, fading into marine haze.
 vec2 p=d.xz/(h+.08)*.008+vec2(time*.00011,0.);
 float f=noiseAt(p)*.52+noiseAt(p*2.36)*.25+noiseAt(p*4.85)*.13+
   noiseAt(p*11.)*.07+noiseAt(p*25.)*.03;
 float coverage=smoothstep(.48-.24*cloud,.74-.18*cloud,f)*smoothstep(.0,.125,h);
 vec3 vapor=mix(vec3(.995),vec3(.97,.64,.55),dusk);
 vapor=mix(vapor,vec3(.20,.29,.43),night);
 vapor=mix(vapor,zenith,cloud*.74);
 vapor*=1.-smoothstep(.52,.87,f)*(.11+.28*cloud);
 c=mix(c,vapor,coverage*.91);
 c+=sunlight*(1.-cloud)*(1.-coverage*.92)*
   (.49*exp(-radius*22.)+.94*(1.-smoothstep(.010,.013,radius)));
 // Clear nights reveal a sparse field of pinpoints above the haze.
 if(night>.5&&h>.065){
   vec2 point=d.xz/(h+.6)*345.;
   float star=noiseAt((floor(point)+.5)/256.);
   c+=vec3(.69,.78,1.)*smoothstep(.988,1.,star)*smoothstep(.065,.34,h)
     *(1.-smoothstep(.02,.38,length(fract(point)-.5)))*(1.-coverage)*(1.-cloud);
 }
 c=mix(c,horizon,smoothstep(.86,1.,cloud)*.98);
 // Output in linear light so the sky and buildings use the same reflection map.
 gl_FragColor=vec4(pow(c,vec3(2.2)),1.);
 #include <colorspace_fragment>
}`
const waterShader = `
uniform sampler2D dimples,reflection;
varying vec2 gradient;
uniform vec3 zenith;
uniform mat4 mirror;
uniform vec3 boat,light,water,horizon;
uniform vec4 berth;
uniform vec2 size,windDir,thrust,visibility;
uniform float time,drift,speed,wind,cloud,night,dusk,engineOffset,rudder,thruster;
varying vec3 world;
float hash(vec2 p){return texture2D(dimples,p/256.).x;}
vec3 wave(vec2 p){return texture2D(dimples,p).gba-.5;}

// A turning outdrive or a deflected rudder redirects the propeller stream.
// Ahead and astern jets emerge on opposite sides of the propeller.
float jet(vec2 local, float throttle) {
 float travel=sign(throttle)*(local.y-.41*size.y);
 float width=.31+max(0.,travel)*.225;
 float offset=local.x-sin(rudder)*travel*.73;
 return sqrt(abs(throttle))*smoothstep(-.4,.4,travel)*
   (1.-smoothstep(.5,2.+abs(throttle)*6.,travel))*
   (1.-smoothstep(.0,width,abs(offset)));
}
void main(){
 vec2 p=world.xz;
 vec3 look=world-cameraPosition;
 float dist=length(look);
 vec3 v=-look/dist;
 float t=time;
 // Waves propagate downwind. Cross seas and capillary ripples use
 // different speeds so that a crest never looks like a sliding image.
 mat2 basis=mat2(windDir.y,-windDir.x,windDir.x,windDir.y);
 vec2 waves=vec2(dot(p,basis[0]),dot(p,basis[1]));
 mat2 crossSea=mat2(.866,.5,-.5,.866);
 vec3 a=wave(waves*vec2(.042,.065)-vec2(.004*t,.11*drift));
 vec3 b=wave((crossSea*waves)*vec2(.092,.135)+vec2(.008*t,-.172*drift)+a.xy*.018);
 vec2 ripples=a.xy+.63*(b.xy*crossSea);
 #ifndef ECONOMY
 vec3 fine=wave(waves*vec2(.315,.49)-vec2(.018*t,.39*drift)+b.xy*.024);
 ripples+=fine.xy*.51;
 // Short wind chop is filtered away when the viewing footprint grows.
 vec3 capillary=wave(waves*vec2(.75,1.08)-vec2(.042*t,.86*drift)+fine.xy*.052);
 ripples+=capillary.xy*(.23+cloud*.3);
 #endif
 vec2 slope=gradient+basis*ripples*(.052+min(24.,wind)*.023);
 vec3 n=normalize(vec3(-slope.x,1.,-slope.y));
 vec3 r=reflect(-v,n);
 float fres=pow(1.-clamp(dot(n,v),.0,1.),3.4);
 float broad=hash(p*.18)*.54+hash(p*.52)*.31+hash(p*1.74)*.15;
 float depth=smoothstep(.04,1.05,.99-.69*smoothstep(12.,35.,length(p-vec2(22.,32.)))+(broad-.5)*.8);
 vec3 col=mix(vec3(.013,.595,.606),vec3(.01,.17,.312),depth);
 col+=vec3(.018,.165,.149)*(a.z+.51*b.z+dot(n,light)*.24);
 col*=water;
 vec3 sky=mix(horizon,zenith,smoothstep(.0,.85,r.y));
 vec3 refl=sky;
 #ifndef ECONOMY
 vec4 proj=mirror*vec4(world,1.);
 vec2 uv=proj.xy/max(proj.w,.001)*.5+.5;
 // Project distortion along screen axes, independent of orbit angle.
 vec2 shift=(mat3(viewMatrix)*vec3(slope.x,0.,slope.y)).xy;
 uv+=vec2(shift.x*.18,shift.y*.28+slope.y*.096)*min(1.,23./dist);
 vec2 edge=min(uv,1.-uv);
 float inside=smoothstep(-.075,.012,min(edge.x,edge.y));
 // Fade the last texels into sky rather than stretching buildings
 // outside the reflection frustum.
 vec3 reflected=texture2D(reflection,clamp(uv,.002,.998)).rgb;
 refl=mix(sky,pow(max(reflected,vec3(0.)),vec3(.4545)),inside);
 #endif
 col=mix(col,refl,min(.965,.105+.12*dusk+fres*.845));
 col+=vec3(.018,.093,.132)*water*smoothstep(-.27,.35,a.z+b.z*.55);
 #ifndef ECONOMY
 float facets=dot(fine.xy+.62*capillary.xy,vec2(.58,-.8));
 col+=vec3(.048,.086,.104)*facets*water;
 // Sparkle fades in with distance: next to the camera it reads as scratches.
 col+=vec3(.36,.51,.57)*smoothstep(.27,.62,facets+.45*b.x)*water*(1.-cloud)*(.22+.78*smoothstep(9.,30.,dist));
 #endif
 vec2 rel=p-boat.xy;
 rel=mat2(cos(boat.z),-sin(boat.z),sin(boat.z),cos(boat.z))*rel;
 float pier=length(max(abs(p-berth.xy)-berth.zw,0.));
 col*=.55+.45*smoothstep(.0,1.75,pier+b.x*.12);
 if(abs(rel.x)<10. && abs(rel.y)<22.) {
   // Each demi-hull casts its own contact shadow. Leave the tunnel open.
   float side=engineOffset>0.?abs(abs(rel.x)-engineOffset):abs(rel.x);
   float halfBeam=engineOffset>0.?.65:size.x*.49;
   float fore=rel.y/size.y;
   float width=halfBeam*(1.-.84*smoothstep(.05,.51,-fore));
   float edgeDistance=max(side-width,abs(fore)*size.y-size.y*.475);
   col*=.41+.59*smoothstep(-.34,1.54,edgeDistance+b.x*.11);
   float aft=speed<0.?-rel.y:rel.y;
   float trail=max(0.,aft+.32*size.y);
   float kts=abs(speed);
   float eddy=side-width-.185*max(.0,aft-.17*size.y)+.07*b.x;
   float wake=(1.-smoothstep(.0,.24+.049*trail,abs(eddy)))*
     smoothstep(.0,2.,trail)*(1.-smoothstep(4.,15.,aft))*min(1.,kts*.48);
   float crest=sin(eddy*11.-trail*.95+a.z*2.);
   col+=vec3(.13,.25,.25)*water*crest*wake;
   float wash=jet(rel+vec2(engineOffset,0.),thrust.x);
   if(engineOffset>0.) wash+=jet(rel-vec2(engineOffset,0.),thrust.y);
   if(thruster!=0.){
     float across=-sign(thruster)*rel.x;
     wash+=smoothstep(.0,1.,across)*(1.-smoothstep(size.x*.5,size.x*.5+3.,across))*
       (1.-smoothstep(.0,.6+.18*across,abs(rel.y+.38*size.y)));
   }
   vec3 swirl=wave(rel*.19-vec2(0.,t*.38)+a.xy*.043);
   float bubbles=abs(swirl.z)*1.37+swirl.x+b.z;
   #ifndef ECONOMY
   bubbles+=capillary.z*1.1 + (hash(rel*18.+.4*swirl.xy-vec2(0.,t*2.))-.5)*.51;
   #endif
   float froth=smoothstep(.035,.57,bubbles);
   col=mix(col,vec3(.83,.98,.98)*water,clamp(wake+wash*1.28,0.,1.)*(.11+.87*froth));
 }
 float sun=clamp(dot(r,light),.0,1.);
 // Reflected dusk lights stretch along the line of sight to the pier.
 if(night+dusk>.0 && pier<32.){
   vec2 first=vec2(berth.x-berth.z+3.,berth.y-berth.w+.62);
   float path=(p.y-cameraPosition.z)/max(first.y-cameraPosition.z,.01);
   if(path>.02 && path<1.){
     float lateral=(p.x-cameraPosition.x)/path+cameraPosition.x-first.x;
     float lamp=clamp(floor(lateral/9.+.5),0.,floor((2.*berth.z-4.)/9.));
     float streak=abs(lateral-9.*lamp+1.6*slope.x+.41*b.x);
     float glitter=(1.-smoothstep(.0,1.22,streak))*(1.-smoothstep(1.,23.,pier));
     col+=vec3(1.,.51,.163)*glitter*smoothstep(-.17,.29,a.x+b.y)*(.74*night+.27*dusk);
   }
 }
 vec3 shine=mix(vec3(1.,.945,.84),vec3(1.,.53,.22),dusk);
 shine=mix(shine,vec3(.38,.57,.89),night);
 float highlight=pow(sun,970.)*2.35+pow(sun,85.)*.29+pow(sun,12.)*.055;
 col+=shine*highlight*(1.-cloud)*(1.-.56*night);
 col=mix(col,horizon,smoothstep(visibility.x,visibility.y,dist));
 gl_FragColor=vec4(max(col,vec3(.0)),1.);
}`
// One GPU-driven shower, shared time and wind with the water. Geometry is
// world-aligned to avoid streaks rotating with the camera or falling indoors.
function shower(uniforms) {
  const geo = new T.BufferGeometry(),
    rng = random(129),
    points = []
  for (let i = 0; i < 6500; i++) {
    const x = rng() * 42,
      z = rng() * 42,
      y = rng() * 18
    points.push(x, y, z, x, y, z)
  }
  geo.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  const rain = new T.LineSegments(
    geo,
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms,
      vertexShader: `
    uniform vec2 windDir;
    uniform float time,wind;
    varying float alpha;
    void main(){
      float tip=mod(float(gl_VertexID),2.);
      float y=mod(position.y-time*10.,18.)-tip*.42;
      vec2 p=position.xz-windDir*y*min(1.,wind*.04);
      p=mod(p-cameraPosition.xz+21.,42.)-21.;
      vec3 rel=vec3(p.x,y-cameraPosition.y,p.y);
      float d=length(rel);
      alpha=(1.-smoothstep(7.,21.,d))*smoothstep(.75,3.,d)*(.08+.4*tip);
      gl_Position=projectionMatrix*viewMatrix*vec4(rel+cameraPosition,1.);
    }`,
      fragmentShader: `
    varying float alpha;
    uniform float night;
    void main(){
      gl_FragColor=vec4(vec3(.77,.85,.94),alpha*(1.-night*.52));
    }`,
    }),
  )
  rain.frustumCulled = false
  return rain
}

export function sea(
  scene,
  renderer,
  software,
  skyState,
  windDirection,
  eco,
  goal,
) {
  const dimples = noise()
  const display = (color) => color.clone().convertLinearToSRGB()
  const uniforms = {
    dimples: { value: dimples },
    time: { value: 0 },
    horizon: { value: display(skyState.horizon) },
    zenith: { value: display(skyState.zenith) },
    light: { value: skyState.light },
    cloud: { value: skyState.cloud },
    dusk: { value: Number(skyState.dusk) },
    night: { value: Number(skyState.night) },
  }
  const sky = new T.Mesh(
    new T.SphereGeometry(600, 32, 20),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      vertexShader,
      fragmentShader: skyShader,
      uniforms,
    }),
  )
  sky.renderOrder = 10
  scene.add(sky)
  const target = eco
    ? null
    : new T.WebGLRenderTarget(software ? 448 : 768, software ? 320 : 512)
  const cam = new T.PerspectiveCamera()
  const mirror = new T.Matrix4(),
    v = new T.Vector3(),
    clip = [new T.Plane(new T.Vector3(0, 1, 0), 0)]
  const seaU = {
    ...uniforms,
    mirror: { value: mirror },
    reflection: { value: target?.texture ?? null },
    swell: { value: Array.from({ length: 3 }, () => new T.Vector4()) },
    water: { value: display(skyState.water) },
    visibility: { value: new T.Vector2(65, 280) },
    windDir: {
      value: new T.Vector2(-Math.sin(windDirection), Math.cos(windDirection)),
    },
    thrust: { value: new T.Vector2() },
    engineOffset: { value: 0 },
    rudder: { value: 0 },
    thruster: { value: 0 },
    drift: { value: 0 },
    wind: { value: 0 },
    speed: { value: 0 },
    boat: { value: new T.Vector3() },
    berth: { value: new T.Vector4() },
    size: { value: new T.Vector2() },
  }
  const mesh = new T.Mesh(
    surfaceGrid(eco),
    new T.ShaderMaterial({
      uniforms: seaU,
      defines: eco ? { ECONOMY: 1 } : {},
      vertexShader: surfaceVertex,
      fragmentShader: waterShader,
    }),
  )
  if (skyState.rain && !eco) {
    const drops = shower(seaU)
    drops.layers.set(1)
    scene.add(drops)
  }
  goal.traverse((obj) => floatOverlay(obj, seaU.swell))
  floatOverlay(scene.getObjectByName('buoys'), seaU.swell)
  scene.add(mesh)
  function reflect(camera, state, hide, update) {
    const s = state.sim
    // Integrate gusts so changing wind speed cannot jump the wave phase.
    const dt = state.time - seaU.time.value
    seaU.drift.value += dt * (0.26 + Math.min(18, s.wSpdNow) * 0.034)
    seaU.time.value = state.time
    seaU.wind.value = s.wSpdNow
    for (let i = 0; i < 3; i++) {
      const w = s.motion.waves[i]
      seaU.swell.value[i].set(
        w.x,
        w.y,
        w.amplitude,
        w.offset - w.frequency * s.motion.clock,
      )
    }
    seaU.speed.value = s.waterU ?? s.u
    seaU.boat.value.set(s.x, s.y, state.angle)
    seaU.thrust.value.set(
      T.MathUtils.clamp(s.thr[0] + (s.hull.twin ? s.keyDiff : 0), -1, 1),
      T.MathUtils.clamp(s.thr[1] - s.keyDiff, -1, 1),
    )
    seaU.engineOffset.value = s.hull.engOff || 0
    seaU.rudder.value = s.rud
    seaU.thruster.value = s.hull.thruster ? s.thrusterDir : 0
    if (skyState.fog) seaU.visibility.value.set(scene.fog.near, scene.fog.far)
    const q = state.quay
    seaU.berth.value.set(q.x + q.w / 2, q.y + q.h / 2, q.w / 2, q.h / 2)
    seaU.size.value.set(s.hull.B, s.hull.L)
    if (!target || !update) return
    cam.copy(camera)
    cam.layers.set(0)
    camera.getWorldDirection(v)
    v.y *= -1
    cam.position.y *= -1
    cam.up.set(0, -1, 0)
    cam.lookAt(v.add(cam.position))
    cam.updateMatrixWorld()
    mirror.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)
    mesh.visible = false
    const was = hide.visible
    hide.visible = false

    renderer.setRenderTarget(target)
    renderer.clippingPlanes = clip
    renderer.render(scene, cam)
    renderer.clippingPlanes = []
    renderer.setRenderTarget(null)
    mesh.visible = true
    hide.visible = was
  }
  reflect.noise = uniforms.dimples
  reflect.time = uniforms.time
  reflect.capture = (draw) => {
    const was = goal.visible
    mesh.visible = goal.visible = false
    try {
      draw()
    } finally {
      mesh.visible = true
      goal.visible = was
    }
  }
  reflect.dispose = () => {
    dimples.dispose()
    target?.dispose()
  }
  return reflect
}
