import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { floors } from './data/floors'
import { compile, type Plan, type Room } from './plan'

const canvas = document.querySelector('canvas')!
const gl = canvas.getContext('webgl2', { alpha: true, antialias: true })
function fallback() {
  location.replace(import.meta.env.MODE === 'pages' ? './webgl.html' : './classic/index.html')
}
if (!gl) {
  fallback()
  await new Promise(() => {})
}
canvas.addEventListener('webglcontextlost', fallback)
const renderer = new T.WebGLRenderer({ canvas, context: gl!, alpha: true, antialias: true })
renderer.shadowMap.enabled = true
renderer.shadowMap.type = T.PCFShadowMap
renderer.toneMapping = T.NeutralToneMapping
renderer.toneMappingExposure = 1.04
renderer.shadowMap.autoUpdate = false
const stackedPlan = new T.Scene()
export const levelColors = ['#23436c', '#963d72', '#237c72', '#a65a12', '#5a4297']
const scene = new T.Scene(),
  camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 800)
const sun = new T.DirectionalLight(0xfff6e7, 2.12)
sun.castShadow = true
sun.shadow.mapSize.set(1536, 1536)
sun.shadow.bias = -0.00035
sun.shadow.normalBias = 0.035
sun.shadow.radius = 4
scene.add(sun, sun.target, new T.HemisphereLight(0xf5f9ff, 0xb9c7d7, 1.78))
const fill = new T.DirectionalLight(0xe1edff, 0.52)
fill.position.set(-4, 3, -1)
scene.add(fill)

