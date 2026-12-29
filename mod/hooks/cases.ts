// The hand-written starter cases. They live in packages/mystery/src/cases/ and reach the mod through a generated bundle
// (./casebook/vendor.js, `npm run build:mod`), because a plugin cannot import outside its folder. A test in ./mystery.test.ts
// proves both pass validateCase(). `/loudroll-start mystery --case hollowmere` (or kettle) seals one straight from here, so the
// truth never appears in a tool call the player could expand.

import type { MysteryCase } from '../types'
import { HOLLOWMERE_PLAIN, KETTLE_PLAIN } from './casebook/vendor.js'

export const HOLLOWMERE: MysteryCase = HOLLOWMERE_PLAIN
export const KETTLE: MysteryCase = KETTLE_PLAIN

export const STARTER_CASES: Record<string, MysteryCase> = { hollowmere: HOLLOWMERE, kettle: KETTLE }
/** Accepts "hollowmere", "Hollowmere Manor", "kettle", "crooked kettle". */
export function starterCase(name: string): MysteryCase | null {
  const q = name.toLowerCase()
  if (Object.hasOwn(STARTER_CASES, q)) return STARTER_CASES[q]!
  return Object.values(STARTER_CASES).find(c => c.title.toLowerCase().includes(q) || (c.key && q.includes(c.key))) ?? null
}
