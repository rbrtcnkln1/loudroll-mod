// Playtest observer: the game watches itself while it is played.
//
// Pure detectors look at the world, the computed frame layout and the rendered
// SVG and return issues. An Observer de-duplicates them (same issue + entities
// within 30 s is one line with a count), keeps the last 50 for a compact
// summary and hands JSON lines to a Sink (the log file). Nothing here draws
// into the pane or talks to the player; Claude reads the log.
//
// Wiring (register.tsx) is additive: it calls the observer from the render,
// clock, tool and prompt hooks and serves `/loudroll-dev-observe`.

import { ACTIONS, CHAR_SPRITES, GRID_H, GRID_W, ITEM_SPRITES, MOVE_ACTIONS, PROPS, isBedtime } from './vendor.js'
import type { TabletopAction, TabletopPatch, TabletopWorld } from '../types'
import { ROLL_FADE, ROLL_HOLD, ROLL_TUMBLE } from './vendor.js'
import type { Frame, Sim, SpriteDraw } from './vendor.js'
import { MAP_H, MAP_W } from './vendor.js'
import { farWalkTile, nameTags, sceneBlocked, travelPhrase } from './vendor.js'
import { resolveMotions, type MotionReading } from './motion/vendor.js'

// ---------- shapes ----------

export type Severity = 'info' | 'warn' | 'error'
export type Kind =
  | 'sprite-overlap' | 'bubble-covers-sprite' | 'bubble-covers-tag' | 'tag-overlap'
  | 'entity-not-drawn' | 'entity-off-board' | 'entity-bad-sprite' | 'drawn-not-in-world'
  | 'text-truncated' | 'pane-blank' | 'hud-nobody' | 'hud-overflow'
  | 'patch-rejected' | 'tool-refused' | 'stuck-animation' | 'frame-spike' | 'dropped-ticks' | 'watchdog-restart'
  | 'lamplight-rule' | 'hook-error' | 'turn-count' | 'silent-turn' | 'silent-move' | 'save-stuck' | 'observer'

/** What a detector finds. */
export type Issue = { kind: Kind; severity: Severity; detail: string; entities?: string[] }

/** One JSON line of the log. `count` is how many times it happened inside the dedupe window. */
export type LogLine = {
  ts: string
  campaign: string
  mode: string
  seq: number
  kind: Kind
  severity: Severity
  detail: string
  entities?: string[]
  count: number
  /** When it last repeated (only present when count > 1). */
  last?: string
}

export type Ctx = { campaign: string; mode: string; seq: number }

export const DEDUPE_MS = 30_000
export const MAX_RECENT = 50
export const ROTATE_BYTES = 1_000_000
/** Text longer than this in a tag / bubble is shown cut. */
export const NAME_TAG_MAX = 12
export const LOG_DIRNAME = 'loudroll-observer'
export const LOG_FILENAME = 'observer.jsonl'

// ---------- geometry ----------

export type Rect = { x: number; y: number; w: number; h: number }
export const overlapArea = (a: Rect, b: Rect): number => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
  return w > 0 && h > 0 ? w * h : 0
}
const area = (r: Rect) => r.w * r.h

/** The body's footprint on the map: feet at (x, y). */
export function spriteRect(s: Pick<SpriteDraw, 'x' | 'y' | 'kind'>): Rect {
  return s.kind === 'item' ? { x: s.x - 4, y: s.y - 9, w: 8, h: 9 } : { x: s.x - 6, y: s.y - 20, w: 12, h: 20 }
}

/** Where each name tag lands, read off the renderer's own tag layout. */
export function tagRects(sprites: SpriteDraw[]): { name: string; rect: Rect }[] {
  const out: { name: string; rect: Rect }[] = []
  const re = /<text x="(-?\d+)" y="(-?\d+)"[^>]*font-size="4\.5"[^>]*>([^<]*)<\/text>/g
  let m: RegExpExecArray | null
  const svg = nameTags(sprites)
  while ((m = re.exec(svg))) {
    const name = m[3]!.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    const w = name.length * 2.75
    out.push({ name, rect: { x: Number(m[1]) - w / 2, y: Number(m[2]) - 4, w, h: 5 } })
  }
  return out
}

/** Speech bubble boxes as the renderer placed them (paper-coloured body path), in frame bubble order. */
export function bubbleRects(svg: string): Rect[] {
  const out: Rect[] = []
  const re = /<path fill="#(?:fffdf0|fff1d6)" d="M(-?\d+) (-?\d+)h(\d+)v(\d+)h-\d+z/g
  let m: RegExpExecArray | null
  while ((m = re.exec(svg))) out.push({ x: Number(m[1]) - 1, y: Number(m[2]), w: Number(m[3]) + 2, h: Number(m[4]) })
  return out
}

// ---------- detectors (pure) ----------

const live = (s: SpriteDraw) => !s.lying && !s.pile

