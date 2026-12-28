import * as T from '../vendor/three/three.module.min.js'

// Mark each part before batching. One byte per vertex keeps all the surfaces
// in the same draw, even when polished fittings sit on a teak console.
const finish = new Map()
for (const [id, palette] of [
  [1, [0xfaf9ef, 0xfbf9ee]],
  [2, [0xa7b4bd, 0x8195a3, 0xd8e3ea, 0xd6d9db]],
  [3, [0x10283b]],
  [5, [0x467c94]],
  [4, [0xc08a55, 0xce9961, 0xd7a369, 0xd6a16b, 0xc58e59]],
])
  for (const color of palette) finish.set(color, id)

export function finishId(color) {
  return finish.get(color) || 0
}

// Local coordinates keep the grain fixed on deck. The reflected horizon and
// the moving caustic highlights are evaluated in world space instead.
const finishShader = `
vec3 N=normalize(inverseTransformDirection(normal,viewMatrix));
vec3 eye=normalize(cameraPosition-vSite);
vec3 ray=reflect(-eye,N);
float grazing=pow(1.-clamp(dot(N,eye),0.,1.),4.);
float spec=clamp(dot(ray,sunDir),0.,1.);
float shine=pow(spec,128.)*.78+pow(spec,22.)*.14;
float height=clamp(vSite.y,0.,1.);
float rim=1.-smoothstep(.0,.62,height);
vec3 seaTint=mix(vec3(.009,.083,.115),vec3(.007,.03,.068),evening);
vec3 env=mix(skyEdge,skyTop,smoothstep(.03,.87,ray.y));
#ifndef SIMPLE_FINISH
  env=textureCube(marinaProbe,ray).rgb;
#endif
env=mix(seaTint,env,smoothstep(-.075,.006,ray.y));
vec3 glint=directTint*shine;
vec3 local=vDeck;
float windscreen=step(4.5,vFinish);
float timber=step(3.5,vFinish)-windscreen;
float pane=step(2.5,vFinish)-timber;
float steel=step(1.5,vFinish)-pane-timber;
float paint=step(.5,vFinish)-steel-pane-timber;

// Indirect light fades under the gunwales and at the waterline.
outgoingLight*=1.-rim*.49;
if(paint>.5){
  vec3 bounce=vec3(.023,.16,.18)*clamp(directTint.g*.41,.025,1.)*(1.-.73*evening);
  float caustic=.18;
  #ifndef SIMPLE_FINISH
    vec2 uv=vec2(dot(vSite.xz,vec2(.72,.86)),vSite.y);
    float field=texture2D(detailNoise,uv*vec2(.097,.127)+vec2(.009,-.023)*clockTime).a;
    field+=texture2D(detailNoise,uv*vec2(.13,.21)-.013*clockTime).a;
    caustic+=.82*pow(max(0.,1.-abs(field-1.)*4.),3.);
  #endif
  outgoingLight+=bounce*(.3+caustic)*(1.-height*.82);
  outgoingLight=mix(outgoingLight,env,.042+.31*grazing)+glint*.65;
}
if(steel>.5){
  // Brushed, not mirror-like: upright tubes mostly face the dark water and
  // a pure reflection turns every stanchion teal.
  outgoingLight=outgoingLight*.5+env*.52+glint*2.;
  outgoingLight+=skyEdge*.16*smoothstep(-.09,-.03,ray.y)*(1.-smoothstep(-.03,.01,ray.y));
}
if(pane>.5){
  float cabin=smoothstep(.46,1.35,local.y)*(1.-windscreen);
  #ifndef SIMPLE_FINISH
    // Slight rake of the dark glazing brings the quayside into view.
    vec3 paneRay=normalize(vec3(ray.x,ray.y+.17,ray.z));
    vec3 town=textureCube(marinaProbe,paneRay).rgb;
    env=mix(env,town,smoothstep(-.05,.012,paneRay.y));
  #endif
  vec3 tint=mix(vec3(.005,.017,.032),vec3(.009,.029,.041),cabin);
  outgoingLight=outgoingLight*.22+env*(.23-.11*step(.01,evening)+.46*grazing)+glint*1.1+tint*(1.-evening*.86);
  // Soft cabin illumination behind smoked glazing, below the headliner.
  float bands=fract((local.z+local.x*.73)*1.12);
  float lightPane=smoothstep(.04,.18,bands)*(1.-smoothstep(.81,.985,bands));
  outgoingLight+=cabin*evening*evening*vec3(.25,.1,.024)*(.17+.83*lightPane)*(1.-grazing);
}
if(timber>.5){
  // Filter the narrow caulk seams rather than letting them flicker at distance.
  float board=local.x*planks;
  float px=max(fwidth(board),.001);
  float seam=1.-smoothstep(.016,.016+px*.65,abs(fract(board+.5)-.5));
  vec2 wood=local.xz*vec2(.56,.044);
  float fibres=texture2D(detailNoise,wood).r;
  #ifndef SIMPLE_FINISH
    fibres+=.52*(texture2D(detailNoise,wood*vec2(2.6,.64)+.015*fibres).r-.5);
  #endif
  outgoingLight*=vec3(.9,.782,.674)*(.8+.36*fibres);
  outgoingLight*=1.-seam*.73*(1.-smoothstep(.045,.49,px))*caulk;
  outgoingLight+=env*(.028+.18*grazing)+glint*.34;
  vec2 feet=local.xz-helmXZ;
  float ao=dot(feet*vec2(1.4,1.9),feet*vec2(1.4,1.9));
  outgoingLight*=.58+.42*smoothstep(.0,.55,ao);
}
if(evening>.0 && (paint+timber)>.5){
  vec3 lamp=local-vec3(helmXZ.x,helmHeight,helmXZ.y-.58);
  // Dim red, as on a real bridge: a bright console spoils night vision.
  float glow=max(0.,1.-dot(lamp,lamp)*.62);
  outgoingLight+=vec3(.05,.011,.006)*evening*evening*glow*glow;
}
`

