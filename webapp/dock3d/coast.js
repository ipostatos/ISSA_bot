import * as T from '../vendor/three/three.module.min.js'

// The shore is outside the exercise area. Bake window relief, shutters,
// awnings and distant foliage into a single small atlas, once per scene.
function paintAtlas(rng, lights) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 512
  const ctx = canvas.getContext('2d')
  function rect(c, x, y, w, h) {
    ctx.fillStyle = c
    ctx.fillRect(x, y, w, h)
  }
  function dot(c, x, y, r) {
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fillStyle = c
    ctx.fill()
  }
  const shade = ['#1b5148', '#33626b', '#64463b', '#566c65']
  for (let i = 0; i < 16; i++) {
    ctx.save()
    ctx.translate((i % 4) * 128, Math.floor(i / 4) * 128)
    ctx.beginPath()
    ctx.rect(2, 2, 124, 124)
    ctx.clip()
    if (i < 12) {
      const shop = i >= 8
      const color = shade[i % 4]
      const w = shop ? 80 : 54
      const x = 64 - w / 2
      const on = lights && ((i >= 4 && i < 8) || i > 9)
      rect('#35200f55', x - 3, 13, w + 13, 103)
      rect('#f1e4ce', x - 5, 10, w + 10, 100)
      rect('#40342b', x, 14, w, 94)
      const pane = ctx.createLinearGradient(0, 16, 0, 103)
      pane.addColorStop(0, on ? '#ff8b38' : '#12252b')
      pane.addColorStop(0.4, on ? '#ffea94' : '#35515b')
      pane.addColorStop(1, on ? '#ffb251' : '#182227')
      rect(pane, x + 4, 18, w - 8, 86)
      rect('#17232677', x + 2, 18, w - 4, 9)
      rect('#543d31', 62, 17, 4, 91)
      rect('#453831', x + 2, 45, w - 4, 3)
      if (!shop) {
        for (const offset of [9, 95]) {
          rect('#2b211b66', offset + 3, 19, 24, 90)
          rect(color, offset, 14, 24, 92)
          for (let j = 20; j < 103; j += 6)
            rect('#0a161c66', offset + 3, j, 18, 3)
        }
        rect('#564330', x - 8, 113, w + 16, 3)
        rect('#ffe9ca', x - 8, 107, w + 16, 6)
        if (i % 2 === 0) {
          rect('#423d36', 19, 77, 90, 4)
          for (let j = 20; j < 113; j += 9) rect('#393434', j, 80, 2, 29)
          rect('#f5e1c4', 13, 107, 102, 7)
          for (let j = 0; j < 20; j++)
            dot(
              j % 5 ? '#426134' : '#c44146',
              30 + rng() * 68,
              91 + rng() * 10,
              4 + rng() * 4,
            )
        }
      } else {
        rect('#1a181744', 7, 33, 114, 31)
        const canopy = ['#bc533e', '#2d7068', '#c38135', '#803e36'][i % 4]
        for (let j = 0; j < 11; j++) {
          rect(j % 2 ? '#f7e6bf' : canopy, 9 + j * 10, 20, 10, 26)
          rect('#30161144', 9 + j * 10, 38, 10, 8)
        }
      }
    } else {
      // Umbrella pines and cypresses. Two crossed silhouettes per tree
      // retain their shape when orbiting the basin.
      const narrow = i % 2 === 1
      rect('#503c28', 61, 47, 6, 78)
      for (let j = 0; j < 55; j++) {
        const a = rng() * Math.PI * 2
        const u = Math.sqrt(rng())
        const x = 64 + Math.cos(a) * u * (narrow ? 29 : 48)
        const y = (narrow ? 59 : 43) + Math.sin(a) * u * (narrow ? 46 : 24)
        if (!narrow && j % 3 === 0) {
          ctx.beginPath()
          ctx.moveTo(64, 97)
          ctx.lineTo(x, y)
          ctx.lineWidth = 2
          ctx.strokeStyle = '#594830'
          ctx.stroke()
        }
        for (let k = 0; k < 14; k++) {
          const dx = (rng() - 0.5) * 18,
            dy = (rng() - 0.5) * 15
          const c =
            dy > 3
              ? '#1a3830'
              : dx > 2
                ? '#34583b'
                : narrow
                  ? '#416134'
                  : '#6d853a'
          dot(c, x + dx, y + dy, 2 + rng() * 6)
        }
      }
    }
    ctx.restore()
  }
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  return map
}

export function coastline(rng, lights) {
  const pos = [],
    uv = [],
    index = []
  function quad(tile, x, y, z, dx, dz, dy) {
    const base = pos.length / 3
    const u = (tile % 4) * 0.25,
      v = 1 - Math.floor(tile / 4) * 0.25,
      g = 0.004
    pos.push(
      x - dx,
      y,
      z - dz,
      x + dx,
      y,
      z + dz,
      x + dx,
      y + dy,
      z + dz,
      x - dx,
      y + dy,
      z - dz,
    )
    uv.push(
      u + g,
      v - 0.25 + g,
      u + 0.25 - g,
      v - 0.25 + g,
      u + 0.25 - g,
      v - g,
      u + g,
      v - g,
    )
    index.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }
  function facade(x, y, z, w, h, l) {
    const floors = Math.floor(h / 2.75)
    const style = Math.floor(rng() * 4)
    for (let i = 0; i < floors; i++) {
      const shop = i === 0 && rng() < 0.64
      const y0 = y + (h * i) / floors + (shop ? 0 : 0.31)
      const height = shop ? 2.84 : 2.33
      const tile = () =>
        shop ? 8 + style : style + (lights && rng() < 0.37 ? 4 : 0)
      for (const s of [-1, 1]) {
        for (const col of [-1, 0, 1])
          quad(
            tile(),
            x + w * 0.31 * col,
            y0,
            z + s * (l * 0.5 + 0.055),
            Math.min(w * 0.16, 1.25),
            0,
            height,
          )
        for (const col of [-1, 1])
          quad(
            tile(),
            x + s * (w * 0.5 + 0.055),
            y0,
            z + col * l * 0.236,
            0,
            Math.min(l * 0.23, 1.24),
            height,
          )
      }
    }
  }
  function tree(x, y, z, size) {
    const kind = Math.floor(rng() * 4),
      w = size * (kind % 2 ? 0.18 : 0.47)
    quad(12 + kind, x, y, z, w, 0, size)
    quad(12 + kind, x, y, z, 0, w, size)
  }
  function build() {
    const geo = new T.BufferGeometry()
    geo.setIndex(index)
    geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
    geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
    geo.computeVertexNormals()
    const mat = new T.MeshLambertMaterial({
      map: paintAtlas(rng, lights),
      alphaTest: 0.33,
      side: T.DoubleSide,
    })
    if (lights)
      mat.onBeforeCompile = (shader) => {
        // Only amber panes emit light. Foliage and wood stay in shadow.
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          `
        float lit=smoothstep(.72,.97,diffuseColor.r)*smoothstep(.17,.48,diffuseColor.r-diffuseColor.b);
        totalEmissiveRadiance+=diffuseColor.rgb*lit;
      `,
        )
      }
    return new T.Mesh(geo, mat)
  }
  return { facade, tree, build }
}