/** Sprite-sprite overlap, bubbles on top of other bodies or name tags, name tags on name tags. */
export function detectLayout(frame: Frame, svg: string): Issue[] {
  const issues: Issue[] = []
  const sprites = frame.sprites.filter(live)
  for (let i = 0; i < sprites.length; i++) {
    for (let j = i + 1; j < sprites.length; j++) {
      const a = sprites[i]!, b = sprites[j]!
      const ra = spriteRect(a), rb = spriteRect(b)
      const o = overlapArea(ra, rb)
      if (o > 0.5 * Math.min(area(ra), area(rb))) issues.push({ kind: 'sprite-overlap', severity: 'warn', detail: `${a.name} and ${b.name} are drawn on top of each other (${Math.round((o / Math.min(area(ra), area(rb))) * 100)}%)`, entities: [a.id, b.id].sort() })
    }
  }
  const tags = tagRects(frame.sprites.filter(s => s.kind !== 'item' && !s.lying))
  for (let i = 0; i < tags.length; i++) {
    for (let j = i + 1; j < tags.length; j++) {
      if (overlapArea(tags[i]!.rect, tags[j]!.rect) > 1) issues.push({ kind: 'tag-overlap', severity: 'warn', detail: `name tags "${tags[i]!.name}" and "${tags[j]!.name}" overlap` })
    }
  }
  const boxes = bubbleRects(svg)
  boxes.forEach((r, i) => {
    const speaker = frame.bubbles[i]
    const who = speaker?.id ?? `#${i}`
    for (const s of sprites) {
      if (s.id === speaker?.id) continue
      const rs = spriteRect(s)
      if (overlapArea(r, rs) > 0.2 * area(rs)) issues.push({ kind: 'bubble-covers-sprite', severity: 'warn', detail: `${who}'s speech bubble covers ${s.name}`, entities: [who, s.id].sort() })
    }
    for (const t of tags) {
      if (overlapArea(r, t.rect) > 1) issues.push({ kind: 'bubble-covers-tag', severity: 'warn', detail: `${who}'s speech bubble covers the name tag "${t.name}"`, entities: [who] })
    }
  })
  return issues
}

/** World entities that are not drawn, are off the board, have no sprite art, or things drawn that are not in the world. */
export function detectEntities(world: TabletopWorld, frame: Frame): Issue[] {
  const issues: Issue[] = []
  const drawn = new Map(frame.sprites.map(s => [s.id, s]))
  const inWorld = new Set(world.entities.map(e => e.id))
  const known = new Set<string>([...CHAR_SPRITES, ...ITEM_SPRITES, ...PROPS])
  for (const e of world.entities) {
    if (!Number.isInteger(e.x) || !Number.isInteger(e.y) || e.x < 0 || e.y < 0 || e.x >= GRID_W || e.y >= GRID_H) issues.push({ kind: 'entity-off-board', severity: 'error', detail: `${e.name} is at (${e.x},${e.y}), off the ${GRID_W}x${GRID_H} board`, entities: [e.id] })
    if (!known.has(e.sprite)) issues.push({ kind: 'entity-bad-sprite', severity: 'error', detail: `${e.name} has no sprite art for "${e.sprite}"`, entities: [e.id] })
    const s = drawn.get(e.id)
    if (!s) { issues.push({ kind: 'entity-not-drawn', severity: 'error', detail: `${e.name} is in the world at (${e.x},${e.y}) but not in the frame`, entities: [e.id] }); continue }
    if (s.x < 0 || s.y < 0 || s.x > MAP_W || s.y > MAP_H + 8) issues.push({ kind: 'entity-off-board', severity: 'warn', detail: `${e.name} is drawn off the map at pixel (${s.x},${s.y})`, entities: [e.id] })
    else if (s.alpha <= 0.02 && !s.lying && !s.pile && !(e.dead)) issues.push({ kind: 'entity-not-drawn', severity: 'warn', detail: `${e.name} is invisible (alpha ${s.alpha.toFixed(2)}) but alive`, entities: [e.id] })
  }
  for (const s of frame.sprites) {
    // An exit ghost (#382) is drawn after the world dropped it, on purpose, for well under a second.
    if (!inWorld.has(s.id) && !s.ghost) issues.push({ kind: 'drawn-not-in-world', severity: 'warn', detail: `${s.name} is drawn but not in the world`, entities: [s.id] })
  }
  return issues
}

/** Greedy word wrap, the same limits the renderer uses for speech bubbles. */
function wrapCount(text: string, width: number): number {
  let lines = 0
  let cur = ''
  for (const w of text.split(/\s+/)) {
    if (!cur) cur = w
    else if ((cur + ' ' + w).length <= width) cur += ' ' + w
    else { lines++; cur = w }
    while (cur.length > width) { lines++; cur = cur.slice(width) }
  }
  return cur ? lines + 1 : lines
}

