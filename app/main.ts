import { track, type WalkLeg } from './walk'
import { initLanguage, t } from './language'
import { startEditor, editorIcons } from './editor'
import { journey, type Leg } from './project'
import { initViewer } from './glb'
initViewer()
import {
  createIcons,
  Layers,
  MapPin,
  Search,
  Box,
  Scan,
  Plus,
  Minus,
  RotateCw,
  Maximize,
  CircleHelp,
  Tags,
  ChevronRight,
  DoorOpen,
  Utensils,
  Users,
  Footprints,
  ArrowUp,
  Armchair,
  Route,
  School,
  PanelLeft,
  Expand,
} from 'lucide'
import {
  cam,
  draw,
  project,
  move,
  hit,
  trace,
  active,
  models,
  levelPoint,
  center,
  walkPose,
  levelColors,
} from './map'
import { floors } from './data/floors'
import { type Room } from './plan'
const $ = (id: string) => document.getElementById(id)!
const canvas = document.querySelector('canvas')!,
  input = document.querySelector('input')!,
  dialog = document.querySelector('dialog')!
const icons = () =>
  createIcons({
    icons: {
      ...editorIcons,
      Layers,
      MapPin,
      Search,
      Box,
      Scan,
      Plus,
      Minus,
      RotateCw,
      Maximize,
      CircleHelp,
      Tags,
      ChevronRight,
      DoorOpen,
      Utensils,
      Users,
      Footprints,
      ArrowUp,
      Armchair,
      Route,
      School,
      PanelLeft,
      Expand,
    },
  })
const icon = (r: Room) =>
  r.kind === 'Питание'
    ? 'utensils'
    : r.kind === 'Лестницы'
      ? 'footprints'
      : r.kind === 'Холлы'
        ? 'school'
        : r.name.includes('учительская') || r.name === 'Учительская'
          ? 'users'
          : r.kind === 'Другие'
            ? 'armchair'
            : 'door-open'
let show = true
$('labels').onclick = () => {
  show = !show
  $('labels').classList.toggle('off', !show)
  render()
}
let filter = 'Все',
  matches: Room[] = []
let places: Room[] = []
const title = (r: Room) =>
  r.number ? '№ ' + r.number + (r.numberProvisional ? '*' : '') + ' · ' + r.name : r.name
const category = (r: Room | null) =>
  r?.kind === 'Лестницы' ? 'stairs' : r?.kind === 'Санузлы' ? 'wc' : r?.kind === 'Холлы' ? 'hall' : ''

