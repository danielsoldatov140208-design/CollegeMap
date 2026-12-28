import { original, type Floor } from './data/floors.ts'
import type { Layout, Plan, Room } from './plan.ts'

export type Project = { version: 3; demo: boolean; floors: Floor[] }
export const blank = (): Layout => ({
  rooms: [],
  doors: [],
  extraWalls: [],
  stairs: [],
  entrance: { x: 0, y: 0 },
})
export function initial(demo = false): Project {
  if (!demo) return { version: 3, demo, floors: structuredClone(original) }
  return {
    version: 3,
    demo,
    floors: [1, 2].map((level) => ({
      level,
      note: 'Демонстрационный этаж · Не план колледжа',
      layout: {
        entrance: { x: 2, y: 6 },
        extraWalls: [],
        doors: [
          [12, 5, 'y', 2],
          [20, 5, 'y', 2],
        ],
        rooms: [
          {
            id: 'hall',
            name: level === 1 ? 'Тестовый холл' : 'Тестовая студия',
            zone: 'Демо',
            kind: 'Холлы',
            rect: [0, 1, 12, 11],
          },
          { id: 'pass', name: 'Коридор', zone: 'Демо', kind: 'Проходы', rect: [12, 4, 20, 8] },
          { id: 'stair', name: 'Тестовая лестница', zone: 'Демо', kind: 'Лестницы', rect: [20, 1, 28, 11] },
        ],
        stairs: [{ room: 'stair', steps: 8, to: level === 1 ? { room: 'stair', level: 2 } : null }],
      },
    })),
  }
}
function check(value: unknown, message: string): asserts value {
  if (!value) throw Error(message)
}
const integer = (n: number, max = 300) => Number.isInteger(n) && n >= 0 && n <= max
const label = (x: unknown) => typeof x === 'string' && x.length <= 300 && !/[<>\x00-\x1f]/.test(x)
const id = (x: unknown) => typeof x === 'string' && /^[a-z0-9_-]{1,50}$/i.test(x)
const rect = (r: number[]) =>
  Array.isArray(r) && r.length === 4 && r.every((n) => integer(n)) && r[2] > r[0] && r[3] > r[1]
