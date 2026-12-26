import * as T from '../vendor/three/three.module.min.js'
import { random } from './model.js'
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
const skyShader = `
uniform sampler2D dimples;
varying vec3 world;
void main(){
 vec3 d=normalize(world-cameraPosition);
 float h=max(.0,d.y);
 vec3 c=mix(vec3(.82,.926,.986),vec3(.117,.519,.883),pow(min(1.,h*2.6),.62));
 vec2 p=d.xz/(h+.026)*.019;
 float f=texture2D(dimples,p).r*.52+texture2D(dimples,p*2.36).r*.25+texture2D(dimples,p*4.85).r*.13+texture2D(dimples,p*11.).r*.07+texture2D(dimples,p*25.).r*.03;
 float cloud=smoothstep(.515,.80,f)*smoothstep(.0,.13,h);
 c=mix(c,vec3(.99,.994,1.),cloud*.93);
 c+=vec3(.26,.205,.135)*pow(max(0.,dot(d,normalize(vec3(-.72,.47,-.74)))),7.);
 gl_FragColor=vec4(c,1.);
}`
const waterShader = `
uniform sampler2D dimples,reflection;
uniform mat4 mirror;
uniform vec3 boat;
uniform vec4 berth;
uniform vec2 size;
uniform float time,speed,wind;
varying vec3 world;
float hash(vec2 p){return texture2D(dimples,p/256.).x;}
vec2 wave(vec2 p){return texture2D(dimples,p/256.).gb-.5;}
void main(){
 vec2 p=world.xz;
 vec3 look=world-cameraPosition;
 float dist=length(look);
 vec3 v=-look/dist;
 float t=time;
 vec2 a=wave(p*vec2(1.3,2.4)+vec2(.36,t*.64))+.65*wave(p*vec2(3.2,5.)+vec2(-.5*t,t));
 vec2 q=mat2(.866,.5,-.5,.866)*p;
 vec2 b=wave(q*vec2(6.,12.)-vec2(t*.57,t*1.3))+.66*wave(p*vec2(21.,34.)+vec2(t*1.3,t*.66));
 vec2 slope=(a*.156+b*.137)*(.82+wind*.046);
 vec3 n=normalize(vec3(slope.x,1.,slope.y));
 vec3 r=reflect(-v,n);
 float fres=pow(max(0.,1.-max(0.,dot(n,v))),3.);
 float broad=hash(p*.24)*.56+hash(p*.62)*.29+hash(p*1.53)*.15;
 float depth=clamp(.65+broad*.58-.65*smoothstep(12.,38.,length(p-vec2(22.,32.))),.0,1.);
 vec3 col=mix(vec3(.025,.73,.697),vec3(.013,.29,.403),depth);
 col+=vec3(.0,.071,.075)*(broad+a.y*.7+b.y*.43);
 vec4 proj=mirror*vec4(world,1.);
 vec2 uv=proj.xy/proj.w*.5+.5;
 uv+=slope*vec2(.13,.38)*min(1.,18./dist);
 vec3 refl=texture2D(reflection,clamp(uv,.002,.998)).rgb;
 refl=pow(max(refl,vec3(0.)),vec3(.4545));
 col=mix(col,refl, min(.94,.146+fres*.88));
 vec2 rel=p-boat.xy;
 rel=mat2(cos(boat.z),-sin(boat.z),sin(boat.z),cos(boat.z))*rel;
 rel*=vec2(3.75,11.8)/size;
 float hull=length((rel-vec2(.36,.43))*vec2(.42,.151));
 col*=.52+.48*smoothstep(.77,1.26,hull+b.y*.087);
 float pier=length(max(abs(p-berth.xy)-berth.zw,0.));
 col*=.7+.3*smoothstep(.0,1.2,pier+b.x*.12);
 float wake=1.-smoothstep(.0,1.,abs(abs(rel.x)-1.86-.16*max(.0,rel.y-3.))*.93);
 wake*=smoothstep(-5.,.0,rel.y)*(1.-smoothstep(4.,17.,rel.y));
 wake+=smoothstep(4.5,6.3,rel.y)*(1.-smoothstep(6.3,14.,rel.y))*(1.-smoothstep(0.,2.15,abs(rel.x)));
 col=mix(col,vec3(.85,1.,.98),min(1.,wake*speed*.68)*smoothstep(.09,.62,b.y+a.x*.55+.32));
 float sun=max(.0,dot(r,normalize(vec3(-.69,.55,-.77))));
 col+=vec3(1.,.94,.76)*(pow(sun,420.)*1.8+pow(sun,36.)*.10);
 col+=vec3(.32,.44,.47)*smoothstep(.66,.93,b.x+a.x*.5);
 col=mix(col,vec3(.72,.866,.91),smoothstep(65.,280.,dist));
 gl_FragColor=vec4(col,1.);
}`
export function sea(scene, renderer, software) {
  const dimples = noise()
  const uniforms = { dimples: { value: dimples } }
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
  const target = new T.WebGLRenderTarget(
    software ? 448 : 768,
    software ? 320 : 512,
  )
  const cam = new T.PerspectiveCamera()
  const mirror = new T.Matrix4(),
    v = new T.Vector3(),
    clip = [new T.Plane(new T.Vector3(0, 1, 0), 0)]
  const seaU = {
    ...uniforms,
    mirror: { value: mirror },
    reflection: { value: target.texture },
    time: { value: 0 },
    wind: { value: 0 },
    speed: { value: 0 },
    boat: { value: new T.Vector3() },
    berth: { value: new T.Vector4() },
    size: { value: new T.Vector2() },
  }
  const mesh = new T.Mesh(
    new T.PlaneGeometry(900, 900),
    new T.ShaderMaterial({
      uniforms: seaU,
      vertexShader,
      fragmentShader: waterShader,
    }),
  )
  mesh.rotation.x = -Math.PI / 2
  scene.add(mesh)
  function reflect(camera, state, hide, update) {
    seaU.time.value = state.time
    seaU.wind.value = state.wind
    seaU.speed.value = Math.abs(state.u)
    seaU.boat.value.set(state.x, state.z, state.angle)
    const q = state.quay
    seaU.berth.value.set(q.x + q.w / 2, q.y + q.h / 2, q.w / 2, q.h / 2)
    seaU.size.value.set(state.hull.B, state.hull.L)
    if (!update) return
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
    target.dispose()
  }
  return reflect
}