function list() {
  $('filters').replaceChildren()
  for (const f of ['Все', 'Кабинеты', 'Санузлы', 'Лестницы', 'Питание'].filter(
    (f) => f === 'Все' || places.some((r) => r.kind === f),
  )) {
    const b = document.createElement('button')
    b.textContent = f
    b.className = f === filter ? 'on' : ''
    b.onclick = () => {
      filter = f
      list()
    }
    $('filters').append(b)
  }
  $('list').replaceChildren()
  const norm = (s: string) => s.toLowerCase().replaceAll('ё', 'е')
  matches = places.filter(
    (r) =>
      (filter === 'Все' || r.kind === filter) &&
      norm(input.value.trim())
        .split(/\s+/)
        .every((q) =>
          norm(
            [
              title(r),
              t(title(r)),
              r.zone,
              t(r.zone),
              r.kind,
              t(r.kind),
              r === entry() ? 'вход кіреберіс' : '',
            ].join(' '),
          ).includes(q),
        ),
  )
  for (const zone of new Set(places.map((r) => r.zone))) {
    const items = matches.filter((r) => r.zone === zone)
    if (!items.length) continue
    $('list').insertAdjacentHTML('beforeend', '<h3>' + zone + '</h3>')
    for (const r of items) {
      const b = document.createElement('button')
      b.className = 'row ' + category(r) + (cam.selected === r ? ' on' : '')
      b.innerHTML =
        '<em><i data-lucide="' + icon(r) + '"></i></em>' + title(r) + '<i data-lucide="chevron-right"></i>'
      b.onmouseenter = () => hover(r)
      b.onmouseleave = () => hover()
      b.onclick = () => select(r)
      $('list').append(b)
    }
  }
  if (!matches.length) $('list').innerHTML = '<p>Ничего не найдено. Измените запрос или фильтр.</p>'
  icons()
}
input.oninput = () => {
  filter = 'Все'
  list()
}
input.onkeydown = (e) => {
  if (e.key === 'Enter' && matches.length) select(matches[0])
}
const entry = () => active()?.plan.cells.get(active().plan.entry)
let labels: { r: Room | null; b: HTMLButtonElement; width: number }[] = []
let markers: HTMLButtonElement[] = []
function levelButtons() {
  $('levels').replaceChildren()
  markers = floors.map((f, i) => {
    const b = document.createElement('button')
    b.style.setProperty('--level-color', levelColors[i % levelColors.length])
    b.textContent =
      f.level +
      ' этаж · ' +
      (f.note.startsWith('Этаж условный')
        ? 'Условный'
        : f.layout
          ? 'Модель'
          : f.scan
            ? 'Архив'
            : 'Нет плана')
    b.disabled = !f.layout && !f.scan
    b.onclick = () => floor(i)
    $('levels').append(b)
    return b
  })
}
function hover(r?: Room) {
  if (cam.hover === (r ?? null)) return
  cam.hover = r ?? null
  render()
}
function makeLabels() {
  $('tags').replaceChildren()
  const marked: (Room | null)[] =
    cam.level === 0 || active()?.plan.data.entrance.stairs ? [...places, null] : places
  labels = marked.map((r) => {
    const b = document.createElement('button')
    b.className = 'tag'
    b.setAttribute('aria-label', r ? title(r) : 'Главный вход')
    b.title = r ? title(r) : 'Главный вход'
    const short =
      (r?.number ? r.number + (r.numberProvisional ? '*' : '') : '') ||
      (r?.kind === 'Лестницы'
        ? 'Лестница'
        : r?.name.startsWith('Кабинет') || r?.name.startsWith('Дальний кабинет')
          ? 'Кабинет'
          : r?.name)
    b.innerHTML =
      '<i data-lucide="' + (r ? icon(r) : 'arrow-up') + '"></i><span>' + (short || 'Вход') + '</span>'
    b.onclick = () => select(r ?? entry()!)
    b.onpointerdown = (e) => {
      if (e.pointerType === 'touch') beginGesture(e, r ?? entry())
    }
    b.onmouseenter = () => hover(r ?? entry())
    b.onmouseleave = () => hover()
    $('tags').append(b)
    return { r, b, width: 0 }
  })
  icons()
  for (const item of labels) item.width = item.b.offsetWidth || 100
}
function priority(r: Room | null) {
  if (!r) return 7
  if (r === cam.selected) return 8
  if (r.number && !r.numberProvisional) return 6
  if (r.kind === 'Холлы' || r.kind === 'Питание' || r.name === 'Учительская') return 5
  if (r.number) return 4
  if (r.kind === 'Лестницы') return 3
  return 1
}
let pending = false
function render() {
  if (pending) return
  pending = true
  requestAnimationFrame((time) => {
    pending = false
    if (!$('editor').hidden) return
    const advancing = tickWalk(time)
    if (draw(time) || advancing) render()
    if (ride) return
    if (cam.second) return
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    const stackedTop = !!cam.stack && cam.tilt === 1
    document.body.classList.toggle('stack-top', stackedTop)
    if (cam.stack && !stackedTop) {
      markers.forEach((b, i) => {
        const [x, y] = levelPoint(i)
        b.style.transform = 'translate(' + Math.max(6, x - 50) + 'px,' + (y - 15) + 'px)'
      })
    } else if (!cam.stack) {
      const used: number[][] = []
      if (w > 550) used.push([w - 40, h / 2, 53])
      const e = active().plan.data.entrance
      for (const { r, b, width } of labels.sort((a, b) => priority(b.r) - priority(a.r))) {
        const [x, y] = r ? project(r.x, r.y, 0.6) : project(e.x + 0.5, (e.stairs?.[3] ?? e.y) + 1)
        const p = priority(r)
        const hidden =
          (w < 630 && cam.zoom < 1.4 && p < 5) ||
          ((!show || cam.route) && r !== cam.selected && (!!r || !!from)) ||
          (cam.zoom < 0.78 && p < 5) ||
          (cam.zoom < 0.56 && p < 6)
        const overlaps = (size: number) =>
          (w > 550 && x + size / 2 > w - 77 && Math.abs(y - h / 2) < 120) ||
          x < size / 2 ||
          x > w - size / 2 ||
          used.some(([u, v, t]) => Math.abs(x - u) < (t + size) / 2 + 4 && Math.abs(y - v) < 33)
        const compact =
          (!r?.number && p < 2 && cam.zoom < 1.55) ||
          (w < 560 && p < 6 && cam.zoom < 1.2) ||
          overlaps(width)
        const size = compact
          ? 34
          : Math.min(200, Math.max(width, b.lastElementChild!.textContent!.length * 7 + 34))
        if (hidden || overlaps(size) || y < 15 || y > h - 15) {
          b.style.display = 'none'
          continue
        }
        b.style.display = 'flex'
        b.lastElementChild!.toggleAttribute('hidden', compact)
        b.className =
          'tag ' +
          category(r) +
          (r?.number && !compact ? ' numbered' : '') +
          (!r ? ' entry' : r === cam.selected ? ' on' : '')
        b.style.left = x + 'px'
        b.style.top = y + 'px'
        used.push([x, y, size])
      }
    }
    $('top').className = cam.tilt === 1 ? 'on' : ''
    $('angle').className = cam.tilt !== 1 ? 'on' : ''
  })
}
let from: Room | undefined
function select(r: Room) {
  if (!r) return
  stopWalk()
  trace()
  cam.hover = null
  if (from === r) from = undefined
  Object.assign(cam, {
    selected: r,
    route: false,
    x: r.x,
    y: r.y,
    offset: Math.min(70, canvas.clientHeight * 0.12),
    zoom: 2.15,
  })
  $('card').hidden = false
  $('card').innerHTML =
    '<button id="dismiss" aria-label="Закрыть">×</button><strong>' +
    title(r) +
    '</strong><p>' +
    floors[cam.level].level +
    ' этаж · ' +
    r.zone +
    (r.numberProvisional ? ' · Предварительный номер' : '') +
    '</p><div class="directions"><select id="origin" aria-label="Откуда"></select><button class="go"><i data-lucide="route"></i>Путь</button></div>'
  const origin = $('origin') as HTMLSelectElement
  origin.add(new Option(active().plan.data.entrance.stairs ? 'От главного входа' : 'От входа на этаж', ''))
  if (cam.level > 0 && models[0]) origin.add(new Option('От входа на первом этаже', '@entrance'))
  for (const place of places) if (place !== r) origin.add(new Option(title(place), place.id))
  models.forEach((model, i) => {
    if (i === cam.level || !model) return
    for (const other of model.plan.rooms)
      if (other.kind !== 'Проходы')
        origin.add(new Option(i + 1 + ' этаж · ' + title(other), i + ':' + other.id))
  })
  origin.value = from?.id ?? ''
  const go = document.querySelector<HTMLButtonElement>('.go')!
  function route() {
    const unavailable = () => {
      stopWalk()
      $('start-walk')?.remove()
      trace()
      cam.route = false
      go.textContent = 'Путь'
      $('card').querySelector('p')!.textContent = 'Нет пути. Проверьте вход, двери и связи лестниц.'
      render()
    }
    if (origin.value.includes(':') || origin.value === '@entrance') {
      const [level, id] = origin.value === '@entrance' ? ['0', '@entrance'] : origin.value.split(':')
      const plan = models[+level]!.plan
      let source = plan.rooms.find((t) => t.id === id)
      if (id === '@entrance') {
        const e = plan.data.entrance,
          room = plan.cells.get(plan.entry)
        if (room)
          source = { ...room, number: undefined, name: 'Вход на первом этаже', x: e.x + 0.5, y: e.y + 0.5 }
      }
      if (!source) return unavailable()
      const legs = journey(
        models.map((m) => m?.plan),
        +level,
        source,
        cam.level,
        r,
        id === '@entrance',
      )
      if (!legs.length) return unavailable()
      return showLeg(legs, 0)
    }
    from = places.find((p) => p.id === origin.value)
    const points = active().plan.path(r, from)
    if (!points.length) return unavailable()
    center()
    Object.assign(cam, {
      route: true,
      angle: 0,
      tilt: 1,
      zoom: 0.94,
      offset: Math.min(54, canvas.clientHeight * 0.1),
    })
    go.textContent = 'К цели'
    $('card').querySelector('p')!.textContent = 'Условный путь · Начало отмечено зелёным'
    trace(points)
    walkButton([{ index: cam.level, points }], 0)
    render()
  }
  origin.onchange = route
  $('dismiss').onclick = () => reset()
  go.onclick = () => (cam.route ? select(r) : route())
  list()
  render()
}
function showLeg(legs: Leg[], n: number) {
  const leg = legs[n]
  floor(leg.index, !!ride)
  cam.route = true
  cam.selected = leg.end
  from = leg.start
  cam.angle = 0
  cam.tilt = 1
  cam.zoom = 0.94
  cam.offset = 46
  trace(leg.points)
  $('card').hidden = false
  $('card').innerHTML = '<button id="dismiss">×</button><strong></strong><p></p><div class="legs"></div>'
  $('card').querySelector('strong')!.textContent = title(legs[0].start) + ' → ' + title(legs.at(-1)!.end)
  $('card').querySelector('p')!.textContent =
    n +
    1 +
    ' / ' +
    legs.length +
    ' · ' +
    (n === legs.length - 1 ? 'От лестницы до цели' : 'По лестнице на этаж' + ' ' + (legs[n + 1].index + 1))
  $('dismiss').onclick = () => reset()
  legs.forEach((l, j) => {
    const btn = document.createElement('button')
    btn.textContent = l.index + 1 + ' этаж'
    btn.title = title(l.start) + ' → ' + title(l.end)
    btn.className = n === j ? 'on' : ''
    btn.onclick = () => showLeg(legs, j)
    $('card').querySelector('.legs')!.append(btn)
  })
  walkButton(legs, n)
  render()
}
let ride:
  | {
      legs: WalkLeg[]
      index: number
      segment: ReturnType<typeof track>
      distance: number
      last: number
      paused: boolean
      arriving: number
      done: boolean
      status?: string
    }
  | undefined