/** Text the pane cuts short: long names (tags keep 12), long speech (5 lines, 4 in a crowd), scene and title. */
export function detectTruncation(world: TabletopWorld, frame: Frame): Issue[] {
  const issues: Issue[] = []
  for (const e of world.entities) {
    if (e.kind !== 'item' && e.name.length > NAME_TAG_MAX) issues.push({ kind: 'text-truncated', severity: 'info', detail: `name "${e.name}" (${e.name.length} chars) is cut to ${NAME_TAG_MAX} in its tag`, entities: [e.id] })
  }
  const crowd = frame.bubbles.length > 1
  for (const b of frame.bubbles) {
    const lines = wrapCount(b.text, crowd ? 22 : 26)
    const max = crowd ? 4 : 5
    if (lines > max) issues.push({ kind: 'text-truncated', severity: 'warn', detail: `${b.id}'s speech (${b.text.length} chars, ${lines} lines) is cut to ${max} lines`, entities: [b.id] })
  }
  const soft = frame.mood === 'lamplight'
  const noir = frame.mood === 'mystery'
  // The limits the renderer really uses: the mystery header has its own (title 40, room name 22).
  const titleMax = soft ? 24 : noir ? 40 : 32
  if (frame.title.length > titleMax) issues.push({ kind: 'text-truncated', severity: 'info', detail: `title "${frame.title}" is cut to ${titleMax} chars` })
  const sceneMax = soft ? 24 : noir ? 22 : 44 - (frame.biome.length + 3)
  if (frame.sceneName.length > sceneMax) issues.push({ kind: 'text-truncated', severity: 'info', detail: `scene name "${frame.sceneName}" is cut to ~${sceneMax} chars` })
  return issues
}

/** The pane drew nothing while a campaign is active. */
export function detectBlank(world: TabletopWorld | null, svg: string | null | undefined): Issue[] {
  if (!world?.active) return []
  if (!svg || svg.length < 400 || !svg.includes('<svg')) return [{ kind: 'pane-blank', severity: 'error', detail: `the pane rendered ${svg ? `only ${svg.length} chars` : 'nothing'} while "${world.title}" is active` }]
  return []
}

/** The HUD says nobody is here while the world has people (the party row lists the NPC cast when there are no heroes, so the placeholder text itself is the bug). */
export function detectHud(world: TabletopWorld, frame: Frame, svg: string): Issue[] {
  const people = world.entities.filter(e => e.kind !== 'item')
  if (people.length > 0 && /Nobody here yet|No party on the map yet/i.test(svg)) {
    return [{ kind: 'hud-nobody', severity: 'warn', detail: `the HUD shows "Nobody here yet" but the world has ${people.length} character${people.length === 1 ? '' : 's'}: ${people.map(p => p.name).join(', ')}`, entities: people.map(p => p.id).sort() }]
  }
  return []
}

/** Animations or timers in the sim that outlive their own duration. */
export function detectStuck(sim: Sim): Issue[] {
  const issues: Issue[] = []
  for (const [id, v] of Object.entries(sim.vis)) {
    if (v.anim && v.anim.t > v.anim.dur * 2 + 20) issues.push({ kind: 'stuck-animation', severity: 'warn', detail: `${id} has been in "${v.anim.type}" for ${v.anim.t} ticks (duration ${v.anim.dur})`, entities: [id] })
    if (v.say && v.say.t > v.say.dur * 2 + 40) issues.push({ kind: 'stuck-animation', severity: 'warn', detail: `${id}'s speech bubble has been up for ${v.say.t} ticks (duration ${v.say.dur})`, entities: [id] })
    if (v.moving && v.path.length === 0 && Math.abs(v.px - v.tx) < 0.01 && Math.abs(v.py - v.ty) < 0.01) issues.push({ kind: 'stuck-animation', severity: 'warn', detail: `${id} is flagged moving but has arrived`, entities: [id] })
    if (v.charge && v.walkT > 400) issues.push({ kind: 'stuck-animation', severity: 'warn', detail: `${id} has been charging ${v.charge.target} for ${v.walkT} steps`, entities: [id] })
  }
  const stale = sim.pending.filter(p => sim.tick - p.at > 200)
  if (stale.length) issues.push({ kind: 'stuck-animation', severity: 'warn', detail: `${stale.length} queued event(s) are over 200 ticks late` })
  if (sim.roll && sim.roll.t > ROLL_TUMBLE + ROLL_HOLD + ROLL_FADE + 40) issues.push({ kind: 'stuck-animation', severity: 'warn', detail: `the dice tray has been up for ${sim.roll.t} ticks` })
  return issues
}

/** Lamplight must be gentle: no dice, no combat, no hp, no monsters. */
const VIOLENT: readonly string[] = ['attack', 'charge', 'die', 'hurt', 'flee', 'cower', 'smash', 'chase']
/** The character HUD band could not show everything: slots dropped (warn) or texts shortened (info). Fed by the band's own layout. */
export function detectHudOverflow(o: { surface: string; columns: number; rows: number; cells: number; dropped: number; truncated: number }): Issue[] {
  const where = `on ${o.surface} (${o.columns} columns, ${o.rows} row${o.rows === 1 ? '' : 's'})`
  const out: Issue[] = []
  if (o.dropped > 0) out.push({ kind: 'hud-overflow', severity: 'warn', detail: `the character HUD dropped ${o.dropped} of ${o.cells} slot${o.cells === 1 ? '' : 's'} ${where}: too wide for the band` })
  if (o.truncated > 0) out.push({ kind: 'hud-overflow', severity: 'info', detail: `the character HUD shortened ${o.truncated} slot${o.truncated === 1 ? '' : 's'} ${where}` })
  return out
}