export function validate(p: Project) {
  check(
    p &&
      p.version === 3 &&
      typeof p.demo === 'boolean' &&
      Array.isArray(p.floors) &&
      p.floors.length >= 1 &&
      p.floors.length <= 10,
    'Нужен проект CollegeMap версии 3 с 1–10 этажами',
  )
  let area = 0,
    segments = 0
  p.floors.forEach((f, i) => {
    check(
      f && f.level === i + 1 && label(f.note) && (!('scan' in f) || f.scan === './second.png'),
      'Неверная запись этажа ' + (i + 1),
    )
    if (f.image) {
      const { width, x, y, src, opacity } = f.image
      check(
        typeof src === 'string' &&
          /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(src) &&
          [width, x, y, opacity].every(Number.isFinite) &&
          width >= 1 &&
          width <= 600 &&
          Math.abs(x) <= 600 &&
          Math.abs(y) <= 600 &&
          opacity >= 0 &&
          opacity <= 1,
        'Неверная подложка',
      )
    }
    const l = f.layout
    if (l === undefined) return
    check(
      l &&
        Array.isArray(l.rooms) &&
        l.rooms.length <= 200 &&
        Array.isArray(l.stairs) &&
        l.stairs.length <= 200 &&
        Array.isArray(l.doors) &&
        Array.isArray(l.extraWalls),
      'Не хватает массивов планировки',
    )
    check(l.doors.length + l.extraWalls.length <= 1000, 'Слишком много отрезков')
    const ids = new Set<string>()
    for (const r of l.rooms) {
      check(
        r &&
          id(r.id) &&
          !ids.has(r.id) &&
          label(r.kind) &&
          r.kind.trim() &&
          label(r.name) &&
          r.name.trim() &&
          label(r.zone) &&
          label(r.number ?? '') &&
          (r.numberProvisional === undefined || typeof r.numberProvisional === 'boolean') &&
          rect(r.rect),
        'Проверьте ID, название, тип и границы помещений',
      )
      ids.add(r.id)
      area += (r.rect[2] - r.rect[0]) * (r.rect[3] - r.rect[1])
    }
    for (const s of [...l.doors, ...l.extraWalls]) {
      check(
        Array.isArray(s) &&
          s.length === 4 &&
          integer(s[0]) &&
          integer(s[1]) &&
          ['x', 'y'].includes(s[2]) &&
          integer(s[3]) &&
          s[3] > 0 &&
          s[s[2] === 'x' ? 0 : 1] + s[3] <= 300,
        'Ошибочная запись двери или стены',
      )
      segments += s[3]
    }
    const e = l.entrance
    check(
      e &&
        integer(e.x) &&
        integer(e.y) &&
        (!('stairs' in e) || rect(e.stairs!)) &&
        (e.steps === undefined || (integer(e.steps, 40) && e.steps > 0)),
      'Ошибка входа',
    )
    const used = new Set()
    for (const s of l.stairs) {
      check(
        s &&
          ids.has(s.room) &&
          !used.has(s.room) &&
          integer(s.steps, 40) &&
          s.steps > 0 &&
          (s.to === null ||
            (s.to && integer(s.to.level, 10) && s.to.level > 0 && s.to.level !== f.level && id(s.to.room))),
        'Ошибка лестницы',
      )
      used.add(s.room)
    }
  })
  check(area <= 30000 && segments <= 5000, 'Превышен лимит площади или длины стен')
  return p
}
export function parse(text: string) {
  check(text.length <= 4000000, 'JSON больше 4 МБ')
  let p
  try {
    p = JSON.parse(text)
  } catch {
    throw Error('Не удалось разобрать JSON')
  }
  return validate(p)
}
export const storageKey = (demo: boolean) => 'CollegeMap/v5-audit/' + (demo ? 'example' : 'project')
export function load(demo: boolean) {
  const text = localStorage.getItem(storageKey(demo))
  if (!text) return initial(demo)
  const result = parse(text)
  check(result.demo === demo, 'Ошибка хранилища')
  return result
}

export type Leg = { index: number; start: Room; end: Room; points: number[][] }
// Переход лестницы двусторонний. Внутри этажа используем обычный поиск пути.
export function journey(
  plans: (Plan | undefined)[],
  a: number,
  start: Room,
  b: number,
  end: Room,
  fromEntrance = false,
) {
  const links: { index: number; room: Room; next: number; target: Room }[] = []
  plans.forEach((plan, i) => {
    for (const s of plan?.data.stairs ?? []) {
      if (!s.to) continue
      const j = s.to.level - 1,
        r = plan!.rooms.find((r) => r.id === s.room),
        t = plans[j]?.rooms.find((r) => r.id === s.to!.room)
      if (r && t && plans[j]?.data.stairs.some((v) => v.room === t.id)) {
        links.push({ index: i, room: r, next: j, target: t }, { index: j, room: t, next: i, target: r })
      }
    }
  })
  const todo = [{ index: a, room: start, legs: [] as Leg[] }],
    visited = new Set<Room>()
  for (const { index, room, legs } of todo) {
    if (visited.has(room)) continue
    visited.add(room)
    const plan = plans[index]!
    const origin = fromEntrance && legs.length === 0 ? undefined : room
    if (index === b) {
      const points = plan.path(end, origin)
      if (points.length) return [...legs, { index, start: room, end, points }]
    }
    for (const link of links)
      if (link.index === index && !visited.has(link.target)) {
        const points = plan.path(link.room, origin)
        if (points.length)
          todo.push({
            index: link.next,
            room: link.target,
            legs: [...legs, { index, start: room, end: link.room, points }],
          })
      }
  }
  return []
}
