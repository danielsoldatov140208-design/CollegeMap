import { exportFloor, parseFloor, replaceFloor, backupProject, persistReplacement } from './transfer'
import { t } from './language'
import template from './editor.html?raw'
import './editor.css'
import {
  Pencil,
  MousePointer2,
  SquarePlus,
  Minus,
  DoorOpen,
  MapPin,
  Hand,
  Copy,
  Undo2,
  Redo2,
  Plus,
  Upload,
  Download,
  Maximize,
  Eraser,
} from 'lucide'
import { blank, initial, load, parse, storageKey, validate, type Project } from './project'
import { compile, type Layout, type Rect, type Segment, type Plan } from './plan'
import { floors } from './data/floors'
import { updateModels } from './map'
export const editorIcons = {
  Pencil,
  MousePointer2,
  SquarePlus,
  Minus,
  DoorOpen,
  MapPin,
  Hand,
  Copy,
  Undo2,
  Redo2,
  Plus,
  Upload,
  Download,
  Maximize,
  Eraser,
}
const $ = (id: string) => document.getElementById(id)!
const field = (id: string) => $(id) as HTMLInputElement
const modes = [
  ['select', 'Выбор', 'mouse-pointer-2', 'Выберите объект. Тяните за центр комнаты или угловой маркер.'],
  ['room', 'Комната', 'square-plus', 'Потяните от одного угла комнаты к другому.'],
  ['wall', 'Стена', 'minus', 'Проведите перегородку внутри помещения.'],
  ['door', 'Дверь', 'door-open', 'Проведите вдоль стены или щёлкните для проёма в 1 клетку.'],
  ['entry', 'Вход', 'map-pin', 'Укажите начальную клетку маршрутов.'],
  ['erase', 'Ластик', 'eraser', 'Щёлкните по двери, перегородке или комнате для удаления.'],
  ['pan', 'Сдвиг', 'hand', 'Перетащите чертёж. Колесо меняет масштаб.'],
]
type Selection = { key: 'rooms' | 'extraWalls' | 'doors'; i: number }
type Pt = [number, number]
type Snapshot = { data: Project; index: number }
type Gesture = { start: Pt; pos: Pt; kind: string; corner?: number; origin: Pt; pointer: Pt }
const clamp = (n: number, min = 0, max = 300) => Math.max(min, Math.min(max, n))
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const esc = (s: string) =>
  s.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const copy = <T>(a: T) => structuredClone(a)