function walkButton(legs: WalkLeg[], index: number) {
  $('start-walk')?.remove()
  const button = document.createElement('button')
  button.id = 'start-walk'
  button.textContent = 'Виртуальная прогулка'
  button.onclick = () => {
    ride = {
      legs,
      index,
      segment: track(legs[index].points),
      distance: 0,
      last: 0,
      paused: false,
      arriving: 0,
      done: false,
    }
    document.body.classList.add('walking')
    $('walk-bar').hidden = false
    $('walk-pause').textContent = 'Пауза'
    ;($('walk-pause') as HTMLButtonElement).disabled = false
    render()
  }
  $('card').append(button)
}
function stopWalk() {
  if (!ride) return
  ride = undefined
  walkPose()
  $('walk-bar').hidden = true
  document.body.classList.remove('walking', 'walk-change')
}
function tickWalk(now: number) {
  if (!ride) return false
  const r = ride,
    leg = r.legs[r.index]
  const dt = r.last ? Math.min(50, now - r.last) : 0
  r.last = now
  if (!r.paused && !r.done) {
    r.distance = Math.min(
      r.segment.length,
      r.distance + dt * 0.0046 * Number(($('walk-speed') as HTMLSelectElement).value),
    )
    if (r.distance >= r.segment.length) {
      if (r.index + 1 === r.legs.length) {
        r.done = true
        ;($('walk-pause') as HTMLButtonElement).disabled = true
      } else {
        r.arriving += dt
        document.body.classList.toggle('walk-change', r.arriving > 310)
        if (r.arriving >= 880) {
          r.index++
          showLeg(r.legs as Leg[], r.index)
          r.segment = track(r.legs[r.index].points)
          r.distance = 0
          r.arriving = 0
          document.body.classList.remove('walk-change')
        }
      }
    }
  }
  const point = r.segment.at(r.distance)
  const ahead = r.segment.at(Math.min(r.segment.length, r.distance + 1.7))
  const behind = r.segment.at(Math.max(0, r.distance - 0.7))
  walkPose(
    point,
    ahead.map((v, i) => v - behind[i]),
  )
  const status = r.done
    ? 'Маршрут завершён'
    : r.arriving
      ? 'Переход на этаж ' + (r.legs[r.index + 1].index + 1)
      : 'Этаж ' + (r.legs[r.index].index + 1)
  if (r.status !== status) {
    r.status = status
    $('walk-status').textContent = status
  }
  ;($('walk-progress') as HTMLProgressElement).value =
    (r.index + (r.segment.length ? r.distance / r.segment.length : 1)) / r.legs.length
  return !r.paused && !r.done
}
$('walk-pause').onclick = () => {
  if (!ride || ride.done) return
  ride.paused = !ride.paused
  ride.last = 0
  $('walk-pause').textContent = ride.paused ? 'Продолжить' : 'Пауза'
  render()
}
$('walk-exit').onclick = () => {
  stopWalk()
  render()
}
function reset(keepWalk = false) {
  if (!keepWalk) stopWalk()
  show = true
  $('labels').classList.remove('off')
  from = undefined
  trace()
  center()
  Object.assign(cam, {
    angle: cam.second ? 0 : cam.stack ? 0.14 : 0.22,
    tilt: cam.second ? 1 : cam.stack ? 0.47 : 0.76,
    zoom: 1,
    selected: null,
    hover: null,
    route: false,
  })
  $('card').hidden = true
  input.value = ''
  filter = 'Все'
  list()
  $('list').scrollTop = 0
  render()
}
let buttons: HTMLButtonElement[] = []
function floor(i: number, keepWalk = false) {
  cam.stack = Number(i < 0)
  cam.level = i < 0 ? models.findIndex(Boolean) : i
  const f = floors[cam.level]
  cam.second = !f.layout
  const img = $('archive') as HTMLImageElement
  if (cam.second) img.src = f.scan!
  document.body.classList.toggle('scan', cam.second)
  document.body.classList.toggle('stack', !!cam.stack)
  buttons.forEach((b, j) => b.classList.toggle('on', j === (i < 0 ? floors.length : i)))
  $('status').textContent = cam.stack
    ? models.every(Boolean)
      ? 'Общий вид · Условное совмещение этажей'
      : 'Пунктир — уровни без модели'
    : f.note
  places = active()?.plan.rooms.filter((r) => r.kind !== 'Проходы') ?? []
  $('tags').replaceChildren()
  labels = []
  if (!cam.second && !cam.stack) makeLabels()
  const surface = cam.second ? img : canvas
  for (const a of surface.getAnimations()) a.cancel()
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
    surface.animate(
      [
        { opacity: 0, translate: '0 12px' },
        { opacity: 1, translate: '0 0' },
      ],
      { duration: 380, easing: 'ease-out' },
    )
  reset(keepWalk)
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
    $('tags').animate([{ opacity: 0 }, { opacity: 1 }], { duration: 420 })
}
function refreshViewer(i: number) {
  levelButtons()
  const nav = document.querySelector('nav')!
  const building = $('building') as HTMLButtonElement
  const span = document.createElement('span')
  span.textContent = 'Этаж'
  buttons = floors.map((f) => {
    const b = document.createElement('button')
    b.textContent = String(f.level)
    return b
  })
  buttons.push(building)
  nav.replaceChildren(span, ...buttons)
  buttons.forEach((b, i) => {
    if (i === floors.length) {
      b.onclick = () => floor(-1)
      return
    }
    b.disabled = !models[i] && !floors[i].scan
    b.title = floors[i].note
    b.onclick = () => floor(i)
  })
  floor(i)
}
$('spacing').oninput = (e) => {
  cam.gap = Number((e.target as HTMLInputElement).value)
  render()
}
$('collapse').onclick = () => document.body.classList.toggle('collapsed')
$('full').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
  } catch {
    $('full').title = 'Для полного экрана нажмите F11'
  }
}
$('top').onclick = () => {
  if (cam.stack) {
    cam.zoom = 1
    center()
  }
  cam.angle = 0
  cam.tilt = 1
  render()
}
$('angle').onclick = () => {
  cam.angle = 0.22
  cam.tilt = cam.stack ? 0.47 : 0.76
  render()
}