export function detectLamplightPatch(world: TabletopWorld | null, patch: TabletopPatch): Issue[] {
  if (!isBedtime(world) || !world.active) return []
  const issues: Issue[] = []
  for (const a of patch.actions ?? []) {
    if (VIOLENT.includes(a.action)) issues.push({ kind: 'lamplight-rule', severity: 'error', detail: `Lamplight story used the "${a.action}" action on ${a.id}`, entities: [a.id] })
  }
  for (const e of patch.entities ?? []) {
    if (e.kind === 'monster') issues.push({ kind: 'lamplight-rule', severity: 'error', detail: `Lamplight story added a monster (${e.name ?? e.id})`, entities: [e.id] })
    if (e.hp !== undefined || e.maxHp !== undefined) issues.push({ kind: 'lamplight-rule', severity: 'warn', detail: `Lamplight story set hp on ${e.name ?? e.id}`, entities: [e.id] })
  }
  return issues
}
export function detectLamplightRoll(world: TabletopWorld | null, label?: string): Issue[] {
  if (!isBedtime(world) || !world.active) return []
  return [{ kind: 'lamplight-rule', severity: 'warn', detail: `a dice roll was made during a Lamplight story${label ? ` ("${label}")` : ''}` }]
}

/** The sleep-timer counter looks wrong: more turns than patches, or many messages with no story. */
export function detectTurnCount(world: TabletopWorld | null, metaStreak: number): Issue[] {
  if (!isBedtime(world) || !world.active) return []
  const issues: Issue[] = []
  if (world.bedtime.turns > world.seq) issues.push({ kind: 'turn-count', severity: 'warn', detail: `sleep timer is at turn ${world.bedtime.turns} but only ${world.seq} patches were ever applied` })
  if (metaStreak >= 4) issues.push({ kind: 'turn-count', severity: 'info', detail: `${metaStreak} messages in a row did not advance the story (no world patch); the timer did not count them` })
  return issues
}

/** The patch parts the board shows; a log line, a HUD declaration or HUD state alone change nothing the player sees. */
const BOARD_PARTS = ['scene', 'entities', 'actions', 'say', 'remove', 'fx', 'clue'] as const
export const changesBoard = (patch: TabletopPatch): boolean => BOARD_PARTS.some(k => { const v = patch[k]; return Array.isArray(v) ? v.length > 0 : v !== undefined })

/**
 * Every narrated beat changes the board (#393). A turn the player started and the Game Master narrated without one
 * visible change leaves the pane frozen: this gives the player's hero a light bulb so the board moves, or nothing
 * (null) when nobody is on it.
 */
export function fallbackBeat(world: TabletopWorld): TabletopPatch | null {
  const who = world.entities.find(e => e.kind === 'hero' && (e.hp === undefined || e.hp > 0)) ?? world.entities.find(e => e.kind !== 'item' && (e.hp === undefined || e.hp > 0))
  return who ? { actions: [{ id: who.id, action: 'emote', emote: 'idea' }] } : null
}

/** Whether a patch carries someone somewhere (a scene cut, a new x/y or a movement action): what the pane shows as movement. */
export const movesBoard = (patch: TabletopPatch): boolean =>
  patch.scene !== undefined || !!patch.entities?.some(e => e.x !== undefined || e.y !== undefined) || !!patch.actions?.some(a => MOVE_ACTIONS.includes(a.action))

/**
 * Movement verbs by style, each needing a direction cue within a few words ("creeps along the wall toward", "dashes across
 * the yard"): a verb alone is mostly idiom ("heart racing", "arms crossed", "the following morning", "a bolt of lightning").
 * Stealth, water and air are asked before a run, and a run before the plain walk.
 */