function makeFloor(plan: Plan) {
  const group = new T.Group(),
    tiles = new Map<Room, T.Mesh<T.BoxGeometry, T.MeshStandardMaterial>>()
  const batches = new Map<number, T.BufferGeometry[]>()
  function block(
    a: number,
    b: number,
    c: number,
    d: number,
    base: number,
    height: number,
    color: number,
    r = 0.05,
  ) {
    const geom = new RoundedBoxGeometry(c - a, height, d - b, 1, r)
    geom.translate((a + c) / 2, base + height / 2, (b + d) / 2)
    if (!batches.has(color)) batches.set(color, [])
    batches.get(color)!.push(geom)
  }
  const colors = new Map<Room, number>()
  const palette: Record<string, number> = {
    Холлы: 0xd6e5ec,
    Проходы: 0xdbe4ed,
    Лестницы: 0xcedaf0,
    Санузлы: 0xc5e4df,
    Питание: 0xeadbc6,
  }
  for (const room of plan.rooms) {
    const [a, b, c, d] = room.rect
    const color = palette[room.kind] ?? 0xc3cfdc
    colors.set(room, color)
    const tile = new T.Mesh(
      new T.BoxGeometry(c - a, 1, d - b),
      new T.MeshStandardMaterial({ color, roughness: 0.93 }),
    )
    tile.position.set((a + c) / 2, -0.5, (b + d) / 2)
    tile.receiveShadow = true
    tiles.set(room, tile)
    group.add(tile)
  }
  const { walls, data } = plan
  // Расстояние до ближайшей стены даёт мягкое затенение по краям пола.
  for (const [room, tile] of tiles) {
    const [x, y, u, v] = room.rect,
      res = 9
    const width = (u - x) * res,
      height = (v - y) * res
    const pixels = new Uint8Array(width * height * 4).fill(255)
    for (const [a, b, c, d] of walls.values()) {
      if (c < x - 1 || d < y - 1 || a > u + 1 || b > v + 1) continue
      for (let j = Math.max(0, (b - y - 2) * res); j < Math.min(height, (d - y + 2) * res); j++)
        for (let i = Math.max(0, (a - x - 2) * res); i < Math.min(width, (c - x + 2) * res); i++) {
          const px = x + (i + 0.5) / res,
            py = y + (j + 0.5) / res
          const distance = Math.hypot(Math.max(a - px, 0, px - c), Math.max(b - py, 0, py - d))
          const k = 4 * (j * width + i)
          const shade = Math.min(pixels[k], 255 - 91 * Math.exp(-distance * 1.65))
          pixels[k] = pixels[k + 1] = pixels[k + 2] = shade
        }
    }
    const tex = new T.DataTexture(pixels, width, height)
    tex.flipY = true
    tex.magFilter = tex.minFilter = T.LinearFilter
    tex.needsUpdate = true
    tile.material.map = tex
  }
  for (const [a, b, c, d] of walls.values()) {
    const dx = c - a,
      dy = d - b
    if (walls.has([a - dx, b - dy, dx].join())) continue
    let x = c,
      y = d
    while (walls.has([x, y, dx].join())) {
      x += dx
      y += dy
    }
    block(a - 0.225, b - 0.225, x + 0.225, y + 0.225, -0.06, 2.36 + dx * 0.003, 0xffffff, 0.075)
  }
  // Recessed frames mark valid doors while leaving the walking surface clear.
  for (const [x, y, axis, length] of data.doors) {
    const alongX = axis === 'x'
    const open = (i: number) =>
      plan.openDoors.has([x + (alongX ? i : 0), y + (alongX ? 0 : i), Number(alongX)].join())
    let start = 0
    while (start < length) {
      if (!open(start)) {
        start++
        continue
      }
      let end = start + 1
      while (end < length && open(end)) end++
      const frame = (a: number, b: number, height: number, shade: number) => {
        if (alongX) block(x + a, y - 0.22, x + b, y + 0.22, 0, height, shade, 0.025)
        else block(x - 0.22, y + a, x + 0.22, y + b, 0, height, shade, 0.025)
      }
      frame(start, end, 0.034, 0xa8bacb)
      frame(start + 0.15, start + 0.26, 2.02, 0x9aabbf)
      frame(end - 0.26, end - 0.15, 2.02, 0x9aabbf)
      start = end
    }
  }
  const entry = data.entrance
  if (entry.stairs) {
    const [a, b, c, d] = entry.stairs,
      n = entry.steps ?? 7,
      step = (d - b) / n
    for (let i = 0; i < n; i++) {
      const top = -(i * 1.35) / n
      block(a, b + i * step, c, b + (i + 1) * step, -1.65, 1.65 + top, 0xe4eaf3)
      block(a + 0.42, b + (i + 1) * step - 0.09, c - 0.42, b + (i + 1) * step, top, 0.026, 0xb0c0d1, 0.009)
    }
    for (const x of [a, c - 0.42]) block(x, b, x + 0.42, d, -1.65, 1.97, 0xfafcff)
  }
  for (const stair of data.stairs) {
    const [a, b, c, d] = plan.rooms.find((r) => r.id === stair.room)!.rect
    if (c - a < 2 || d - b < 2) continue
    const n = stair.steps,
      step = (d - b - 1) / n
    for (let i = 0; i < n; i++)
      block(
        a + 0.75,
        d - 0.5 - (i + 1) * step,
        c - 0.75,
        d - 0.5 - i * step,
        0,
        (1.8 * (i + 1)) / n,
        0xe9eef7,
      )
  }
  for (const [color, items] of batches) {
    const mesh = new T.Mesh(mergeGeometries(items), new T.MeshStandardMaterial({ color, roughness: 0.9 }))
    mesh.castShadow = mesh.receiveShadow = true
    group.add(mesh)
    items.forEach((g) => g.dispose())
  }
  // Мягкая контактная тень под плитой, вычисляется один раз по маске пола.
  const [x, y, u, v] = plan.bounds,
    pad = 5,
    res = 5
  const w = Math.ceil((u - x + 2 * pad) * res),
    h = Math.ceil((v - y + 2 * pad) * res)
  const mask = new Float32Array(w * h),
    tmp = mask.slice()
  for (const [a, b, c, d] of [...plan.rooms.map((r) => r.rect), ...(entry.stairs ? [entry.stairs] : [])]) {
    for (let j = (b - y + pad) * res; j < (d - y + pad) * res; j++)
      mask.fill(95, j * w + (a - x + pad) * res, j * w + (c - x + pad) * res)
  }
  for (let n = 0; n < 3; n++) {
    for (let j = 0; j < h; j++)
      for (let i = 5; i < w - 5; i++)
        for (let k = -5; k <= 5; k++) tmp[j * w + i] += mask[j * w + i + k] / 11
    mask.fill(0)
    for (let j = 5; j < h - 5; j++)
      for (let i = 0; i < w; i++) for (let k = -5; k <= 5; k++) mask[j * w + i] += tmp[(j + k) * w + i] / 11
    tmp.fill(0)
  }
  const rgba = new Uint8Array(w * h * 4)
  mask.forEach((a, i) => rgba.set([255, 255, 255, a], 4 * i))
  const texture = new T.DataTexture(rgba, w, h)
  texture.flipY = true
  texture.magFilter = T.LinearFilter
  texture.needsUpdate = true
  const shadow = new T.Mesh(
    new T.PlaneGeometry(w / res, h / res),
    new T.MeshBasicMaterial({ map: texture, color: 0x344f77, transparent: true, depthWrite: false }),
  )
  shadow.rotation.x = -Math.PI / 2
  shadow.position.set((x + u) / 2 - 0.5, -1.66, (y + v) / 2 + 0.4)
  group.add(shadow)
  scene.add(group)
  const lines: number[] = []
  const distances: number[] = []
  const addEdge = ([a, b, c, d]: number[]) => {
    lines.push(a, 0, b, c, 0, d)
    const phase = a + b
    distances.push(phase, phase + Math.hypot(c - a, d - b))
  }
  for (const wall of plan.walls.values()) addEdge(wall)
  for (const stair of plan.data.stairs) {
    const [a, b, c, d] = plan.rooms.find((room) => room.id === stair.room)!.rect
    addEdge([a, b, c, b])
    addEdge([c, b, c, d])
    addEdge([c, d, a, d])
    addEdge([a, d, a, b])
    addEdge([a, b, c, d])
  }
  const outlineGeometry = new T.BufferGeometry()
  outlineGeometry.setAttribute('position', new T.Float32BufferAttribute(lines, 3))
  outlineGeometry.setAttribute('lineDistance', new T.Float32BufferAttribute(distances, 1))
  const outline = new T.LineSegments(
    outlineGeometry,
    new T.LineDashedMaterial({
      depthTest: false,
      depthWrite: false,
      transparent: true,
      opacity: 0.84,
      dashSize: 0.7,
      gapSize: 1.5,
    }),
  )
  stackedPlan.add(outline)
  return { plan, group, tiles, colors, outline }
}
export const models = floors.map((f) => (f.layout ? makeFloor(compile(f.layout)) : null))
export const cam = {
  angle: 0.24,
  tilt: 0.76,
  zoom: 1,
  x: 50,
  y: 19,
  offset: 0,
  stack: 0,
  gap: 12,
  level: 0,
  second: false,
  route: false,
  selected: null as Room | null,
  hover: null as Room | null,
}
const current = { ...cam }
export const active = () => models[cam.level]!
function createAxis() {
  const line = new T.Line(
    new T.BufferGeometry(),
    new T.LineDashedMaterial({
      color: 0x7695c2,
      dashSize: 1,
      gapSize: 0.7,
      transparent: true,
      opacity: 0.65,
    }),
  )
  scene.add(line)
  return line
}
const axes = floors.map(createAxis)
const image = document.querySelector<HTMLImageElement>('#archive')!
let w = 0,
  h = 0,
  scale = 1,
  dirty = true,
  prevLevel = -1
