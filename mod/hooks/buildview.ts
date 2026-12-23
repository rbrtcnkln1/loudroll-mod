// #523: the build panel's own drawing: the progress strip (Kind ... Save), the place strip, and Gnarl the goblin sketching
// while Claude drafts. Pure SVG strings from the progress model (packages/campaign/src/buildprogress.ts, via ./vendor.js);
// the scene picture itself is the shared renderer's. A frame is a function of its inputs, so register.tsx redraws it through
// the draw gate and nothing here keeps time. Frames stay small: the pane host parses every one.

import { character, gridPaths, palFor, stepStates } from './vendor.js'
import type { BuildProgress } from './vendor.js'

const FONT = 'font-family="ui-monospace,Menlo,monospace"'
const INK = '#0a0910'
const PAPER = '#f2e8cf'
const DIM = '#3a3650'
export const STRIP_H = 44
export const PLACES_H = 34
export const WORKING_H = 96
/** One sketching frame lasts this long (the pane redraws at about this rate while Claude works). */
export const SKETCH_FRAME_MS = 400

export type Svgd = { svg: string; height: number }
const wrap = (width: number, height: number, body: string): Svgd => ({ svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`, height })

/** Text in an SVG is data: markup characters are escaped (host and Claude text reach these labels). */
const esc = (s: string): string => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string)

const clip = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

/** Seven chips: a tick for a finished step, the accent colour for the one in progress, a dim outline for what is ahead. */
export function stripSvg(p: BuildProgress, width: number, accent: string): Svgd {
  const steps = stepStates(p)
  const w = Math.floor((width - 8) / steps.length)
  const body = steps.map((s, i) => {
    const x = 4 + i * w
    const fill = s.state === 'done' ? '#2f5d3a' : s.state === 'now' ? accent : '#1b1829'
    const stroke = s.state === 'todo' ? DIM : INK
    const text = s.state === 'now' ? INK : s.state === 'done' ? '#d9f5dc' : '#8d88a8'
    const tick = s.state === 'done' ? `<path d="M${x + 10} 21l5 5 9-11" fill="none" stroke="#9be7a6" stroke-width="3" stroke-linecap="square"/>` : ''
    const tx = s.state === 'done' ? x + 30 : x + 10
    return `<g><rect x="${x}" y="6" width="${w - 4}" height="32" fill="${fill}" stroke="${stroke}" stroke-width="3"/>${tick}<text x="${tx}" y="28" ${FONT} font-size="14" font-weight="700" fill="${text}">${esc(s.label)}</text></g>`
  }).join('')
  return wrap(width, STRIP_H, body)
}

/** The other places, as a strip of labelled chips; the opening place first and lit. Empty when there is only one place. */
export function placesSvg(opening: string, others: readonly string[], width: number, accent: string): Svgd | null {
  if (!others.length) return null
  const names = [opening, ...others].slice(0, 6)
  const w = Math.floor((width - 8) / names.length)
  const max = Math.max(4, Math.floor((w - 20) / 9))
  const body = names.map((n, i) => {
    const x = 4 + i * w
    return `<g><rect x="${x}" y="3" width="${w - 4}" height="28" fill="${i === 0 ? accent : '#1b1829'}" stroke="${i === 0 ? INK : DIM}" stroke-width="3"/><text x="${x + 9}" y="23" ${FONT} font-size="13" font-weight="700" fill="${i === 0 ? INK : '#cfc9ea'}">${esc(clip(n, max))}</text></g>`
  }).join('')
  return wrap(width, PLACES_H, body)
}

const KIND_WORDS = { drafting: 'sketching the game', fixing: 'tidying a few details', placing: 'sketching a place' } as const

/**
 * Gnarl the goblin at a drawing board while Claude drafts: the pencil moves across the page, the dots count, and the clock
 * says how long it has been, so a long wait never looks frozen. `elapsed` is ms since the work began.
 */
export function workingSvg(kind: keyof typeof KIND_WORDS, elapsed: number, width: number, accent: string): Svgd {
  const frame = Math.floor(elapsed / SKETCH_FRAME_MS)
  const g = character({ sprite: 'goblin', dir: 'down', frame: 0, pose: 'stand', blink: frame % 6 === 5 })
  // the drawing arm reaches out to the page, alternating two cells
  const arm = frame % 2 ? [[13, 10], [14, 10]] : [[13, 9], [14, 9]]
  for (const [ax, ay] of arm) (g[ay!] as string[])[ax!] = 'S'
  const S = 4
  const x0 = 14
  const gob = `<g transform="translate(${x0} ${WORKING_H - 22 * S - 4}) scale(${S})" shape-rendering="crispEdges">${gridPaths(g, palFor('goblin'))}</g>`
  const px = x0 + 16 * S + 14
  const page = `<rect x="${px}" y="14" width="86" height="66" fill="${PAPER}" stroke="${INK}" stroke-width="3"/>`
  // the sketch grows line by line over the page (a repeating cycle of 8 strokes), the pencil at its tip
  const n = (frame % 8) + 1
  const strokes = Array.from({ length: n }, (_, i) => `<path d="M${px + 10} ${24 + i * 7}h${30 + ((i * 17) % 36)}" stroke="#5b4a2a" stroke-width="3"/>`).join('')
  const tipX = px + 10 + 30 + (((n - 1) * 17) % 36)
  const tipY = 24 + (n - 1) * 7
  const pencil = `<path d="M${tipX} ${tipY}l16 -10" stroke="${accent}" stroke-width="5"/>`
  const secs = Math.floor(elapsed / 1000)
  const clock = secs >= 5 ? ` ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}` : ''
  const said = `Gnarl is ${KIND_WORDS[kind]}${'.'.repeat(1 + (frame % 3))}${clock}`
  const text = `<text x="${px + 100}" y="52" ${FONT} font-size="17" font-weight="700" fill="${PAPER}">${esc(said)}</text>`
  return wrap(width, WORKING_H, `${gob}${page}${strokes}${pencil}${text}`)
}

/** The strip as one line of plain text (a terminal pane, and the picture's alt text): `[x] Kind  [x] Table  [>] Story  [ ] Cast ...`. */
export function stripLine(p: BuildProgress): string {
  return stepStates(p).map(s => `${s.state === 'done' ? '[x]' : s.state === 'now' ? '[>]' : '[ ]'} ${s.label}`).join('  ')
}