const DIRECTION = String.raw`(?:\s+\w+){0,3}\s+(?:to|toward|towards|over|across|into|through|past|along|down|up|for|after|around|closer|forward|at)\b`
const sense = (verbs: string) => new RegExp(String.raw`\b(?:${verbs})\b${DIRECTION}`, 'i')
const MOVE_SENSES: readonly [RegExp, 'sneak' | 'swim' | 'fly' | 'run' | 'walk'][] = [
  [sense('sneak\\w*|snuck|creep\\w*|crept|tiptoe\\w*|slink\\w*'), 'sneak'],
  [sense('swim\\w*|swam|wade\\w*|paddle\\w*'), 'swim'],
  [sense('fly|flies|flew|float\\w*|soar\\w*|glide\\w*|drift\\w*'), 'fly'],
  [sense('run|runs|ran|dash\\w*|sprint\\w*|rush\\w*|bolts|bolted|charg\\w*|lunge[sd]?|pounce[sd]?'), 'run'],
  [sense('walk\\w*|stride[sd]?|stroll\\w*|approach\\w*|cross(?:es|ed)|climb\\w*|follows?|step(?:s|ped)?|heads?|headed|moves?|moved|goes|went|comes?|came'), 'walk'],
]
/** A sentence that only offers, doubts, denies, asks or flees to somewhere unnamed describes no move on the board. */
const NOT_A_MOVE = /\?|\b(?:could|would|might|may|should|can|will|won't|cannot|can't|not|never|n't|if|away|off|back|home|out)\b/i
const sentences = (text: string): string[] => text.split(/(?<=[.!?])\s+|\n+/).map(t => t.trim()).filter(Boolean)
/** Where `word` first appears in `text` as a whole word (-1 when it does not, or is too short to mean anything). Not a regex: names are the Game Master's words. */
const indexIn = (text: string, word: string): number => {
  if (word.length < 3) return -1
  const lower = text.toLowerCase()
  const w = word.toLowerCase()
  for (let i = lower.indexOf(w); i >= 0; i = lower.indexOf(w, i + 1)) {
    if (!/\w/.test(lower[i - 1] ?? ' ') && !/\w/.test(lower[i + w.length] ?? ' ')) return i
  }
  return -1
}

/**
 * A narrated move with no movement patch gets a sensible default (movement into gameplay, #393's other half). Whoever the
 * first moving sentence names (by name or sprite; the hero also as "you") is the mover. The hero goes to the next thing the
 * sentence names, else the nearest body; anyone else comes to the hero, and only when the sentence says "you" or the hero's
 * name. The style is the verb's: sneak, swim, fly, a run (a chase) or a plain walk. Null when the text moves nobody, the
 * mover is already beside the target, or the sentence only offers, doubts or flees. Pure: the caller applies it and checks
 * that somebody moved (`movedAnyone`).
 */
export function fallbackMove(world: TabletopWorld, narration: string): TabletopPatch | null {
  const living = world.entities.filter(e => e.kind !== 'item' && !(e.hp !== undefined && e.hp <= 0) && !e.dead)
  const hero = living.find(e => e.kind === 'hero')
  if (!hero) return null
  /** "Keep running", "head for the cliff path": nothing to walk up to, so cross the place they are in (a far walk, never a scene cut). */
  const travel = (sentence: string): TabletopPatch | null => {
    const trip = travelPhrase(sentence)
    if (!trip) return null
    const blocked = sceneBlocked(world.scene)
    for (const e of world.entities) if (e.id !== hero.id) blocked.add(`${e.x},${e.y}`)
    const far = farWalkTile(hero, blocked, trip.edge)
    return far ? { entities: [{ id: hero.id, x: far.x, y: far.y }], actions: [{ id: hero.id, action: 'walk', ...(trip.pace === 'run' ? { move: { pace: 'run' as const } } : {}) }] } : null
  }
  for (const sentence of sentences(narration.replace(/["“][^"”]*["”]/g, ' '))) { // speech moves nobody: only the telling does
    const style = NOT_A_MOVE.test(sentence) ? undefined : MOVE_SENSES.find(([re]) => re.test(sentence))?.[1]
    if (!style) { const far = travel(sentence); if (far) return far; continue }
    const mention = (e: { name: string; sprite: string }, ...more: string[]) =>
      Math.min(...[...e.name.split(/\s+/), e.sprite, ...more].map(w => indexIn(sentence, w)).filter(i => i >= 0), Infinity)
    const heroAt = mention(hero, 'you', 'your')
    const named = world.entities
      .filter(e => e.id !== hero.id && !e.dead)
      .map(e => ({ e, at: mention(e) }))
      .filter(m => m.at < Infinity)
      .sort((a, b) => a.at - b.at)
    const firstLiving = named.find(m => m.e.kind !== 'item')
    const actor = firstLiving && firstLiving.at < heroAt ? firstLiving.e : hero
    if (actor !== hero && heroAt === Infinity) continue // "Gnarl bolts for the woods": nobody to come to
    const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y)
    const nearest = world.entities.filter(e => e.id !== hero.id && !e.dead).sort((a, b) => dist(hero, a) - dist(hero, b))
    const target = actor === hero ? ([...named.map(m => m.e), ...nearest].find(t => t.id !== actor.id)) : hero
    if (!target && actor === hero) return travel(sentence)
    if (!target || dist(actor, target) <= 1) return null
    return { actions: [{ id: actor.id, action: style === 'run' ? 'chase' : style, target: target.id }] }
  }
  return null
}

/**
 * What a cosmetic reading may play where someone stands. The verbs here are all pure show: none changes hp, items or a
 * position (a flee or a chase would, so they play as a walk and the recipe's `to`/`away`/`anchor` are dropped).
 */
const POSES: readonly TabletopAction[] = ['sneak', 'fly', 'swim', 'jump', 'spin', 'dance', 'celebrate', 'cower', 'sweat', 'dodge']
/** Words that start a name without naming anyone ("The Wanderer", "Old Tom", "Sir Rob"): they never prove a sentence is about someone. */
const TITLE_WORDS = new Set(['the', 'old', 'young', 'sir', 'lady', 'lord', 'miss', 'mrs', 'mister', 'dame', 'little', 'big', 'a', 'an'])
/** The recipe words that decide where someone ends up: a pose in place never carries them. */
const DESTINATION = ['to', 'away', 'anchor']
/** Letters and digits only, one space between words: the form two spellings of one sentence agree on. */
const flat = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
/** Words before the verb that put the motion somewhere other than the present beat ("will dance", "was dancing", "hears the rumour that"). */
const NOT_NOW = /\b(will|would|shall|going to|was|were|used to|once|rumou?rs?|legends?|hears?|heard|recalls?|remembers?)\b/
/** Words anywhere in the sentence that say the motion has stopped ("dances no more"). */
const STOPPED = /\b(no more|no longer)\b/
/** A mystery's cast stands in a room: only poses, never travel (pacing, backing off in place, sweating, flinching). */
const MYSTERY_POSES: readonly TabletopAction[] = ['cower', 'sweat', 'dodge']

/** The verb to play a narrated reading in place, or null when standing there it would show nothing. */
function inPlaceAction(r: MotionReading, poseOnly: boolean): TabletopAction | null {
  const m = r.recipe ?? {}
  const a = r.action ?? 'walk'
  if (poseOnly) {
    if (MYSTERY_POSES.includes(a)) return a
    return m.path === 'pace' || (m.face === 'back' && a === 'walk') ? 'walk' : null
  }
  if (POSES.includes(a)) return a
  if (a === 'leap') return m.to !== undefined || m.away ? null : 'jump' // a leap over or toward something is travel: nothing to show in place
  if (a !== 'walk' && a !== 'flee' && a !== 'chase' && a !== 'charge') return null
  if (m.body === 'crouch' || m.pace === 'creep') return 'sneak'
  if (m.body === 'spin') return 'spin'
  if (m.bob === 'hop' || (m.height ?? 0) > 0) return 'jump'
  return m.path === 'pace' ? 'walk' : null
}

/**
 * The cosmetic half of the narration fallback (generative motion KTD9, R6). When the Game Master narrated a named character
 * moving and its patch moved nobody (`fallbackMove` found no travel, or it changed nothing), the board still shows the
 * motion where the character stands: a crouch-creep, a hop, a spin, a pace. It never invents a position: `to`, `away` and
 * `anchor` are dropped. The subject has to be named in the sentence (by name, id or sprite; the hero also as "you"), and
 * negated, hypothetical and world-changing readings play nothing ("Wren doesn't move"), and so does anyone the Game Master's own
 * patch already acted this turn (`acted`). Mystery plays poses only.
 * Pure: the caller applies it, then falls back to the light bulb when it is null.
 */
export function fallbackPose(world: TabletopWorld, narration: string, acted: readonly string[] = []): TabletopPatch | null {
  const alive = world.entities.filter(e => e.kind !== 'item' && !e.dead && !(e.hp !== undefined && e.hp <= 0))
  const hero = alive.find(e => e.kind === 'hero')
  if (!alive.length) return null
  const poseOnly = world.mode === 'mystery'
  const actions: NonNullable<TabletopPatch['actions']> = []
  const told = sentences(narration.slice(0, 4000).replace(/\s+/g, ' ').replace(/["“][^"”]*["”]/g, ' ').replace(/(^|\s)['‘][^'’]*['’](?=[\s.,!?;:]|$)/g, ' ')) // speech moves nobody (an apostrophe inside a word is not a quote): only the telling does
  for (const r of resolveMotions(told.join(' '), alive, { hero: hero?.id })) {
    const who = alive.find(e => e.id === r.subject)
    if (!who || r.negated || r.hypothetical || r.effect || !r.recipe || acted.includes(who.id) || actions.some(a => a.id === who.id)) continue
    // the subject has to open the sentence's telling: named before the verb (the resolver defaults to the hero when it names
    // nobody, and "Everyone dances around you" is not about the hero). `said` comes from the resolver's cleaned text, so
    // everything is compared as plain words.
    const text = flat(told.find(t => flat(t).includes(flat(r.said))) ?? '')
    const verbAt = indexIn(text, flat(r.verb).split(' ')[0] ?? '')
    const names = [...who.name.split(/\s+/).filter(w => !TITLE_WORDS.has(w.toLowerCase())), who.sprite, who.id, ...(who === hero ? ['you', 'your'] : [])]
    const mentions = names.map(w => indexIn(text, flat(w))).filter(i => i >= 0)
    const named = mentions.length > 0 && (verbAt < 0 || Math.min(...mentions) < verbAt)
    if (STOPPED.test(text) || (verbAt > 0 && NOT_NOW.test(text.slice(0, verbAt)))) continue
    const action = named ? inPlaceAction(r, poseOnly) : null
    if (!action) continue
    const style = Object.fromEntries(Object.entries(r.recipe).filter(([k]) => !DESTINATION.includes(k)))
    actions.push({ id: who.id, action, ...(Object.keys(style).length ? { move: style } : {}) })
    if (actions.length >= 2) break
  }
  return actions.length ? { actions } : null
}

/** Whether applying a patch put any body on a different tile: the check that a default move was shown. */
export const movedAnyone = (before: TabletopWorld, after: TabletopWorld): boolean =>
  after.entities.some(e => { const was = before.entities.find(b => b.id === e.id); return !!was && (was.x !== e.x || was.y !== e.y) })

/** The turn ended with no patch that changed the board: the issue handed to the Game Master next turn. */
export function detectSilentTurn(fellBack: boolean, how = 'added an emote'): Issue[] {
  return [{ kind: 'silent-turn', severity: 'warn', detail: `a narrated turn sent no world patch that changes the board${fellBack ? ` (the mod ${how} so the pane moved)` : ''}; send loudroll_world with every beat, a cut-away to another place as a scene patch` }]
}

/** The narration moved someone and no patch did: the issue handed to the Game Master next turn. */
export function detectSilentMove(fellBack: boolean, how = 'walked them'): Issue[] {
  return [{ kind: 'silent-move', severity: 'warn', detail: `the narration moved someone but no patch did${fellBack ? ` (the mod ${how})` : ''}; put every movement on the board: a new x,y or walk (approach), sneak, chase, flee, leap, fly, swim; or as "how, in a few words" on any action` }]
}

/** Every patch action the world knows. Used by tests and by detectLamplightPatch's allow-list sanity. */
export const KNOWN_ACTIONS = ACTIONS

// ---------- observer: dedupe, recent list, sink ----------

/** An edit to the log file. `update` raises the count on a line written earlier. */
export type SinkOp = { type: 'append'; line: string } | { type: 'update'; ts: string; kind: string; ents: string; count: number; last: string }
export type Sink = { apply: (ops: SinkOp[]) => Promise<void>; clear: () => Promise<void> }

/** How many consecutive checks must show a visual issue before it counts (the sim sorts out hops and walks on its own). */
const PERSIST: Partial<Record<Kind, number>> = {
  'sprite-overlap': 4, 'bubble-covers-sprite': 4, 'bubble-covers-tag': 4, 'tag-overlap': 4,
  'entity-not-drawn': 3, 'drawn-not-in-world': 3, 'pane-blank': 2, 'hud-nobody': 3, 'stuck-animation': 2,
}

const entsKey = (e?: string[]) => (e ? [...e].sort().join(',') : '')

export type Observer = ReturnType<typeof createObserver>

export function createObserver(opts: { now?: () => number; sink?: Sink | null } = {}) {
  const now = opts.now ?? (() => Date.now())
  let sink = opts.sink ?? null
  let enabled = true
  const recent: LogLine[] = []
  const open = new Map<string, { line: LogLine; at: number }>()
  const streak = new Map<string, number>()
  let queue: SinkOp[] = []
  let flushing: Promise<void> | null = null

  const iso = (t: number) => new Date(t).toISOString()

  function emit(ctx: Ctx, issue: Issue): LogLine | null {
    if (!enabled) return null
    const t = now()
    const key = `${issue.kind}|${entsKey(issue.entities)}|${issue.kind === 'hook-error' || issue.kind === 'observer' || issue.kind === 'patch-rejected' || issue.kind === 'tool-refused' || issue.kind === 'lamplight-rule' || issue.kind === 'text-truncated' || issue.kind === 'hud-overflow' || issue.kind === 'turn-count' || issue.kind === 'silent-turn' || issue.kind === 'silent-move' || issue.kind === 'tag-overlap' || issue.kind === 'stuck-animation' ? issue.detail.slice(0, 80) : ''}`
    const prior = open.get(key)
    if (prior && t - prior.at <= DEDUPE_MS) {
      prior.line.count++
      prior.line.last = iso(t)
      prior.at = t
      queue.push({ type: 'update', ts: prior.line.ts, kind: prior.line.kind, ents: entsKey(prior.line.entities), count: prior.line.count, last: prior.line.last })
      return prior.line
    }
    const line: LogLine = {
      ts: iso(t), campaign: ctx.campaign, mode: ctx.mode, seq: ctx.seq, kind: issue.kind, severity: issue.severity, detail: issue.detail,
      ...(issue.entities?.length ? { entities: [...issue.entities].sort() } : {}), count: 1,
    }
    open.set(key, { line, at: t })
    if (open.size > 200) for (const [k, v] of open) if (t - v.at > DEDUPE_MS) open.delete(k)
    recent.push(line)
    if (recent.length > MAX_RECENT) recent.splice(0, recent.length - MAX_RECENT)
    queue.push({ type: 'append', line: JSON.stringify(line) })
    return line
  }

  return {
    get enabled() { return enabled },
    set enabled(v: boolean) { enabled = v; if (!v) streak.clear() },
    setSink(s: Sink | null) { sink = s },
    /** Seed the in-memory recent list (after a hot reload, from $.state). */
    seed(lines: LogLine[]) { if (!recent.length) recent.push(...lines.slice(-MAX_RECENT)) },
    recent: () => recent,

    /** Report issues found this instant (rejections, errors, rule breaks). */
    report(ctx: Ctx, issues: Issue[]): LogLine[] {
      const out: LogLine[] = []
      for (const i of issues) { const l = emit(ctx, i); if (l) out.push(l) }
      return out
    },
    /** Report the issues a periodic check found; a visual issue must persist across several checks to count. */
    observe(ctx: Ctx, issues: Issue[]): LogLine[] {
      if (!enabled) return []
      const seen = new Set<string>()
      const out: LogLine[] = []
      for (const i of issues) {
        const k = `${i.kind}|${entsKey(i.entities)}|${i.detail.slice(0, 60)}`
        seen.add(k)
        const n = (streak.get(k) ?? 0) + 1
        streak.set(k, n)
        if (n === (PERSIST[i.kind] ?? 1) || (n > (PERSIST[i.kind] ?? 1) && n % 60 === 0)) { const l = emit(ctx, i); if (l) out.push(l) }
      }
      for (const k of [...streak.keys()]) if (!seen.has(k)) streak.delete(k)
      return out
    },

    clear(): number {
      const n = recent.length
      recent.length = 0
      open.clear()
      streak.clear()
      queue = []
      void sink?.clear().catch(() => {})
      return n
    },

    /** Write queued lines to the sink. Safe to call often; one write at a time. */
    flush(): Promise<void> {
      if (!sink || queue.length === 0) return flushing ?? Promise.resolve()
      const run = async () => {
        while (queue.length && sink) {
          const ops = queue
          queue = []
          try { await sink.apply(ops) } catch { /* the log is best effort; play goes on */ }
        }
      }
      flushing = (flushing ?? Promise.resolve()).then(run).finally(() => { flushing = null })
      return flushing
    },
    pending: () => queue.length,
  }
}

// ---------- summary and command text ----------

export function summarizeIssues(lines: readonly LogLine[], opts: { enabled: boolean; path: string }): string {
  const head = `Playtest observer: ${opts.enabled ? 'ON' : 'OFF'}.`
  if (lines.length === 0) return `${head} No open issues.\nLog: ${opts.path}`
  const counts = new Map<string, number>()
  for (const l of lines) counts.set(l.kind, (counts.get(l.kind) ?? 0) + l.count)
  const byKind = [...counts].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} x${n}`).join(', ')
  const latest = lines.slice(-5).reverse().map(l => `  ${l.ts.slice(11, 19)} ${l.severity} ${l.kind}${l.count > 1 ? ` x${l.count}` : ''}: ${l.detail}`)
  return [`${head} ${lines.length} open issue${lines.length === 1 ? '' : 's'} (${byKind}).`, 'Most recent:', ...latest, `Log: ${opts.path}`].join('\n')
}

/** One hidden-context line for the Game Master when there are new warn/error issues since the last turn. */
export function turnBrief(lines: readonly LogLine[], sinceTs: string, path: string): string | null {
  const fresh = lines.filter(l => l.ts > sinceTs && l.severity !== 'info')
  if (fresh.length === 0) return null
  const items = fresh.slice(-5).map(l => `${l.kind}${l.count > 1 ? ` x${l.count}` : ''}: ${l.detail}`).join(' | ')
  const still = fresh.some(l => l.kind === 'silent-turn' || l.kind === 'silent-move') ? ` Your last turn moved nobody on the board: this reply, patch a move first (a new x,y, or walk, run, flee) for whoever speaks or reacts.` : ''
  return `Playtest observer: ${fresh.length} new issue${fresh.length === 1 ? '' : 's'} since last turn (${items}). Log: ${path}. Do not mention this in the story; fix what is in your control (for example, rejected patches) and keep playing.${still}`
}

// ---------- log file sink (works over any read/write) ----------

export type FileApi = { read: (path: string) => Promise<string | null>; write: (path: string, text: string) => Promise<void> }

/** The JSONL file: read, apply edits, write back; past ~1 MB the old file moves to observer.1.jsonl and a fresh one starts. */
export function fileSink(fs: FileApi, path: string, rotateBytes = ROTATE_BYTES): Sink {
  const rotated = path.replace(/\.jsonl$/, '.1.jsonl')
  return {
    async apply(ops) {
      const text = (await fs.read(path)) ?? ''
      const lines = text ? text.split('\n').filter(Boolean) : []
      const adds: string[] = []
      for (const op of ops) {
        if (op.type === 'append') { adds.push(op.line); continue }
        const mine = adds.findLastIndex(l => matches(l, op))
        if (mine >= 0) { adds[mine] = bump(adds[mine]!, op); continue }
        for (let i = lines.length - 1; i >= 0 && i >= lines.length - 400; i--) {
          if (matches(lines[i]!, op)) { lines[i] = bump(lines[i]!, op); break }
        }
      }
      let next = [...lines, ...adds].join('\n') + '\n'
      if (next.length > rotateBytes) {
        const keep = adds.length ? adds.join('\n') + '\n' : ''
        await fs.write(rotated, [...lines].join('\n') + '\n')
        next = keep
      }
      await fs.write(path, next)
    },
    async clear() {
      const text = await fs.read(path)
      if (text) await fs.write(rotated, text)
      await fs.write(path, '')
    },
  }
}

function matches(line: string, op: Extract<SinkOp, { type: 'update' }>): boolean {
  try {
    const o = JSON.parse(line) as LogLine
    return o.ts === op.ts && o.kind === op.kind && entsKey(o.entities) === op.ents
  } catch { return false }
}
function bump(line: string, op: Extract<SinkOp, { type: 'update' }>): string {
  const o = JSON.parse(line) as LogLine
  return JSON.stringify({ ...o, count: op.count, last: op.last })
}

/**
 * Older builds counted a Lamplight turn on every message. A story turn needs at least one world patch, so a counter above
 * the number of patches applied is inflated: bring it down to the patch count (and un-close a story the miscount closed).
 */
export function reconcileTurns(w: TabletopWorld): { world: TabletopWorld; from: number; to: number } | null {
  if (!isBedtime(w) || w.bedtime.turns <= w.seq) return null
  const to = w.seq
  const goodnight = to >= w.bedtime.sleepAfter ? w.bedtime.goodnight : false
  return { world: { ...w, bedtime: { ...w.bedtime, turns: to, goodnight } }, from: w.bedtime.turns, to }
}
