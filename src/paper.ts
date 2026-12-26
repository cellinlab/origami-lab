import { BufferAttribute, BufferGeometry, DoubleSide, Mesh, ShaderMaterial, Vector3 } from 'three'
import type { Lesson } from './lesson.ts'
const vertexShader = `
attribute vec3 bary;
attribute vec3 seam;
attribute vec3 shade;
varying vec3 vBary, vSeam, vNormal;
varying vec2 vUv;
varying float light, strain;
void main(){
  vUv=uv;
  vBary=bary;
  vSeam=seam;
  vNormal=normalMatrix*normal;
  light=shade.x;
  strain=shade.z;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
  // Only break depth ties in the display. No offsets in the model.
  gl_Position.z-=shade.y*0.00000065;
}`
const fragmentShader = `
varying vec3 vBary, vSeam, vNormal;
varying vec2 vUv;
varying float light, strain;
float grain(vec2 p) {
  vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
void main(){
  vec3 n=gl_FrontFacing?vNormal:-vNormal;
  float key=dot(n,normalize(vec3(-.42,.83,.53)));
  float factor=clamp(.93+.28*key+.06*vUv.y+light,.34,1.37);
  vec3 red=vec3(.94,.151,.094);
  if(!gl_FrontFacing) red=vec3(1.,.26,.18);
  vec3 color=red*factor+vec3(.26,.45,.42)*max(0.,factor-1.);
  if(strain>=0.){
    vec3 map=strain>.1?vec3(.54,.067,.17):strain>.02?vec3(.898,.247,.114):
      strain>.005?vec3(1.,.698,.212):vec3(.90,.882,.843);
    color=map*clamp(factor,.62,1.08);
  }
  vec3 d=vBary/max(fwidth(vBary),vec3(.00001));
  vec3 line=vSeam*(.36*exp(-1.1*d)-.17*exp(-.21*d));
  color+=vec3(.7,.5,.4)*(line.x+line.y+line.z);
  float noise=grain(floor(vUv*2250.))+.7*grain(floor(vUv*vec2(250.,890.)))-.85;
  color+=noise*.048;
  gl_FragColor=vec4(color,1.);
}`

export function makePaper(lesson: Lesson) {
  const { material, triangles } = lesson
  const count = triangles.length * 3
  const neighbors = triangles.map(() => [-1, -1, -1])
  const index = new Map<string, [number, number]>()
  triangles.forEach(({ ids }, i) =>
    ids.forEach((_, j) => {
      const k = [ids[(j + 1) % 3], ids[(j + 2) % 3]].sort((a, b) => a - b).join(',')
      const pair = index.get(k)
      if (pair) {
        neighbors[i][j] = pair[0]
        neighbors[pair[0]][pair[1]] = i
      } else index.set(k, [i, j])
    }),
  )

  const geometry = new BufferGeometry()
  function attr(name: string, n = 3) {
    const a = new BufferAttribute(new Float32Array(count * n), n)
    geometry.setAttribute(name, a)
    return a
  }
  const pos = attr('position'),
    uv = attr('uv', 2),
    bary = attr('bary'),
    seam = attr('seam'),
    shade = attr('shade')
  triangles.forEach(({ ids }, i) =>
    ids.forEach((id, j) => {
      const k = 3 * i + j
      uv.setXY(k, material[id].x, material[id].y)
      bary.setXYZ(k, +(j === 0), +(j === 1), +(j === 2))
    }),
  )
  const mesh = new Mesh(
    geometry,
    new ShaderMaterial({ vertexShader, fragmentShader, side: DoubleSide }),
  )
  mesh.frustumCulled = false
  const normals = triangles.map(() => new Vector3())
  function update(p: Vector3[], step: number, eye: Vector3, heat = false) {
    const strain = heat ? lesson.strain?.(p, step) : undefined
    const atlas = lesson.grid?.(step)
    if (atlas) {
      triangles.forEach(({ ids }, i) =>
        ids.forEach((id, j) => uv.setXY(3 * i + j, atlas[id].x, atlas[id].y)),
      )
      uv.needsUpdate = true
    }
    triangles.forEach(({ ids }, i) =>
      ids.forEach((id, j) => pos.setXYZ(3 * i + j, ...p[id].toArray())),
    )
    pos.needsUpdate = true
    geometry.computeVertexNormals()
    normals.forEach((n, i) => n.fromBufferAttribute(geometry.getAttribute('normal'), 3 * i))
    triangles.forEach(({ ids }, i) => {
      const n = normals[i]
      const edges = neighbors[i].map((other, j) => {
        if (other < 0) return 1.4
        const dot = normals[other].dot(n)
        if (dot < 0.99999) return Math.min(1.6, Math.sqrt(1 - dot) * 1.6)
        if (atlas) return 0
        return lesson.crease(material[ids[(j + 1) % 3]], material[ids[(j + 2) % 3]], step)
      })
      const [tone, depth] = lesson.surface(i, step, eye, n)
      for (let j = 0; j < 3; j++) {
        seam.setXYZ(i * 3 + j, edges[0], edges[1], edges[2])
        shade.setXYZ(i * 3 + j, tone, depth, strain?.[i] ?? -1)
      }
    })
    seam.needsUpdate = shade.needsUpdate = true
  }
  return {
    mesh,
    update,
    dispose() {
      geometry.dispose()
      mesh.material.dispose()
    },
  }
}