$('reset').onclick = () => reset()
$('turn').onclick = () => {
  cam.angle += Math.PI / 4
  render()
}
$('help').onclick = () => dialog.showModal()
$('close').onclick = () => dialog.close()
window.onkeydown = (e) => {
  if (ride && e.key === 'Escape') {
    stopWalk()
    render()
    return
  }
  if ($('editor').hidden && e.key === 'Escape' && !dialog.open && !document.fullscreenElement) reset()
}
function zoom(f: number) {
  cam.zoom = Math.max(0.5, Math.min(8, cam.zoom * f))
  render()
}
$('plus').onclick = () => zoom(1.25)
$('minus').onclick = () => zoom(0.8)
canvas.onwheel = (e) => {
  e.preventDefault()
  const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? canvas.clientHeight : 1)
  zoom(Math.exp(-Math.max(-240, Math.min(240, delta)) * 0.0014))
}
canvas.oncontextmenu = (e) => e.preventDefault()
import emblem from './ekeb.png?inline'
;(document.querySelector('#emblem') as HTMLImageElement).src = emblem
const touches = new Map<number, number[]>()
let moved = false,
  pan = false
function bearing() {
  const [a,b] = [...touches.values()]
  return Math.atan2(b[1]-a[1], b[0]-a[0])
}
function distance() {
  const [a, b] = [...touches.values()]
  return Math.hypot(a[0] - b[0], a[1] - b[1])
}
let tappedLabel: Room | undefined
canvas.onpointerdown = (e) => beginGesture(e)
function beginGesture(e: PointerEvent, label?: Room) {
  tappedLabel = label
  if (touches.size >= 2) return
  touches.set(e.pointerId, [e.clientX, e.clientY])
  canvas.setPointerCapture(e.pointerId)
  moved = touches.size > 1
  pan = cam.second || e.button !== 0 || e.shiftKey || e.pointerType === 'touch' || cam.tilt === 1
}
canvas.onpointermove = (e) => {
  const old = touches.get(e.pointerId)
  if (!old) {
    if (e.pointerType === 'touch') return
    const r = hit(e.offsetX, e.offsetY)
    hover(r && places.includes(r) ? r : undefined)
    canvas.style.cursor = cam.hover ? 'pointer' : 'grab'
    return
  }
  const dx = e.clientX - old[0],
    dy = e.clientY - old[1]
  if (!moved && Math.hypot(dx, dy) < (e.pointerType === 'touch' ? 8 : 4)) return
  moved = true
  const pair = touches.size === 2, d = pair ? distance() : 0, before = pair ? bearing() : 0
  touches.set(e.pointerId, [e.clientX, e.clientY])
  if (pair) {
    move(dx / 2, dy / 2)
    const next = distance()
    if (Math.min(next,d) >= 20) {
      const delta = bearing() - before
      if (!cam.second) cam.angle += Math.atan2(Math.sin(delta), Math.cos(delta))
      zoom(next / d)
    }
    render()
    return
  }
  if (pan) move(dx, dy)
  else {
    cam.angle -= dx * 0.0055
    cam.tilt = Math.max(0.14, Math.min(cam.stack ? 0.75 : 0.9999, cam.tilt + dy * 0.0025))
  }
  render()
}
canvas.onlostpointercapture = canvas.onpointercancel = (e) => {
  if (touches.delete(e.pointerId)) moved = true
}
canvas.onpointerup = (e) => {
  if (!touches.delete(e.pointerId)) return
  if (!moved && !cam.second && e.button === 0) {
    if (tappedLabel) return select(tappedLabel)
    const r = hit(e.offsetX, e.offsetY)
    if (r && places.includes(r)) select(r)
  }
}
canvas.onpointerleave = () => hover()
initLanguage()
startEditor(refreshViewer, () => cam.level, icons)
$('edit').addEventListener('click', () => stopWalk())
new ResizeObserver(render).observe(canvas.parentElement!)
