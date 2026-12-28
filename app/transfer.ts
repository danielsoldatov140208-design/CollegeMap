import type { Floor } from './data/floors.ts'
import type { Rect } from './plan.ts'
import { parse, validate, storageKey, type Project } from './project.ts'

type Landing = { level: number; room: string; rect: Rect }
type Connection = { from: Landing; to: Landing }
type FloorFile = {
  format: 'CollegeMap-floor'
  version: 1
  demo: boolean
  floor: Floor
  connections: Connection[]
}

function landing(floor: Floor | undefined, room: string): Landing | undefined {
  if (!floor?.layout?.stairs.some((stair) => stair.room === room)) return
  const space = floor.layout.rooms.find((item) => item.id === room)
  if (space) return { level: floor.level, room, rect: space.rect }
}

export function exportFloor(project: Project, index: number): FloorFile {
  const floor = project.floors[index]
  const connections: Connection[] = []
  for (const source of project.floors) {
    for (const stair of source.layout?.stairs ?? []) {
      if (!stair.to || (source.level !== floor.level && stair.to.level !== floor.level)) continue
      const from = landing(source, stair.room)
      const to = landing(project.floors[stair.to.level - 1], stair.to.room)
      if (from && to) connections.push({ from, to })
    }
  }
  return { format: 'CollegeMap-floor', version: 1, demo: project.demo, floor, connections }
}

export function parseFloor(text: string): FloorFile {
  if (text.length > 4_000_000) throw Error('JSON больше 4 МБ')
  const file = JSON.parse(text) as FloorFile
  const level = file?.floor?.level
  const okLevel = (n: number) => Number.isInteger(n) && n >= 1 && n <= 10
  if (
    file?.format !== 'CollegeMap-floor' ||
    file.version !== 1 ||
    typeof file.demo !== 'boolean' ||
    !okLevel(level) ||
    !Array.isArray(file.connections) ||
    file.connections.length > 2000
  ) {
    throw Error('Нужен файл отдельного этажа CollegeMap')
  }
  validate({
    version: 3,
    demo: file.demo,
    floors: Array.from({ length: level }, (_, i) =>
      i === level - 1 ? file.floor : { level: i + 1, note: '' },
    ),
  })
  const validLanding = (end: Landing) =>
    end &&
    okLevel(end.level) &&
    /^[a-z0-9_-]{1,50}$/i.test(end.room) &&
    Array.isArray(end.rect) &&
    end.rect.length === 4 &&
    end.rect.every((n) => Number.isInteger(n) && n >= 0 && n <= 300) &&
    end.rect[0] < end.rect[2] &&
    end.rect[1] < end.rect[3]
  for (const link of file.connections) {
    if (
      !link ||
      !validLanding(link.from) ||
      !validLanding(link.to) ||
      link.from.level === link.to.level ||
      (link.from.level !== level && link.to.level !== level)
    )
      throw Error('Некорректная связь лестниц в файле')
    const local = link.from.level === level ? link.from : link.to
    if (!matches(local, landing(file.floor, local.room)))
      throw Error('Лестница связи отсутствует в файле этажа')
  }
  return file
}

function matches(expected: Landing, actual?: Landing) {
  return actual?.room === expected.room && actual.rect.every((value, i) => value === expected.rect[i])
}

export function replaceFloor(project: Project, file: FloorFile, dest: number) {
  const next = structuredClone(project)
  const floor = structuredClone(file.floor)
  const incomingBefore = exportFloor(next, Math.min(dest, next.floors.length - 1)).connections.filter(
    (link) => link.to.level === dest + 1,
  )
  floor.level = dest + 1
  next.floors[dest] = floor
  const skipped = new Set<string>()
  for (const stair of floor.layout?.stairs ?? []) {
    if (
      stair.to &&
      !file.connections.some(
        (link) => link.from.level === file.floor.level && link.from.room === stair.room,
      )
    )
      skipped.add(floor.level + ':' + stair.room)
    stair.to = null
  }
  for (const other of next.floors) {
    if (other === floor) continue
    for (const stair of other.layout?.stairs ?? []) {
      if (stair.to?.level !== floor.level) continue
      const original = incomingBefore.find(
        (link) => link.from.level === other.level && link.from.room === stair.room,
      )
      if (!original || !matches(original.to, landing(floor, stair.to.room))) {
        skipped.add(other.level + ':' + stair.room)
        stair.to = null
      }
    }
  }
  for (const link of file.connections) {
    const source = link.from.level === file.floor.level ? floor : next.floors[link.from.level - 1]
    const target = link.to.level === file.floor.level ? floor : next.floors[link.to.level - 1]
    const stair = source?.layout?.stairs.find((item) => item.room === link.from.room)
    const key = (source?.level ?? link.from.level) + ':' + link.from.room
    if (
      !stair ||
      !target ||
      source === target ||
      !matches(link.from, landing(source, link.from.room)) ||
      !matches(link.to, landing(target, link.to.room)) ||
      (stair.to && (stair.to.level !== target.level || stair.to.room !== link.to.room))
    ) {
      skipped.add(key)
      continue
    }
    stair.to = { level: target.level, room: link.to.room }
    skipped.delete(key)
  }
  return { project: validate(next), skipped: skipped.size }
}

export const backupKey = (demo: boolean) => storageKey(demo) + '/before-replace'
export function backupProject(demo: boolean) {
  const serialized = localStorage.getItem(backupKey(demo))
  if (!serialized) return
  const result = parse(serialized)
  if (result.demo !== demo) throw Error('Ошибка хранилища')
  return result
}

// If either write fails, leave the destination unchanged. Keep the prior recovery point when possible.
export function persistReplacement(before: Project, after: Project, expected: string | null) {
  const key = storageKey(before.demo)
  if (localStorage.getItem(key) !== expected)
    throw Error('Проект изменился в другом окне. Перезагрузите страницу.')
  const checkpoint = backupKey(before.demo)
  const previous = localStorage.getItem(checkpoint)
  try {
    localStorage.setItem(checkpoint, JSON.stringify(before))
    localStorage.setItem(key, JSON.stringify(after))
  } catch {
    try {
      if (previous === null) localStorage.removeItem(checkpoint)
      else localStorage.setItem(checkpoint, previous)
    } catch {}
    throw Error('Не удалось записать резервную копию и проект. Замена отменена.')
  }
}