const ray = new T.Raycaster(),
  point = new T.Vector3()
export function project(x: number, y: number, z = 0) {
  point.set(x, z, y).project(camera)
  return [((point.x + 1) * w) / 2, ((1 - point.y) * h) / 2]
}
export function hit(x: number, y: number) {
  if (cam.second || cam.stack) return
  ray.setFromCamera(new T.Vector2((x / w) * 2 - 1, 1 - (y / h) * 2), camera)
  const hits = ray.intersectObjects([...active().tiles.values()], false)
  return [...active().tiles].find(([, mesh]) => mesh === hits[0]?.object)?.[0]
}
export function move(dx: number, dy: number) {
  const a = current.angle
  cam.x -= (dx * Math.cos(a) + (dy / current.tilt) * Math.sin(a)) / scale
  cam.y -= (-dx * Math.sin(a) + (dy / current.tilt) * Math.cos(a)) / scale
}
const route = new T.Group()
scene.add(route)
let started = 0
export function trace(points: number[][] = []) {
  for (const child of route.children) {
    const mesh = child as T.Mesh
    mesh.geometry.dispose()
    ;(mesh.material as T.Material).dispose()
  }
  route.clear()
  if (!points.length) return
  if (points.length === 1) points = [points[0], [points[0][0] + 0.01, points[0][1]]]
  const nodes = points.map(([x, y]) => new T.Vector3(x, 0.14, y))
  const curve = new T.CurvePath<T.Vector3>()
  for (let i = 1; i < nodes.length; i++) curve.add(new T.LineCurve3(nodes[i - 1], nodes[i]))
  const steps = Math.max(50, nodes.length * 5)
  for (const [radius, color] of [
    [0.394, 0xffffff],
    [0.26, 0x165af4],
  ]) {
    const mesh = new T.Mesh(
      new T.TubeGeometry(curve, steps, radius, 8, false),
      new T.MeshBasicMaterial({ color, depthTest: false }),
    )
    mesh.renderOrder = radius > 0.3 ? 10 : 11
    route.add(mesh)
  }
  for (const [i, node] of [nodes[0], nodes.at(-1)!].entries()) {
    const dot = new T.Mesh(
      new T.SphereGeometry(0.65),
      new T.MeshBasicMaterial({ color: i ? 0x1748c4 : 0x10826c, depthTest: false }),
    )
    dot.position.copy(node)
    dot.renderOrder = 12
    route.add(dot)
  }
  started = performance.now()
}
let buildingBounds = [0, 0, 100, 60]
function refreshBuildingBounds() {
  const bounds = models.flatMap((model) => (model ? [model.plan.bounds] : []))
  buildingBounds = bounds.length
    ? [
        Math.min(...bounds.map((b) => b[0])),
        Math.min(...bounds.map((b) => b[1])),
        Math.max(...bounds.map((b) => b[2])),
        Math.max(...bounds.map((b) => b[3])),
      ]
    : [0, 0, 100, 60]
}
refreshBuildingBounds()
export function center() {
  const [a, b, c, d] = cam.stack ? buildingBounds : (active()?.plan.bounds ?? [0, 0, 100, 60])
  cam.x = (a + c) / 2
  cam.y = (b + d) / 2
  cam.offset = 0
}
export function levelPoint(i: number) {
  const [x, y, , v] = models[i]?.plan.bounds ?? buildingBounds
  return project(x, (y + v) / 2, (i - cam.level) * current.gap * current.stack)
}
let last = 0,
  first = true
