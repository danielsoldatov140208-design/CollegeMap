import planV5 from '../CollegeMap-Plan-v5.json' with { type: 'json' }
import type { Layout } from '../plan.ts'
export type Floor = {
  level: number
  layout?: Layout
  scan?: string
  note: string
  image?: { src: string; width: number; x: number; y: number; opacity: number }
}
export const original = planV5.floors as Floor[]
export const floors = structuredClone(original)
