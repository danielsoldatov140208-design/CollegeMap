export type Rect = [number, number, number, number]
export type Segment = [number, number, 'x' | 'y', number]
type Space = {
  id: string
  name: string
  number?: string
  numberProvisional?: boolean
  zone: string
  rect: Rect
  kind: string
}
export type Layout = {
  rooms: Space[]
  doors: Segment[]
  extraWalls: Segment[]
  stairs: { room: string; steps: number; to: null | { level: number; room: string } }[]
  entrance: { x: number; y: number; stairs?: Rect; steps?: number }
}
export type Room = Space & { x: number; y: number }
export const stride = 10000
export const key = (x: number, y: number) => Math.floor(x) + Math.floor(y) * stride
export function compile(data: Layout) {
  const issues: string[] = []
  const cells = new Map<number, Room>(),
    walls = new Map<string, Rect>()
  const rooms = data.rooms.map((space) => {
    const [a, b, c, d] = space.rect
    if (!space.rect.every(Number.isInteger) || a < 0 || b < 0 || a >= c || b >= d || c >= stride - 1)
      throw Error(space.id)
    const room = { ...space, x: (a + c) / 2, y: (b + d) / 2 }
    for (let x = a; x < c; x++)
      for (let y = b; y < d; y++) {
        if (cells.has(key(x, y))) {
          const msg = 'Пересечение: ' + space.name + ' и ' + cells.get(key(x, y))!.name
          if (!issues.includes(msg)) issues.push(msg)
          continue
        }
        cells.set(key(x, y), room)
      }
    return room
  })
  if (new Set(rooms.map((r) => r.id)).size !== rooms.length) throw Error('Повтор ID')
  for (const stair of data.stairs) if (!rooms.some((r) => r.id === stair.room)) throw Error(stair.room)
  function edges(k: number) {
    const x = k % stride,
      y = Math.floor(k / stride)
    return [
      [1, x + 1, y, 0],
      [-1, x, y, 0],
      [stride, x, y + 1, 1],
      [-stride, x, y, 1],
    ]
  }
  for (const [k, r] of cells)
    for (const [dk, a, b, h] of edges(k)) {
      const other = cells.get(k + dk)
      if (other === r || (other?.kind === 'Проходы' && r.kind === 'Проходы')) continue
      walls.set([a, b, h].join(), [a, b, a + h, b + 1 - h])
    }
  const invalidSegments = new Set<Segment>()
  const openDoors = new Set<string>()
  function segment(piece: Segment, open: boolean) {
    const [x, y, axis, n] = piece
    const before = issues.length
    const h = Number(axis === 'x')
    for (let i = 0; i < n; i++) {
      const a = x + i * h,
        b = y + i * (1 - h),
        id = [a, b, h].join()
      const left = cells.has(key(a - 1 + h, b - h)),
        right = cells.has(key(a, b))
      const stairs = data.entrance.stairs
      const outside = stairs && h && b === stairs[1] && a >= stairs[0] && a < stairs[2] && left
      if (!open) {
        if (!left || !right) issues.push('Перегородка вне пола · ' + [a, b])
        else walls.set(id, [a, b, a + h, b + 1 - h])
      } else if (!walls.has(id)) issues.push('Нет стены для двери · ' + [a, b])
      else if (!(left && right) && !outside) issues.push('Дверь в пустоту · ' + [a, b])
      else {
        walls.delete(id)
        openDoors.add(id)
      }
    }
    if (before !== issues.length) invalidSegments.add(piece)
  }
  data.extraWalls.forEach((s) => segment(s, false))
  data.doors.forEach((s) => segment(s, true))
  const boundary = new Set<number>()
  for (const [a, b, c] of walls.values()) {
    boundary.add(key(a, b))
    boundary.add(key(a - Number(c === a), b - Number(c !== a)))
  }
  const entry = key(data.entrance.x, data.entrance.y)
  if (!cells.has(entry)) issues.push('Вход вне плана')
  const ext = data.entrance.stairs
  const openEntry =
    !ext ||
    (data.entrance.y === ext[1] - 1 &&
      data.entrance.x >= ext[0] &&
      data.entrance.x < ext[2] &&
      !walls.has([data.entrance.x, ext[1], 1].join()))
  if (!openEntry) issues.push('Главный вход перекрыт')
  let cached = -1
  const prev = new Map<number, number>()
  function search(start: number) {
    if (cached === start) return
    prev.clear()
    if (!cells.has(start)) {
      cached = start
      return
    }
    prev.set(start, -1)
    const dist = new Map([[start, 0]]),
      pending = new Set([start])
    while (pending.size) {
      let k = -1,
        best = Infinity
      for (const q of pending)
        if (dist.get(q)! < best) {
          best = dist.get(q)!
          k = q
        }
      pending.delete(k)
      for (const [d, a, b, h] of edges(k)) {
        const next = k + d
        if (walls.has([a, b, h].join()) || !cells.has(next)) continue
        const cost =
          best + 1 + (boundary.has(next) ? 2 : 0) + (k !== start && k - prev.get(k)! !== d ? 0.3 : 0)
        if (cost < (dist.get(next) ?? Infinity)) {
          dist.set(next, cost)
          pending.add(next)
          prev.set(next, k)
        }
      }
    }

    cached = start
  }
  search(entry)
  const inaccessible = rooms.filter((r) => !prev.has(key(r.x, r.y)) || !openEntry)
  for (const r of inaccessible) issues.push('Нет пути от входа · ' + r.name)
  if (prev.size < cells.size && !inaccessible.length) issues.push('Часть пола недоступна')
  function path(r: Room, from?: Room) {
    search(from ? key(from.x, from.y) : entry)
    if (!prev.has(key(r.x, r.y)) || (!from && !openEntry)) return []
    const route: number[][] = []
    for (let k = key(r.x, r.y); k !== -1; k = prev.get(k)!)
      route.unshift([(k % stride) + 0.5, Math.floor(k / stride) + 0.5])
    if (!from && data.entrance.stairs) route.unshift([data.entrance.x + 0.5, data.entrance.stairs[3]])
    return route
  }
  const all = rooms.map((r) => r.rect)
  const bounds = [
    Math.min(...all.map((r) => r[0])),
    Math.min(...all.map((r) => r[1])),
    Math.max(...all.map((r) => r[2])),
    Math.max(...all.map((r) => r[3])),
  ]
  if (data.entrance.stairs) bounds[3] = Math.max(bounds[3], data.entrance.stairs[3])
  return {
    rooms,
    cells,
    walls,
    path,
    data,
    bounds,
    entry,
    issues,
    inaccessible,
    edges,
    invalidSegments,
    openDoors,
  }
}
export type Plan = ReturnType<typeof compile>