export function startEditor(view: (i: number) => void, level: () => number, icons: () => void) {
  const root = $('editor')
  root.innerHTML = template
  const svg = $('paper') as unknown as SVGSVGElement
  const pick = $('efloor') as HTMLSelectElement
  let data: Project = initial(),
    index = 0,
    selection: Selection | undefined,
    tool = 'select',
    drag: Gesture | undefined
  let undo: Snapshot[] = [],
    redo: Snapshot[] = []
  let scale = 10,
    ox = 0,
    oy = 0
  let cached: { layout: Layout; plan: Plan }[] = []
  let plans: (Plan | undefined)[] = []
  const floor = () => data.floors[index]
  const layout = () => floor().layout ?? blank()
  let savedVersion: string | null = null
  const drafts = new Map<boolean, { project: Project; version: string | null }>()
  const activeRoom = () => (selection?.key === 'rooms' ? layout().rooms[selection.i] : undefined)
  function notice(t = '') {
    $('edNotice').textContent = t
    if (t) $('panel').scrollTop = 0
  }
  function save() {
    try {
      if (localStorage.getItem(storageKey(data.demo)) !== savedVersion)
        throw Error('Проект изменился в другом окне')
      const serialized = JSON.stringify(data)
      localStorage.setItem(storageKey(data.demo), serialized)
      savedVersion = serialized
      $('saved').textContent = '✓ Сохранено локально'
    } catch {
      $('saved').textContent = 'Не сохранено · Экспортируйте JSON'
    }
  }
  function rebuild() {
    const next: typeof cached = []
    plans = data.floors.map((f, i) => {
      const l = f.layout
      if (!l?.rooms.length) return undefined
      const item = cached[i] && equal(cached[i].layout, l) ? cached[i] : { layout: l, plan: compile(l) }
      next[i] = item
      return item.plan
    })
    cached = next
    updateModels(plans)
    floors.splice(
      0,
      floors.length,
      ...data.floors.map((f, i) => ({
        ...f,
        layout: plans[i]?.data,
        note:
          (data.demo ? 'ДЕМО · ' : '') +
          (plans[i]?.issues.length ? 'Черновик · Проверьте геометрию' : f.note),
      })),
    )
    document.body.classList.toggle('demo', data.demo)
    document.querySelector('header strong')!.textContent = data.demo ? 'ДЕМО' : 'ЕКЕБ'
    document.querySelector('header span')!.textContent = data.demo ? 'Тестовые этажи' : 'Карта колледжа'
    $('address').style.visibility = data.demo ? 'hidden' : ''
    $('example').textContent = data.demo ? 'К проекту' : 'Демо'
  }
  function commit(fn: (p: Project, l: Layout) => void, sel?: Selection, to = index) {
    const before = { data, index, selection }
    try {
      const next = copy(data)
      const f = next.floors[index]
      const l = f.layout ?? blank()
      fn(next, l)
      if (!f.layout && l.rooms.length) {
        f.layout = l
        f.note = 'Пользовательская схема'
      }
      validate(next)
      if (JSON.stringify(next).length > 3900000)
        throw Error('Слишком большой проект. Уменьшите изображение.')
      if (equal(next, data)) {
        selection = sel
        refresh()
        return
      }
      data = next
      index = to
      selection = sel
      notice()
      rebuild()
      refresh()
      undo.push({ data: before.data, index: before.index })
      if (undo.length > 60) undo.shift()
      redo = []
      field('undo').disabled = false
      field('redo').disabled = true
      save()
    } catch (e) {
      if (data !== before.data) {
        data = before.data
        index = before.index
        selection = before.selection
        rebuild()
        refresh()
      }
      notice((e as Error).message)
      paint()
    }
  }
  function history(back: boolean) {
    const stack = back ? undo : redo,
      other = back ? redo : undo
    const snap = stack.pop()
    if (!snap) return
    other.push({ data, index })
    const changed = snap.index !== index
    data = snap.data
    index = snap.index
    drag = undefined
    selection = undefined
    notice()
    rebuild()
    save()
    refresh()
    if (changed) fit()
  }
  let overlay: number | null = null
  const overlaySelect = $('overlay-floor') as HTMLSelectElement
  function refreshOverlay() {
    overlaySelect.replaceChildren(new Option('Выключено', ''))
    plans.forEach((p, i) => {
      if (p && i !== index) overlaySelect.add(new Option(i + 1 + ' этаж', String(i)))
    })
    if (overlay === index || (overlay !== null && !plans[overlay])) overlay = null
    overlaySelect.value = overlay === null ? '' : String(overlay)
    field('overlay-opacity').disabled = overlay === null
  }
  overlaySelect.onchange = () => {
    overlay = overlaySelect.value === '' ? null : Number(overlaySelect.value)
    refreshOverlay()
    paint()
  }
  $('overlay-opacity').oninput = paint

  function refresh() {
    pick.replaceChildren(
      ...data.floors.map(
        (f, i) =>
          new Option(
            f.level + ' этаж' + (f.layout?.rooms.length ? '' : f.scan ? ' · архив' : ' · пусто'),
            String(i),
          ),
      ),
    )
    pick.value = String(index)
    refreshOverlay()
    field('undo').disabled = !undo.length
    field('redo').disabled = !redo.length
    field('copyFloor').disabled = !layout().rooms.length
    const image = floor().image
    $('adjust').hidden = !image
    if (image)
      for (const [id, n] of Object.entries({
        imgX: image.x,
        imgY: image.y,
        imgWidth: image.width,
        imgOpacity: image.opacity,
      }))
        field(id).value = String(n)
    const warnings = plans[index]?.issues.slice() ?? []
    if (!layout().rooms.length && (layout().doors.length || layout().extraWalls.length))
      warnings.push('На пустом этаже остались двери или перегородки')
    if (!plans[index] && layout().rooms.length === 0)
      warnings.push(
        floor().scan
          ? 'Архивный скан остаётся в просмотре до создания первой комнаты.'
          : 'Пустой этаж. Нарисуйте первую комнату.',
      )
    for (const stair of layout().stairs) {
      const t = stair.to
      if (!t) continue
      const name = layout().rooms.find((r) => r.id === stair.room)?.name ?? stair.room
      const target = plans[t.level - 1]
      const landing = target?.rooms.find((r) => r.id === t.room)
      if (!landing || !target?.data.stairs.some((s) => s.room === t.room)) {
        warnings.push('Нет связанной лестницы · ' + name + ' → ' + t.level + ' этаж')
        continue
      }
      const a = layout().rooms.find((r) => r.id === stair.room)!.rect
      const b = landing.rect
      if (Math.min(a[2], b[2]) <= Math.max(a[0], b[0]) || Math.min(a[3], b[3]) <= Math.max(a[1], b[1]))
        warnings.push('Площадки лестницы не перекрываются · ' + name + ' → ' + t.level + ' этаж')
      if (target.inaccessible.includes(landing))
        warnings.push('Лестница недоступна на этаже ' + t.level + ' · ' + landing.name)
    }
    $('checks').classList.toggle('warn', !!warnings.length)
    $('checks').textContent = warnings.length
      ? ['Проверка · ' + warnings.length, ...warnings].join('\n')
      : '✓ Проёмы и доступность проверены'
    properties()
    paint()
  }
  function properties() {
    const box = $('fields'),
      r = activeRoom(),
      s = selection
    if (!s) {
      box.innerHTML =
        '<p>' +
        layout().rooms.length +
        ' помещений · ' +
        layout().doors.length +
        ' проёмов</p><p>Выберите объект на плане или нарисуйте новый. Правая кнопка сдвигает сетку.</p><select id="items" aria-label="Выбрать объект"><option value="">Объекты этажа</option></select>'
      const items = $('items') as HTMLSelectElement
      for (const key of ['rooms', 'doors', 'extraWalls'] as const)
        layout()[key].forEach((obj, i) =>
          items.add(
            new Option(
              'name' in obj
                ? obj.name + ' ' + (obj.number || '')
                : (key === 'doors' ? 'Дверь ' : 'Стена ') + obj.join(' · '),
              key + ' ' + i,
            ),
          ),
        )
      items.onchange = () => {
        if (!items.value) return
        const [key, i] = items.value.split(' ')
        selection = { key: key as Selection['key'], i: +i }
        mode('select')
        refresh()
      }
      return
    }
    const input = (id: string, name: string, val: string | number) =>
      '<label>' +
      name +
      '<input id="' +
      id +
      '" ' +
      (typeof val === 'number' ? 'type="number"' : 'maxlength="100"') +
      ' value="' +
      esc(String(val)) +
      '"></label>'
    if (r) {
      const [a, b, c, d] = r.rect
      const kinds = [
        ...new Set(['Кабинеты', 'Холлы', 'Питание', 'Лестницы', 'Проходы', 'Санузлы', 'Другие', r.kind]),
      ]
      box.innerHTML =
        input('ename', 'Название', r.name) +
        '<div class="pair">' +
        input('enum', 'Номер', r.number ?? '') +
        input('ezone', 'Зона', r.zone) +
        '</div><label>Категория<select id="ekind">' +
        kinds
          .map((k) => '<option ' + (k === r.kind ? 'selected' : '') + '>' + esc(k) + '</option>')
          .join('') +
        '</select></label><div class="pair">' +
        input('ex', 'X', a) +
        input('ey', 'Y', b) +
        '</div><div class="pair">' +
        input('ew', 'Ширина', c - a) +
        input('eh', 'Глубина', d - b) +
        '</div><div id="link"></div><button id="apply" class="primary">Применить</button>'
      const link = () => {
        $('link').replaceChildren()
        if (field('ekind').value !== 'Лестницы') return
        const node = document.createElement('select')
        node.id = 'destination'
        node.add(new Option('Без перехода', ''))
        data.floors.forEach((f, j) => {
          if (j !== index)
            for (const step of f.layout?.stairs ?? []) {
              const target = f.layout!.rooms.find((t) => t.id === step.room)!
              node.add(new Option('Этаж ' + f.level + ' · ' + target.name, f.level + ':' + target.id))
            }
        })
        const to = layout().stairs.find((t) => t.room === r.id)?.to
        const incoming = data.floors.flatMap(
          (f) =>
            f.layout?.stairs
              .filter((t) => t.to?.level === index + 1 && t.to.room === r.id)
              .map(() => f.level) ?? [],
        )
        if (incoming.length) {
          const p = document.createElement('p')
          p.textContent =
            'Обратный переход с этажей: ' + incoming.join(', ') + '. Удаляется на исходном этаже.'
          $('link').append(p)
        }
        if (to) node.value = to.level + ':' + to.room
        $('link').append('Связать с лестницей', node)
      }
      link()
      field('ekind').onchange = link
      const mark = document.createElement('label')
      const checkbox = document.createElement('input')
      checkbox.type = 'checkbox'
      checkbox.id = 'provisional'
      checkbox.checked = !!r.numberProvisional
      mark.className = 'provisional-check'
      mark.append(checkbox, 'Предварительный номер')
      $('apply').before(mark)
      $('apply').onclick = () =>
        commit((p, l) => {
          const room = l.rooms[s.i]
          const x = field('ex').valueAsNumber,
            y = field('ey').valueAsNumber
          Object.assign(room, {
            name: field('ename').value.trim(),
            numberProvisional: field('provisional').checked,
            number: field('enum').value.trim(),
            zone: field('ezone').value.trim(),
            kind: field('ekind').value,
            rect: [x, y, x + field('ew').valueAsNumber, y + field('eh').valueAsNumber],
          })
          const existing = l.stairs.find((a) => a.room === r.id)
          if (room.kind === 'Лестницы') {
            const val = field('destination').value
            const step = existing ?? { room: r.id, steps: 8, to: null }
            step.to = val ? { level: Number(val.split(':')[0]), room: val.split(':')[1] } : null
            if (!existing) l.stairs.push(step)
          } else if (existing) unlink(p, l, r.id)
        }, s)
    } else {
      const seg = layout()[s.key][s.i] as Segment
      box.innerHTML =
        '<p>' +
        (s.key === 'doors' ? 'Дверной проём' : 'Перегородка') +
        ' · ' +
        (seg[2] === 'x' ? 'горизонталь' : 'вертикаль') +
        '</p><div class="pair">' +
        input('sx', 'X', seg[0]) +
        input('sy', 'Y', seg[1]) +
        '</div>' +
        '<label>Направление<select id="axis"><option value="x">горизонталь</option><option value="y">вертикаль</option></select></label>' +
        input('length', 'Длина', seg[3]) +
        '<button id="apply" class="primary">Применить</button>'
      field('axis').value = seg[2]
      $('apply').onclick = () =>
        commit((p, l) => {
          const item = l[s.key][s.i] as Segment
          item[0] = field('sx').valueAsNumber
          item[1] = field('sy').valueAsNumber
          item[2] = field('axis').value === 'x' ? 'x' : 'y'
          item[3] = field('length').valueAsNumber
        }, s)
    }
    box.insertAdjacentHTML('beforeend', '<button class="danger" id="remove">Удалить объект</button>')
    $('remove').onclick = remove
  }
  function unlink(p: Project, l: Layout, id: string) {
    l.stairs = l.stairs.filter((a) => a.room !== id)
    for (const f of p.floors)
      for (const t of f.layout?.stairs ?? []) if (t.to?.level === index + 1 && t.to.room === id) t.to = null
  }
  function remove() {
    const s = selection
    if (!s) {
      refresh()
      return
    }
    commit((p, l) => {
      if (s.key === 'rooms') unlink(p, l, l.rooms[s.i].id)
      l[s.key].splice(s.i, 1)
    })
  }
  function mode(key: string) {
    tool = key
    drag = undefined
    $('hint').textContent = modes.find((m) => m[0] === key)![3]
    for (const b of $('palette').children) b.classList.toggle('on', b.id === 'tool-' + key)
    svg.style.cursor = key === 'pan' ? 'grab' : key === 'select' ? 'default' : 'crosshair'
    paint()
  }
  for (const [key, label, icon] of modes) {
    const b = document.createElement('button')
    b.id = 'tool-' + key
    b.title = label
    b.innerHTML = '<i data-lucide="' + icon + '"></i>' + label
    b.onclick = () => mode(key)
    $('palette').append(b)
  }

  function fit() {
    const rects = layout().rooms.map((r) => r.rect)
    const [a, b, c, d] = rects.length
      ? [
          Math.min(...rects.map((r) => r[0])),
          Math.min(...rects.map((r) => r[1])),
          Math.max(...rects.map((r) => r[2])),
          Math.max(...rects.map((r) => r[3])),
        ]
      : [0, 0, 50, 30]
    scale = clamp(
      Math.min((svg.clientWidth - 110) / (c - a + 3), (svg.clientHeight - 170) / (d - b + 3)),
      2,
      32,
    )
    ox = (svg.clientWidth - (a + c) * scale) / 2
    oy = (svg.clientHeight - (b + d) * scale) / 2 + 12
    paint()
  }
  function zoom(k: number, x = svg.clientWidth / 2, y = svg.clientHeight / 2) {
    const next = clamp(scale * k, 2, 72)
    ox = x - ((x - ox) * next) / scale
    oy = y - ((y - oy) * next) / scale
    scale = next
    paint()
  }
  function shape(g: Gesture): Rect {
    let [x, y] = g.start,
      [u, v] = g.pos
    const r = activeRoom()
    if (g.kind === 'move' && r) {
      const [a, b, c, d] = r.rect
      const dx = clamp(u - x, -a, 300 - c),
        dy = clamp(v - y, -b, 300 - d)
      return [a + dx, b + dy, c + dx, d + dy]
    }
    if (g.kind === 'resize' && r) {
      const [a, b, c, d] = r.rect
      x = g.corner === 0 || g.corner === 3 ? c : a
      y = g.corner! < 2 ? d : b
    }
    return [Math.min(x, u), Math.min(y, v), Math.max(x, u), Math.max(y, v)]
  }
  function line(g: Gesture): Segment {
    const [x, y] = g.start,
      [u, v] = g.pos
    if (x === u && y === v) {
      const [px, py] = g.pointer,
        rx = (px - ox) / scale,
        ry = (py - oy) / scale
      return Math.abs(rx - x) < Math.abs(ry - y)
        ? [x, clamp(Math.floor(ry)), 'y', 1]
        : [clamp(Math.floor(rx)), y, 'x', 1]
    }
    return Math.abs(u - x) >= Math.abs(v - y)
      ? [Math.min(x, u), y, 'x', Math.abs(u - x)]
      : [x, Math.min(y, v), 'y', Math.abs(v - y)]
  }
  function shiftedSegment(g: Gesture): Segment | undefined {
    if (selection?.key !== 'doors' && selection?.key !== 'extraWalls') return
    const [x, y, axis, length] = layout()[selection.key][selection.i]
    return [
      clamp(x + g.pos[0] - g.start[0], 0, 300 - (axis === 'x' ? length : 0)),
      clamp(y + g.pos[1] - g.start[1], 0, 300 - (axis === 'y' ? length : 0)),
      axis,
      length,
    ]
  }
  function paint() {
    if (root.hidden) return
    const l = layout(),
      e = l.entrance,
      im = floor().image
    const w = svg.clientWidth,
      h = svg.clientHeight
    let html =
      '<defs><pattern id="grid" width="' +
      scale +
      '" height="' +
      scale +
      '" patternUnits="userSpaceOnUse"><path d="M0 ' +
      scale +
      ' V0 H' +
      scale +
      '" fill="none" stroke="#cbd8e9"/></pattern><pattern id="major" width="' +
      scale * 5 +
      '" height="' +
      scale * 5 +
      '" patternUnits="userSpaceOnUse"><path d="M0 ' +
      scale * 5 +
      ' V0 H' +
      scale * 5 +
      '" fill="none" stroke="#a7bbd5" stroke-width="1.4"/></pattern></defs><g transform="translate(' +
      ox +
      ' ' +
      oy +
      ')">'
    if (im)
      html +=
        '<image href="' +
        im.src +
        '" x="' +
        im.x * scale +
        '" y="' +
        im.y * scale +
        '" width="' +
        im.width * scale +
        '" opacity="' +
        im.opacity +
        '"/>'
    for (const pat of scale >= 6 ? ['grid', 'major'] : ['major'])
      html += '<rect width="' + 300 * scale + '" height="' + 300 * scale + '" fill="url(#' + pat + ')"/>'
    const rect = ([a, b, c, d]: Rect, style: string) =>
      '<rect x="' +
      a * scale +
      '" y="' +
      b * scale +
      '" width="' +
      (c - a) * scale +
      '" height="' +
      (d - b) * scale +
      '" ' +
      style +
      '/>'
    const path = ([x, y, axis, n]: Segment, color: string, sw: number, extra = '') =>
      '<path d="M' +
      x * scale +
      ' ' +
      y * scale +
      (axis === 'x' ? ' h' : ' v') +
      n * scale +
      '" stroke="' +
      color +
      '" stroke-width="' +
      sw +
      '" ' +
      extra +
      '/>'
    const ticks = scale < 5 ? 10 : 5
    for (let i = 0; i <= 300; i += ticks) {
      if (ox + i * scale < w && ox + i * scale > 0)
        html +=
          '<text x="' +
          i * scale +
          '" y="' +
          Math.max(-9, 85 - oy) +
          '" text-anchor="middle">' +
          i +
          '</text>'
      if (oy + i * scale < h && oy + i * scale > 0)
        html +=
          '<text x="' +
          Math.max(-12, 24 - ox) +
          '" y="' +
          i * scale +
          '" text-anchor="end">' +
          i +
          '</text>'
    }
    if (e.stairs)
      html += rect(e.stairs, 'fill="#c8d7e6" fill-opacity=".5" stroke="#8eaccd" stroke-dasharray="4 3"')
    l.rooms.forEach((r, i) => {
      const [a, b, c, d] = r.rect
      const chosen = selection?.key === 'rooms' && selection.i === i
      const bad =
        plans[index]?.inaccessible.some((t) => t.id === r.id) ||
        l.rooms.some((t) => t !== r && t.rect[0] < c && t.rect[2] > a && t.rect[1] < d && t.rect[3] > b)
      html += rect(
        r.rect,
        'fill="' +
          (chosen ? '#4888ff' : bad ? '#ffb350' : r.kind === 'Проходы' ? '#edf3fc' : '#b9cde4') +
          '" fill-opacity="' +
          (im ? '.24' : '.52') +
          '" stroke="#94abc6"',
      )
      const max = Math.floor(((c - a) * scale - 5) / 7)
      if (max >= 4 && (d - b) * scale > 15 && (r.kind !== 'Проходы' || max >= 12)) {
        const text = r.number
          ? '№ ' + r.number + (max > r.name.length + r.number.length + 3 ? ' ' + r.name : '')
          : max < 10 && r.kind === 'Кабинеты' && r.name.includes('кабинет')
            ? 'Каб.'
            : max < 10 && r.name.startsWith('Кабинет')
              ? 'Каб.'
              : max < 10 && r.kind === 'Лестницы'
                ? 'Лестн.'
                : r.name
        html +=
          '<text x="' +
          ((a + c) * scale) / 2 +
          '" y="' +
          (((b + d) * scale) / 2 + 4) +
          '" text-anchor="middle" style="font-size:12px;fill:#203c61;font-weight:500">' +
          esc(text.length > max ? text.slice(0, max - 1) + '…' : text) +
          '</text>'
      }
    })
    const wallPath = [...(plans[index]?.walls.values() ?? [])]
      .map(([a, b, c, d]) => 'M' + a * scale + ' ' + b * scale + 'L' + c * scale + ' ' + d * scale)
      .join('')
    html += '<path d="' + wallPath + '" stroke="#506889" stroke-width="2.4" stroke-linecap="square"/>'
    for (const key of ['extraWalls', 'doors'] as const)
      l[key].forEach((s, i) => {
        const on = selection?.key === key && selection.i === i
        if (on) html += path(s, '#2769e7', 10)
        const invalid = plans[index]?.invalidSegments.has(plans[index]!.data[key][i])
        html += path(
          s,
          invalid ? '#be442f' : key === 'doors' ? '#0caa85' : '#263b57',
          key === 'doors' ? 5 : 3,
          invalid ? 'stroke-dasharray="3 2"' : '',
        )
      })
    html +=
      '<circle cx="' +
      (e.x + 0.5) * scale +
      '" cy="' +
      (e.y + 0.5) * scale +
      '" r="5" fill="#087961" stroke="white" stroke-width="2"/>'
    const overlayPlan = overlay === null ? undefined : plans[overlay]
    if (overlayPlan) {
      const alpha = Number(field('overlay-opacity').value)
      html += '<g id="floor-overlay" pointer-events="none" opacity="' + alpha + '">'
      let outline = ''
      for (const [a, b, c, d] of overlayPlan.walls.values())
        outline += 'M' + a * scale + ' ' + b * scale + 'L' + c * scale + ' ' + d * scale
      html += '<path d="' + outline + '" stroke="#713cbb" stroke-width="2" fill="none"/>'
      for (const stair of overlayPlan.data.stairs) {
        const r = overlayPlan.rooms.find((room) => room.id === stair.room)
        if (r)
          html += rect(
            r.rect,
            'fill="#baa1ed" fill-opacity=".28" stroke="#6329ae" stroke-dasharray="5 3" stroke-width="2"',
          )
      }
      html += '</g>'
    }
    const room = activeRoom()
    if (room) {
      const [a, b, c, d] = room.rect
      html += rect(room.rect, 'fill="none" stroke="#225ce6" stroke-width="2"')
      for (const [x, y] of [
        [a, b],
        [c, b],
        [c, d],
        [a, d],
      ])
        html +=
          '<rect x="' +
          (x * scale - 5) +
          '" y="' +
          (y * scale - 5) +
          '" width="10" height="10" fill="white" stroke="#255ce6" stroke-width="2"/>'
    }
    if (drag) {
      if (drag.kind === 'move-segment') {
        const moved = shiftedSegment(drag)
        if (moved) html += path(moved, '#255ce6', 5, 'stroke-dasharray="4 3"')
      }
      if (['room', 'resize', 'move'].includes(drag.kind))
        html += rect(
          shape(drag),
          'fill="#255ce6" fill-opacity=".21" stroke="#255ce6" stroke-width="2" stroke-dasharray="5 3"',
        )
      if (['door', 'wall'].includes(drag.kind))
        html += path(line(drag), drag.kind === 'door' ? '#0caa85' : '#255ce6', 5)
    }
    svg.innerHTML = html + '</g>'
  }
  function hit(x: number, y: number): Selection | undefined {
    const l = layout()
    for (const key of ['doors', 'extraWalls'] as const) {
      const i = l[key].findIndex(
        ([a, b, axis, n]) =>
          Math.hypot(
            x - clamp(x, a, a + (axis === 'x' ? n : 0)),
            y - clamp(y, b, b + (axis === 'y' ? n : 0)),
          ) *
            scale <=
          5,
      )
      if (i >= 0) return { key, i }
    }
    for (let i = l.rooms.length - 1; i >= 0; i--) {
      const [a, b, c, d] = l.rooms[i].rect
      if (x >= a && x <= c && y >= b && y <= d) return { key: 'rooms', i }
    }
  }
  const pixel = (ev: PointerEvent | WheelEvent): Pt => {
    const box = svg.getBoundingClientRect()
    return [ev.clientX - box.left, ev.clientY - box.top]
  }
  const grid = ([x, y]: Pt): Pt => [
    clamp(Math.round((x - ox) / scale)),
    clamp(Math.round((y - oy) / scale)),
  ]
  svg.oncontextmenu = (e) => e.preventDefault()
  svg.onwheel = (e) => {
    e.preventDefault()
    zoom(Math.exp(-e.deltaY * 0.0015), ...pixel(e))
  }
  svg.onpointerdown = (ev) => {
    if (drag) return
    const pointer = pixel(ev),
      [x, y] = pointer,
      start = grid(pointer)
    const u = (x - ox) / scale,
      v = (y - oy) / scale
    let kind = ev.button !== 0 || ev.shiftKey ? 'pan' : tool,
      corner = -1
    if (kind === 'entry') {
      if (!layout().rooms.length) {
        notice('Сначала создайте помещение')
        return
      }
      commit((p, l) => {
        l.entrance.x = clamp(Math.floor(u))
        l.entrance.y = clamp(Math.floor(v))
      })
      return
    }
    if (kind === 'select' || kind === 'erase') {
      const r = activeRoom()
      if (r && kind === 'select') {
        const [a, b, c, d] = r.rect
        corner = [
          [a, b],
          [c, b],
          [c, d],
          [a, d],
        ].findIndex(([i, j]) => Math.hypot(i - u, j - v) * scale <= 8)
      }
      if (corner >= 0) kind = 'resize'
      else {
        selection = hit(u, v)
        if (kind === 'erase') {
          remove()
          return
        }
        refresh()
        if (!selection) return
        kind = selection.key === 'rooms' ? 'move' : 'move-segment'
      }
    }
    svg.setPointerCapture(ev.pointerId)
    drag = { kind, start, pos: start, corner, origin: [ox, oy], pointer }
  }
  svg.onpointermove = (ev) => {
    const pixelPos = pixel(ev),
      pos = grid(pixelPos)
    $('coords').textContent = 'X ' + pos[0] + ' · Y ' + pos[1]
    if (!drag) return
    drag.pos = pos
    if (drag.kind === 'pan') {
      ox = drag.origin[0] + pixelPos[0] - drag.pointer[0]
      oy = drag.origin[1] + pixelPos[1] - drag.pointer[1]
    }
    if (['room', 'move', 'resize'].includes(drag.kind)) {
      const [a, b, c, d] = shape(drag)
      $('coords').textContent += ' · ' + (c - a) + ' × ' + (d - b)
    }
    paint()
  }
  svg.onpointercancel = () => {
    drag = undefined
    paint()
  }
  svg.onpointerup = (ev) => {
    const g = drag
    if (!g) return
    drag = undefined
    g.pos = grid(pixel(ev))
    if (g.kind === 'pan') return
    if (g.kind === 'move-segment') {
      const moved = shiftedSegment(g),
        current = selection
      if (moved && current && current.key !== 'rooms')
        commit((_, l) => {
          if (current.key === 'doors') l.doors[current.i] = moved
          else l.extraWalls[current.i] = moved
        }, current)
      return
    }
    if (g.kind === 'wall' || g.kind === 'door') {
      if (!layout().rooms.length) {
        notice('Сначала создайте помещение')
        paint()
        return
      }
      if (g.kind === 'wall' && equal(g.start, g.pos)) {
        paint()
        return
      }
      const key = g.kind === 'door' ? 'doors' : 'extraWalls'
      commit(
        (p, l) => {
          l[key].push(line(g))
        },
        { key, i: layout()[key].length },
      )
      return
    }
    const rect = shape(g)
    if (rect[0] === rect[2] || rect[1] === rect[3]) {
      paint()
      return
    }
    if (g.kind === 'room') {
      const i = layout().rooms.length
      commit(
        (p, l) => {
          l.rooms.push({
            rect,
            id: 'r' + crypto.randomUUID(),
            name: 'Помещение ' + (i + 1),
            zone: 'Новая зона',
            kind: 'Кабинеты',
            number: '',
          })
          if (!i) l.entrance = { x: rect[0], y: rect[1] }
        },
        { key: 'rooms', i },
      )
      mode('select')
    } else if (selection)
      commit((p, l) => {
        l.rooms[selection!.i].rect = rect
      }, selection)
  }

  function switchFloor(i: number) {
    index = i
    selection = undefined
    notice()
    mode('select')
    refresh()
    fit()
  }
  pick.onchange = () => switchFloor(+pick.value)
  function add(duplicate: boolean) {
    const dest = data.floors.length
    commit(
      (p) => {
        const f = duplicate
          ? copy(p.floors[index])
          : { level: dest + 1, note: 'Новый этаж', layout: blank() }
        f.level = dest + 1
        f.note = duplicate ? 'Копия этажа ' + (index + 1) + ' · Черновик' : 'Новый этаж'
        delete f.scan
        for (const stair of f.layout?.stairs ?? []) stair.to = null
        p.floors.push(f)
      },
      undefined,
      dest,
    )
    if (index === dest) switchFloor(index)
  }
  $('newFloor').onclick = () => add(false)
  $('copyFloor').onclick = () => add(true)
  $('fit').onclick = fit
  $('more').onclick = () => zoom(1.3)
  $('less').onclick = () => zoom(1 / 1.3)
  $('undo').onclick = () => history(true)
  $('redo').onclick = () => history(false)
  $('store').onclick = save
  function download(backup = false) {
    const name = data.demo ? 'CollegeMap-DEMO' : 'CollegeMap'
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
    downloadJson(data, name + (backup ? '-backup-' + stamp : '') + '.json')
  }
  function downloadJson(payload: unknown, name: string) {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(payload)], { type: 'application/json' }))
    a.download = name
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 5000)
  }
  $('export').onclick = () => download()
  $('backup').onclick = () => download(true)
  $('import').onclick = () => field('json').click()
  field('json').onchange = async () => {
    const f = field('json').files?.[0]
    if (!f) return
    field('json').value = ''
    const before = data
    try {
      if (f.size > 6000000) throw Error('Файл больше 6 МБ')
      const text = await f.text()
      const next = parse(text)
      if (data !== before) return
      if (data.demo !== next.demo)
        throw Error(
          next.demo
            ? 'Откройте «Демо» для импорта тестовых данных'
            : 'Откройте основной проект для импорта',
        )
      if (!confirm(t('Заменить текущие этажи данными из JSON? Изменение можно отменить.'))) return
      applyReplacement(data, next, 0, savedVersion)
    } catch (err) {
      notice('Импорт отклонён. ' + (err as Error).message)
    }
  }
  $('restore').onclick = () => {
    if (!confirm(t('Восстановить исходные этажи и убрать правки и подложки этого проекта?'))) return
    try {
      applyReplacement(data, initial(data.demo), 0, savedVersion)
    } catch (error) {
      notice((error as Error).message)
    }
  }

  function applyReplacement(before: Project, next: Project, dest: number, expected: string | null) {
    validate(next)
    if (JSON.stringify(next).length > 3900000) throw Error('Слишком большой проект. Уменьшите изображение.')
    if (equal(before, next) && data.demo === next.demo) return
    const previous = { data, index, selection }
    const sameProject = data.demo === next.demo
    try {
      data = next
      index = dest
      selection = undefined
      rebuild()
      persistReplacement(before, next, expected)
    } catch (error) {
      ;({ data, index, selection } = previous)
      rebuild()
      refresh()
      throw error
    }
    if (!sameProject) {
      overlay = null
      if (previous.data.demo) drafts.set(true, { project: previous.data, version: savedVersion })
      drafts.delete(next.demo)
      undo = []
    }
    savedVersion = JSON.stringify(next)
    undo.push({ data: before, index: sameProject ? previous.index : 0 })
    if (undo.length > 60) undo.shift()
    redo = []
    switchFloor(dest)
    $('saved').textContent = '✓ Сохранено · Копия перед заменой готова'
  }

  const exchange = $('exchange-dialog') as HTMLDialogElement
  const destination = $('exchange-dest') as HTMLSelectElement
  let prepare: ((dest: number) => { project: Project; skipped: number }) | undefined
  let baseline: { project: Project; expected: string | null } | undefined
  let preview: { project: Project; skipped: number } | undefined
  const exchangeError = (error: unknown) => {
    $('exchange-error').textContent = (error as Error).message
  }
  function openExchange() {
    $('exchange-menu').hidden = false
    $('exchange-review').hidden = true
    $('exchange-error').textContent = ''
    prepare = undefined
    baseline = undefined
    preview = undefined
    field('promote-floor').hidden = !data.demo
    field('promote-all').hidden = !data.demo
    let available = false
    try {
      available = !!backupProject(data.demo)
    } catch {}
    for (const [button, version] of legacyExports) {
      let exists = false
      try {
        exists = !!localStorage.getItem(previousKey(version))
      } catch {}
      field(button).hidden = !exists
    }
    field('export-recovery').disabled = !available
    field('restore-recovery').disabled = !available
    if (!exchange.open) exchange.showModal()
  }
  $('exchange').onclick = openExchange
  $('exchange-close').onclick = () => exchange.close()
  function review(
    before: Project,
    expected: string | null,
    description: string,
    make: NonNullable<typeof prepare>,
    choose: boolean,
  ) {
    baseline = { project: before, expected }
    prepare = make
    $('exchange-menu').hidden = true
    $('exchange-review').hidden = false
    $('exchange-target').hidden = !choose
    $('exchange-description').textContent = description
    const count = before.floors.length
    destination.replaceChildren(
      ...before.floors.map((f, i) => new Option(f.level + ' этаж · ' + f.note, String(i))),
    )
    if (count < 10) destination.add(new Option('Добавить новым этажом', String(count)))
    if (choose && count === 10) destination.add(new Option('Выберите этаж для замены', ''))
    destination.value = choose ? (count < 10 ? String(count) : '') : '0'
    updateReview()
  }
  function updateReview() {
    try {
      if (destination.value === '') throw Error('Выберите этаж для замены')
      preview = prepare!(Number(destination.value))
      const append =
        !$('exchange-target').hidden && Number(destination.value) === baseline!.project.floors.length
      $('exchange-apply').textContent = append ? 'Добавить этаж' : 'Подтвердить замену'
      $('exchange-impact').textContent = preview.skipped
        ? 'Проверьте лестницы после переноса · Несопоставленные связи: ' + preview.skipped
        : 'Существующий проект будет сохранён в резервной копии.'
      $('exchange-error').textContent = ''
      field('exchange-apply').disabled = false
    } catch (error) {
      preview = undefined
      field('exchange-apply').disabled = true
      exchangeError(error)
    }
  }
  destination.onchange = updateReview
  $('exchange-apply').onclick = () => {
    if (!preview || !baseline) return
    try {
      applyReplacement(
        baseline.project,
        preview.project,
        $('exchange-target').hidden ? 0 : Number(destination.value),
        baseline.expected,
      )
      exchange.close()
    } catch (error) {
      exchangeError(error)
    }
  }
  $('export-floor').onclick = () =>
    downloadJson(exportFloor(data, index), 'CollegeMap-floor-' + (index + 1) + '.json')
  $('import-floor').onclick = () => field('floor-json').click()
  field('floor-json').onchange = async () => {
    const file = field('floor-json').files?.[0]
    field('floor-json').value = ''
    if (!file) return
    const before = data,
      expected = savedVersion
    try {
      if (file.size > 6000000) throw Error('Файл больше 6 МБ')
      const payload = parseFloor(await file.text())
      if (data !== before || !exchange.open) return
      review(
        before,
        expected,
        'Импорт выбранного этажа из JSON',
        (dest) => replaceFloor(before, payload, dest),
        true,
      )
    } catch (error) {
      exchangeError(error)
    }
  }
  $('promote-floor').onclick = () => {
    try {
      const { project: before, version } = mainDestination()
      const payload = exportFloor(data, index)
      review(
        before,
        version,
        'Перенос выбранного этажа из демо в основной проект',
        (dest) => replaceFloor(before, payload, dest),
        true,
      )
    } catch (error) {
      exchangeError(error)
    }
  }
  $('promote-all').onclick = () => {
    try {
      const { project: before, version } = mainDestination()
      review(
        before,
        version,
        'Все этажи основного проекта будут заменены планировкой из демо.',
        () => ({ project: { ...copy(data), demo: false }, skipped: 0 }),
        false,
      )
    } catch (error) {
      exchangeError(error)
    }
  }
  const legacyExports = [
    ['legacy-export', 'v3'],
    ['v5-export', 'v5'],
  ] as const
  const previousKey = (version: string) =>
    'CollegeMap/' + version + '/' + (data.demo ? 'example' : 'project')
  for (const [button, version] of legacyExports) {
    $(button).onclick = () => {
      try {
        const old = localStorage.getItem(previousKey(version))
        if (!old) return
        const suffix = version === 'v3' ? 'v4' : 'v5-before-audit'
        downloadJson(parse(old), 'CollegeMap-' + (data.demo ? 'demo-' : '') + 'draft-' + suffix + '.json')
      } catch (error) {
        exchangeError(error)
      }
    }
  }
  $('export-recovery').onclick = () => {
    try {
      const checkpoint = backupProject(data.demo)
      if (checkpoint) downloadJson(checkpoint, 'CollegeMap-before-replace.json')
    } catch (error) {
      exchangeError(error)
    }
  }
  $('restore-recovery').onclick = () => {
    try {
      const checkpoint = backupProject(data.demo)
      if (checkpoint)
        review(
          data,
          savedVersion,
          'Содержимое резервной копии заменит текущую планировку.',
          () => ({ project: checkpoint, skipped: 0 }),
          false,
        )
    } catch (error) {
      exchangeError(error)
    }
  }
  $('loadImage').onclick = () => field('drawing').click()
  field('drawing').onchange = async () => {
    const f = field('drawing').files?.[0]
    if (!f) return
    field('drawing').value = ''
    const target = floor()
    try {
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(f.type) || f.size > 20000000) throw Error()
      const bitmap = await createImageBitmap(f)
      const cn = document.createElement('canvas'),
        k = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height))
      cn.width = Math.max(1, Math.round(bitmap.width * k))
      cn.height = Math.max(1, Math.round(bitmap.height * k))
      const ctx = cn.getContext('2d')!
      ctx.fillStyle = 'white'
      ctx.fillRect(0, 0, cn.width, cn.height)
      ctx.drawImage(bitmap, 0, 0, cn.width, cn.height)
      bitmap.close()
      if (floor() !== target) return
      commit((p) => {
        p.floors[index].image = {
          src: cn.toDataURL('image/jpeg', 0.82),
          width: Math.max(20, plans[index]?.bounds[2] ?? 50),
          x: 0,
          y: 0,
          opacity: 0.42,
        }
      }, selection)
    } catch {
      notice('Нужен файл PNG, JPEG или WebP до 20 МБ')
    }
  }
  for (const [id, k] of Object.entries({ imgX: 'x', imgY: 'y', imgOpacity: 'opacity', imgWidth: 'width' }))
    field(id).onchange = () =>
      commit((p) => {
        Object.assign(p.floors[index].image!, { [k]: field(id).valueAsNumber })
      }, selection)
  $('clearImage').onclick = () =>
    commit((p) => {
      delete p.floors[index].image
    }, selection)
  document.addEventListener('keydown', (e) => {
    if (root.hidden || exchange.open) return
    if (e.key === 'Escape') {
      drag = undefined
      selection = undefined
      mode('select')
      refresh()
      return
    }
    if ((e.ctrlKey || e.metaKey) && ['KeyZ', 'KeyY'].includes(e.code)) {
      e.preventDefault()
      history(e.code === 'KeyZ' && !e.shiftKey)
      return
    }
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) {
      if (e.key === 'Enter') $('apply')?.click()
      return
    }
    if (e.key === 'Delete') remove()
  })
  function toggle(edit: boolean) {
    root.hidden = !edit
    document.body.classList.toggle('editing', edit)
    $('edit').innerHTML = edit
      ? '<i data-lucide="box"></i>Просмотр 3D'
      : '<i data-lucide="pencil"></i>Редактор'
    icons()
    if (edit) {
      switchFloor(clamp(level(), 0, data.floors.length - 1))
    } else view(plans[index] ? index : plans.findIndex(Boolean))
  }
  $('edit').onclick = () => {
    if (root.hidden) toggle(true)
    else if (!plans.some(Boolean)) notice('Для просмотра создайте хотя бы одно помещение.')
    else toggle(false)
  }
  $('example').onclick = () => {
    try {
      const target = !data.demo
      const saved = drafts.get(target)
      const other = saved?.project ?? load(target)
      const version = saved ? saved.version : localStorage.getItem(storageKey(target))
      rememberDraft()
      drafts.delete(target)
      data = other
      overlay = null
      savedVersion = version
      undo = []
      redo = []
      rebuild()
      switchFloor(0)
      $('saved').textContent = data.demo ? 'Отдельный тестовый проект' : 'Основной проект'
    } catch {
      notice('Хранилище недоступно')
    }
  }
  function rememberDraft() {
    const stored = savedVersion ? parse(savedVersion) : initial(data.demo)
    if (!equal(stored, data)) drafts.set(data.demo, { project: data, version: savedVersion })
  }
  function mainDestination() {
    const draft = drafts.get(false)
    return draft
      ? { project: draft.project, version: draft.version }
      : { project: load(false), version: localStorage.getItem(storageKey(false)) }
  }
  new ResizeObserver(() => {
    if (!root.hidden) fit()
  }).observe($('board'))
  let error = ''
  try {
    savedVersion = localStorage.getItem(storageKey(false))
    data = load(false)
  } catch {
    error = 'Не удалось прочитать локальные данные. Сохраните изменения через экспорт JSON.'
  }
  rebuild()
  if (plans.some(Boolean)) view(plans.findIndex(Boolean))
  else toggle(true)
  if (error) {
    toggle(true)
    notice(error)
  }
}
