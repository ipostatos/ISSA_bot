import * as T from '../vendor/three/three.module.min.js'
import { random } from './model.js?v=3'
function noise() {
  const n = 256,
    raw = new Uint8Array(n * n * 4),
    rng = random()
  for (let i = 0; i < raw.length; i++) raw[i] = 255 * rng()
  const tex = new T.DataTexture(raw, n, n)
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
  const horizon = shade(0xd0e9fa, 0xffb179, 0x284467).lerp(haze, cloud)
  const zenith = shade(0x2983ce, 0x55518b, 0x060d27).lerp(
    shade(0x586f81, 0x4c495d, 0x111e31),
    cloud,
  )
  const light = new T.Vector3(
    ...(dusk
      ? [0.39, 0.076, 1]
      : night
        ? [-0.48, 0.52, 1]
        : [0.82, 1.12, -0.78]),
  ).normalize()
  return {
    horizon,
    zenith,
    light,
    cloud,
    fog,
    night,
    dusk,
    intensity: (night ? 0.55 : dusk ? 2.45 : 2.16) * (1 - 0.87 * cloud),
    key: shade(0xfff1de, 0xffac69, 0x9fc6ff),
    ambient: shade(0xe4f0ff, 0xffdcd7, 0x91b6f0),
    bounce: shade(0xa0b9cc, 0x93798a, 0x557198),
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
vec2 wave(vec2 p){return texture2D(dimples,p/256.).gb-.5;}

// A turning outdrive or a deflected rudder redirects the propeller stream.
// Ahead and astern jets emerge on opposite sides of the propeller.
float jet(vec2 local, float throttle) {
 float travel=sign(throttle)*(local.y-.41*size.y);
 float width=.23+max(0.,travel)*.19;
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
 vec2 waves=vec2(dot(p,vec2(windDir.y,-windDir.x)),dot(p,windDir));
 vec2 a=wave(waves*vec2(.8,2.1)-vec2(.36,drift))+
        .65*wave(waves*vec2(2.6,4.4)+vec2(-.35*t,-drift*1.42));
 vec2 q=mat2(.866,.5,-.5,.866)*waves;
 vec2 b=wave(q*vec2(5.,10.)-vec2(t*.57,t*1.3))+.66*wave(p*vec2(18.,30.)+vec2(t*1.3,t*.66));
 vec2 ripples=(a*.128+b*.108)*(.27+min(22.,wind)*.067);
 vec2 slope=mat2(windDir.y,-windDir.x,windDir.x,windDir.y)*ripples-gradient;
 vec3 n=normalize(vec3(slope.x,1.,slope.y));
 vec3 r=reflect(-v,n);
 float fres=pow(max(0.,1.-max(0.,dot(n,v))),3.);
 float broad=hash(p*.24)*.56+hash(p*.62)*.29+hash(p*1.53)*.15;
 float depth=clamp(.65+broad*.58-.56*smoothstep(12.,38.,length(p-vec2(22.,32.))),.0,1.);
 vec3 col=mix(vec3(.025,.69,.674),vec3(.013,.29,.403),depth);
 col+=vec3(.0,.071,.075)*(broad+a.y*.7+b.y*.43);
 col*=water;
 #ifdef ECONOMY
 vec3 refl=mix(horizon,zenith,smoothstep(.0,.75,r.y));
 #else
 vec4 proj=mirror*vec4(world,1.);
 vec2 uv=proj.xy/proj.w*.5+.5;
 uv+=slope*vec2(.13,.38)*min(1.,18./dist);
 vec3 refl=texture2D(reflection,clamp(uv,.002,.998)).rgb;
 refl=pow(max(refl,vec3(0.)),vec3(.4545));
 #endif
 col=mix(col,refl, min(.94,.16+.13*dusk+fres*.82));
 vec2 rel=p-boat.xy;
 rel=mat2(cos(boat.z),-sin(boat.z),sin(boat.z),cos(boat.z))*rel;
 vec2 scaled=rel*vec2(3.75,11.8)/size;
 float hull=length((scaled-vec2(.36,.43))*vec2(.42,.151));
 col*=.52+.48*smoothstep(.77,1.26,hull+b.y*.087);
 float pier=length(max(abs(p-berth.xy)-berth.zw,0.));
 col*=.7+.3*smoothstep(.0,1.2,pier+b.x*.12);
 if(abs(scaled.x)<9. && abs(scaled.y)<20.) {
   float aft=speed<0.?-scaled.y:scaled.y;
   float wake=1.-smoothstep(.0,1.,abs(abs(scaled.x)-1.86-.16*max(.0,aft-3.))*.93);
   wake*=smoothstep(-5.,.0,aft)*(1.-smoothstep(4.,17.,aft))*min(1.,abs(speed)*.63);
   float wash=jet(rel+vec2(engineOffset,0.),thrust.x);
   if(engineOffset>0.) wash+=jet(rel-vec2(engineOffset,0.),thrust.y);
   if(thruster!=0.){
     float across=-sign(thruster)*rel.x;
     wash+=smoothstep(.0,1.,across)*(1.-smoothstep(size.x*.5,size.x*.5+3.,across))*
       (1.-smoothstep(.0,.6+.18*across,abs(rel.y+.38*size.y)));
   }
   float froth=smoothstep(.09,.62,b.y+a.x*.55+.32);
   col=mix(col,vec3(.85,1.,.98)*water,clamp(wake+wash,0.,1.)*froth);
 }
 float sun=max(.0,dot(r,light));
 vec3 shine=mix(vec3(1.,.94,.76),vec3(1.,.53,.22),dusk);
 col+=shine*(pow(sun,420.)*1.8+pow(sun,36.)*.10)*(1.-cloud)*(1.-.8*night);
 col+=vec3(.32,.44,.47)*smoothstep(.66,.93,b.x+a.x*.5)*water;
 col=mix(col,horizon,smoothstep(visibility.x,visibility.y,dist));
 gl_FragColor=vec4(col,1.);
}`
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
  reflect.dispose = () => {
    dimples.dispose()
    target?.dispose()
  }
  return reflect
}
