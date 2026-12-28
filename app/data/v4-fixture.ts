import { first } from './first.ts'
import type { Floor } from './floors.ts'
export const v4Floors: Floor[] = [
  { level: 1, layout: first, note: 'Условная схема · Без масштаба' },
  {
    level: 2,
    scan: './second.png',
    note: 'Архивный план · Лист 11. Коворкинг и новые перегородки на скане не показаны. Границы Matrix уточняются.',
  },
  { level: 3, note: 'План уточняется' },
  { level: 4, note: 'План уточняется' },
]
