import assert from 'node:assert/strict'
import { compile, key, stride } from './plan.ts'
import { floors } from './data/floors.ts'
for (const f of floors) {
  if (!f.layout) continue
  const { cells, walls, path, rooms, entry } = compile(f.layout)
  const places = rooms.filter((r) => r.kind !== 'Проходы')
  const stairs = f.layout.entrance.stairs
  let checked = 0,
    exits = 0
  for (const k of cells.keys()) {
    const x = k % stride,
      y = Math.floor(k / stride)
    for (const [d, a, b, h] of [
      [1, x + 1, y, 0],
      [-1, x, y, 0],
      [stride, x, y + 1, 1],
      [-stride, x, y, 1],
    ]) {
      if (cells.has(k + d) || walls.has([a, b, h].join())) continue
      assert(
        stairs && a >= stairs[0] && a < stairs[2] && b === stairs[1] && d === stride,
        'Выход в пустоту ' + [a, b],
      )
      exits++
    }
  }
  if (stairs) {
    assert(exits > 0)
    assert(!walls.has([f.layout.entrance.x, stairs[1], 1].join()))
  }
  for (const stair of f.layout.stairs)
    if (stair.to)
      assert(
        floors.find((z) => z.level === stair.to.level)?.layout?.rooms.some((r) => r.id === stair.to.room),
      )
  for (const from of [undefined, ...places])
    for (const to of places) {
      if (from === to) continue
      const steps = path(to, from).slice(!from && stairs ? 1 : 0)
      if (f.level === 3 && [from,to].some(r=>r && (r.name.startsWith('Закрытая зона') || r.name==='Правая лестница'))) {
        assert.equal(steps.length,0)
        continue
      }
      assert.equal(key(...steps[0]), from ? key(from.x, from.y) : entry)
      assert.equal(cells.get(key(...steps.at(-1))), to)
      for (let i = 1; i < steps.length; i++) {
        const [x, y] = steps[i - 1],
          [a, b] = steps[i]
        assert.equal(Math.abs(a - x) + Math.abs(b - y), 1)
        assert(cells.has(key(a, b)))
        assert(!walls.has([Math.floor(Math.max(x, a)), Math.floor(Math.max(y, b)), Number(y !== b)].join()))
      }
      checked++
    }
  console.log(f.level, cells.size, 'cells', places.length, 'places', checked, 'routes OK')
}

import { initial, parse, journey } from './project.ts'
const sample = initial(true)
assert.deepEqual(parse(JSON.stringify(sample)), sample)
assert.deepEqual(parse(JSON.stringify(initial())), initial())
assert.throws(() => parse('bad'))
for (const change of [
  (l) => l.rooms.push(l.rooms[0]),
  (l) => (l.rooms[0].rect[0] = -5),
  (l) => (l.rooms[0].name = '<b>room</b>'),
  (l) => (l.doors[0][2] = 'z'),
  (l) => (l.entrance = null),
  (l) => (l.stairs[0].room = 'missing'),
]) {
  const p = initial(true)
  change(p.floors[0].layout)
  assert.throws(() => parse(JSON.stringify(p)))
}
const plans = sample.floors.map((f) => compile(f.layout))
const route = (i, j) => journey(plans, i, plans[i].rooms[0], j, plans[j].rooms[0])
assert.equal(route(0, 1).length, 2)
assert.equal(route(1, 0).length, 2)
const disconnected = initial(true).floors[0].layout
disconnected.doors = []
plans[0] = compile(disconnected)
assert.equal(route(0, 1).length, 0)
assert.equal(plans[0].path(plans[0].rooms[2]).length, 0)
assert(plans[0].issues.length)
disconnected.doors.push([3, 1, 'x', 2])
const invalid = compile(disconnected)
assert(invalid.issues.some((msg) => msg.includes('пустоту')))
assert(invalid.walls.has('3,1,1'))
console.log('JSON, draft, invalid doors and stairs OK')
