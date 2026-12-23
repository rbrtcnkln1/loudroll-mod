// #523: the live preview of a game being built. The loudroll_campaign tool holds the draft Claude wrote (a check that
// passes keeps it); the pane draws it from that draft alone: no model call. Pure: register.tsx owns the state and the
// drawing; this file maps a draft to a board and a few plain lines.

import { campaignWorld } from './vendor.js'
import type { Campaign } from './vendor.js'
import type { TabletopWorld } from '../types'
import type { FrontBuild } from './home'

const GRID_W = 16
const GRID_H = 10
const clip = (s: string, n: number): string => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t }

export type BuildPreview = {
  /** The opening place with its characters standing in it (a world only for drawing; never saved or played). */
  world: TabletopWorld
  title: string
  pitch: string
  /** The opening place's name, then the other places. */
  opening: string
  others: string[]
  /** Everyone in the cast, with the words that describe their look. */
  cast: { name: string; kind: string; look: string }[]
}

/** The first scene's place, as the game would open on it. Null when the draft cannot load a first scene. */
export function previewOf(c: Campaign): BuildPreview | null {
  const made = campaignWorld(c, c.title)
  if (!made.ok) return null
  const world: TabletopWorld = { ...made.world, entities: [...made.world.entities] }
  // Cast the opening place does not place (a suspect who is somewhere else in the story) still stands in the picture: a row along the bottom edge.
  const onBoard = new Set(world.entities.map(e => e.name))
  const taken = new Set(world.entities.map(e => `${e.x},${e.y}`))
  let x = 1
  for (const m of c.cast) {
    if (m.kind === 'hero' || onBoard.has(m.name)) continue
    while (x < GRID_W - 1 && taken.has(`${x},${GRID_H - 2}`)) x++
    if (x >= GRID_W - 1) break
    world.entities.push({ id: m.id, name: m.name, kind: m.kind, sprite: m.sprite, x, y: GRID_H - 2, ...(m.hp ? { hp: m.hp, maxHp: m.hp } : {}) })
    taken.add(`${x},${GRID_H - 2}`)
    x += 2
  }
  const first = c.story.scenes[0]
  const openId = first?.location ?? c.locations[0]?.id
  const open = c.locations.find(l => l.id === openId)
  return {
    world,
    title: clip(c.title, 60),
    pitch: clip(c.pitch, 140),
    opening: clip(open?.name ?? world.scene.name, 48),
    others: c.locations.filter(l => l.id !== open?.id).map(l => clip(l.name, 32)).slice(0, 8),
    cast: c.cast.map(m => ({ name: clip(m.name, 32), kind: m.kind, look: clip(m.look ?? m.personality ?? '', 70) })),
  }
}

/** Plain lines under the picture (and the whole preview on a terminal pane). */
export function previewLines(p: BuildPreview, saved: boolean): string[] {
  return [
    `${saved ? 'SAVED' : 'DRAFT'}: ${p.title}`,
    ...(p.pitch ? [p.pitch] : []),
    `Opens in: ${p.opening}`,
    ...(p.others.length ? [`Also: ${p.others.join(' · ')}`] : []),
    ...(p.cast.length ? [`Cast: ${p.cast.map(m => m.name).join(', ')}`] : []),
    saved ? 'Saved. Start it to play.' : 'Not saved yet: tell Claude what to change, or save it.',
  ]
}

/** The preview cut to what the browser shows while the game is written (see FrontBuild in ./home.ts). */
export function frontBuildOf(p: BuildPreview, saved: boolean): FrontBuild {
  return { title: p.title, pitch: p.pitch, opening: p.opening, others: p.others, cast: p.cast.map(c => ({ name: c.name, kind: c.kind, look: c.look })), saved }
}