const walkCamera = new T.PerspectiveCamera(58, 1, 0.12, 260)
const walker = new T.Mesh(new T.SphereGeometry(0.24, 12, 8), new T.MeshBasicMaterial({ color: 0x1764ff }))
scene.add(walker)
export let walking: { point: number[]; direction: number[] } | undefined
export function walkPose(point?: number[], direction?: number[]) {
  walking = point && direction ? { point, direction } : undefined
}
let smoothHeading: number | undefined
export function draw(time: number) {
  const dt = Math.min(64, time - last)
  last = time
  let moving = false
  const k =
    first || matchMedia('(prefers-reduced-motion: reduce)').matches
      ? 1
      : 1 - Math.exp(-Math.max(8, dt) / 78)
  for (const key of ['angle', 'tilt', 'zoom', 'x', 'y', 'offset', 'stack', 'gap'] as const) {
    const delta = cam[key] - current[key]
    if (Math.abs(delta) < 0.0005 || k === 1) current[key] = cam[key]
    else {
      current[key] += delta * k
      moving = true
    }
  }
  first = false
  const parent = canvas.parentElement!
  if (w !== parent.clientWidth || h !== parent.clientHeight) {
    w = parent.clientWidth
    h = parent.clientHeight
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5))
    renderer.setSize(w, h)
  }
  const { angle, tilt, zoom, x, y, offset, stack, gap } = current
  const model = active()
  const [a, b, c, d] = cam.stack ? buildingBounds : (model?.plan.bounds ?? [0, 0, 100, 60])
  const height = gap * (floors.length - 1) * stack
  const width = c - a,
    depth = d - b
  const budget = Math.max(90, h - (cam.route ? 215 : w < 550 ? 170 : 150))
  const rotatedDepth = tilt * (Math.abs(Math.sin(angle)) * width + Math.abs(Math.cos(angle)) * depth)
  const stackFromTop = stack > 0.5 && tilt > 0.997 && cam.tilt === 1
  const fit = cam.second
    ? depth + 1
    : Math.max(depth + 10, rotatedDepth + 4) + height * 0.92 * Math.sqrt(1 - tilt * tilt)
  scale = Math.max(
    0.1,
    Math.min((w - (window.innerWidth <= 680 ? 38 : 145)) / (width + 3 + stack * 9), budget / fit) * zoom,
  )
  if (cam.second) {
    image.style.width = 100 * scale + 'px'
    image.style.transform = 'translate(' + (w / 2 - x * scale) + 'px,' + (h / 2 - y * scale) + 'px)'
    return moving
  }
  const vertical = Math.sqrt(1 - tilt * tilt)
  const target = new T.Vector3(x, height / 2 - cam.level * stack * gap, y)
  camera.position
    .set(Math.sin(angle) * vertical, tilt, Math.cos(angle) * vertical)
    .multiplyScalar(220)
    .add(target)
  camera.up.set(-Math.sin(angle) * tilt, vertical, -Math.cos(angle) * tilt)
  camera.lookAt(target)
  camera.left = -w / 2 / scale
  camera.right = -camera.left
  camera.top = (h / 2 - offset) / scale
  camera.bottom = (-h / 2 - offset) / scale
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
  if (prevLevel !== cam.level) {
    prevLevel = cam.level
    dirty = true
    const cx = (a + c) / 2,
      cz = (b + d) / 2
    sun.position.set(cx + 28, 74, cz + 34)
    sun.target.position.set(cx, 0, cz)
    const size = Math.max(60, width * 0.62, depth * 0.7)
    Object.assign(sun.shadow.camera, {
      left: -size,
      right: size,
      top: size,
      bottom: -size,
      near: 1,
      far: 215,
    })
    sun.shadow.camera.updateProjectionMatrix()
    for (const line of axes) {
      line.geometry.dispose()
      line.geometry = new T.BufferGeometry().setFromPoints([
        new T.Vector3(a, 0, cz),
        new T.Vector3(c, 0, cz),
      ])
      line.computeLineDistances()
    }
  }
  axes.forEach((line, i) => {
    line.visible = stack > 0.02 && !models[i]
    line.position.y = (i - cam.level) * gap * stack
  })
  models.forEach((m, i) => {
    if (!m) return
    m.group.visible = i === cam.level || stack > 0.01
    if (stackFromTop) {
      m.outline.material.color.set(levelColors[i % levelColors.length])
      m.outline.material.scale = 1 + i * 0.31
      m.outline.material.gapSize = i === 0 ? 0 : 1.4
      m.outline.renderOrder = i
    }
    m.group.position.y = (i - cam.level) * gap * stack
    for (const [r, tile] of m.tiles)
      tile.material.color.setHex(
        r === cam.selected ? 0x77adff : r === cam.hover ? 0x99caff : m.colors.get(r)!,
      )
  })
  if (dirty || (models.filter(Boolean).length > 1 && moving)) {
    renderer.shadowMap.needsUpdate = true
    dirty = false
  }
  if (route.children.length) {
    const progress = Math.min(1, Math.max(0, (time - started - 200) / 950))
    for (const obj of route.children.slice(0, 2)) {
      const g = (obj as T.Mesh).geometry
      g.setDrawRange(0, Math.floor((g.index!.count * progress) / 48) * 48)
    }
    if (progress < 1) moving = true
  }
  walker.visible = !!walking
  route.visible = !walking
  if (walking) {
    const [x, z] = walking.point
    const [dx, dz] = walking.direction
    if (Math.hypot(dx, dz) > 0.03) {
      const heading = Math.atan2(dx, dz)
      const diff = heading - (smoothHeading ?? heading)
      smoothHeading = (smoothHeading ?? heading) + Math.atan2(Math.sin(diff), Math.cos(diff)) * 0.18
    }
    const a = smoothHeading ?? 0
    let floorHeight = 0
    const layout = model?.plan.data
    const outside = layout?.entrance.stairs
    if (outside && x >= outside[0] && x <= outside[2] && z >= outside[1] && z <= outside[3]) {
      const steps = layout?.entrance.steps ?? 7
      const step = Math.min(steps - 1, Math.floor(((z - outside[1]) * steps) / (outside[3] - outside[1])))
      floorHeight = (-1.35 * step) / steps
    }
    for (const stairs of layout?.stairs ?? []) {
      const r = layout!.rooms.find((room) => room.id === stairs.room)!
      const [a, b, c, d] = r.rect
      if (c - a < 2 || d - b < 2 || x < a + 0.75 || x > c - 0.75 || z < b + 0.5 || z > d - 0.5) continue
      const step = Math.min(stairs.steps, 1 + Math.floor(((d - 0.5 - z) * stairs.steps) / (d - b - 1)))
      floorHeight = (1.8 * step) / stairs.steps
      break
    }
    walker.position.set(x, floorHeight + 0.24, z)
    walkCamera.aspect = w / Math.max(1, h)
    walkCamera.updateProjectionMatrix()
    walkCamera.position.set(x - Math.sin(a) * 4.4, 5.2 + floorHeight * 0.25, z - Math.cos(a) * 4.4)
    walkCamera.lookAt(x + Math.sin(a) * 2.2, 0.35, z + Math.cos(a) * 2.2)
    renderer.render(scene, walkCamera)
  } else {
    smoothHeading = undefined
    renderer.render(stackFromTop ? stackedPlan : scene, camera)
  }
  return moving
}

export function updateModels(plans: (Plan | undefined)[]) {
  for (let i = 0; i < Math.max(models.length, plans.length); i++) {
    const old = models[i],
      plan = plans[i]
    if (old?.plan === plan) continue
    if (old) {
      scene.remove(old.group)
      stackedPlan.remove(old.outline)
      old.outline.geometry.dispose()
      old.outline.material.dispose()
      old.group.traverse((obj) => {
        if (obj instanceof T.Mesh) {
          obj.geometry.dispose()
          obj.material.map?.dispose()
          obj.material.dispose()
        }
      })
    }
    models[i] = plan ? makeFloor(plan) : null
  }
  models.length = plans.length
  refreshBuildingBounds()
  while (axes.length < plans.length) axes.push(createAxis())
  while (axes.length > plans.length) {
    const axis = axes.pop()!
    scene.remove(axis)
    axis.geometry.dispose()
    axis.material.dispose()
  }
  dirty = true
  prevLevel = -1
}