// A single low-resolution capture for the entire exercise, shared between
// chrome, varnish and glass. No per-frame cube renders or extra scene copies.
export function finishes(
  scene,
  renderer,
  boat,
  sky,
  station,
  hull,
  surface,
  eco,
) {
  let probe
  if (!eco) {
    probe = new T.WebGLCubeRenderTarget(128, {
      generateMipmaps: true,
      minFilter: T.LinearMipmapLinearFilter,
    })
    const camera = new T.CubeCamera(0.35, 800, probe)
    camera.position.set(22, 2.7, 32)
    const shadows = renderer.shadowMap.enabled
    renderer.shadowMap.enabled = false
    boat.visible = false
    try {
      surface.capture(() => camera.update(renderer, scene))
    } finally {
      boat.visible = true
      renderer.shadowMap.enabled = shadows
    }
  }
  const uniforms = {
    marinaProbe: { value: probe?.texture ?? null },
    detailNoise: surface.noise,
    clockTime: surface.time,
    sunDir: { value: sky.light },
    skyEdge: { value: sky.horizon },
    skyTop: { value: sky.zenith },
    directTint: { value: sky.key.clone().multiplyScalar(sky.intensity) },
    evening: { value: sky.night ? 1 : sky.dusk ? 0.57 : 0 },
    helmXZ: { value: new T.Vector2(station.x, station.z + 0.536) },
    helmHeight: { value: station.deck + 0.55 },
    planks: { value: hull.twin ? 9 : 10.8 },
    caulk: { value: hull.twin || hull.vector ? 1 : 0 },
  }
  boat.traverse((obj) => {
    if (!obj.geometry?.hasAttribute('finishId')) return
    const mat = obj.material
    mat.customProgramCacheKey = () => (eco ? 'boat-simple' : 'boat-probe')
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms)
      const vars = 'varying float vFinish; varying vec3 vSite, vDeck;\n'
      shader.vertexShader =
        vars +
        'attribute float finishId;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
        vFinish=finishId;
        vSite=(modelMatrix*vec4(position,1.)).xyz;
        vDeck=position;`,
        )
      shader.fragmentShader =
        vars +
        (eco ? '#define SIMPLE_FINISH\n' : '') +
        `
      uniform samplerCube marinaProbe;
      uniform sampler2D detailNoise;
      uniform vec3 skyEdge,skyTop,sunDir,directTint;
      uniform float evening,clockTime,planks,caulk,helmHeight;
      uniform vec2 helmXZ;
      ` +
        shader.fragmentShader.replace(
          '#include <envmap_fragment>',
          finishShader,
        )
    }
  })
  return () => probe?.dispose()
}
