// The Loudroll front door's header: the LOUDROLL logo, a d20 and Gnarl the goblin, drawn as pixel-style SVG for the top of
// the start screen (./home.ts adds the text below it). The first time anyone runs /loudroll the header plays a 3.6 s intro
// (the letters drop in, a d20 tumbles and lands on a natural 20, Gnarl pops up to wave); after that it only idles (Gnarl
// waves, sparkles twinkle). Pure: `t` is milliseconds since the intro began (null once it is over) and `phase` counts the
// idle beats, so a frame is a function of its inputs and the pane's draw gate (./draw.ts) decides how often one is asked for.
// Frames stay small (a few KB) on purpose: the pane host parses every one.

import { DIE_REST, DIE_TUMBLE, character, dieGroup, gridPaths, palFor } from './vendor.js'

/** How long the first-run intro plays before the screen settles. */
export const INTRO_MS = 3600
/** How often the pane is redrawn while the intro plays, and while the start screen idles. */
export const INTRO_FRAME_MS = 150
export const IDLE_FRAME_MS = 1000
/** One idle beat. */
export const IDLE_BEAT_MS = 1000

const LOGO = 'LOUDROLL'
/** 5x7 pixel letters, only the ones the logo needs. */
const GLYPHS: Record<string, string[]> = {
  L: ['X....', 'X....', 'X....', 'X....', 'X....', 'X....', 'XXXXX'],
  O: ['.XXX.', 'X...X', 'X...X', 'X...X', 'X...X', 'X...X', '.XXX.'],
  U: ['X...X', 'X...X', 'X...X', 'X...X', 'X...X', 'X...X', '.XXX.'],
  D: ['XXXX.', 'X...X', 'X...X', 'X...X', 'X...X', 'X...X', 'XXXX.'],
  R: ['XXXX.', 'X...X', 'X...X', 'XXXX.', 'X.X..', 'X..X.', 'X...X'],
}

const P = 8 // one logo pixel
const LETTER_W = 5 * P
const GAP = P
const LOGO_W = LOGO.length * (LETTER_W + GAP) - GAP
const LOGO_H = 7 * P
const DIE_PX = 72
const GNARL_SCALE = 4
const GNARL_W = 16 * GNARL_SCALE
const GNARL_H = 22 * GNARL_SCALE
const SPACE = 40
const GROUP_W = LOGO_W + SPACE + DIE_PX + SPACE + GNARL_W
export const HEADER_H = 124
const LOGO_Y = 30
const GOLD = '#f4c542'
const GOLD_SHADOW = '#6b4310'

const clamp01 = (n: number): number => Math.max(0, Math.min(1, n))
const snap = (n: number, step = 2): number => Math.round(n / step) * step

function letter(ch: string, x: number, y: number): string {
  const rows = GLYPHS[ch]!
  const cells: string[] = []
  rows.forEach((row, ry) => {
    let rx = 0
    while (rx < 5) {
      if (row[rx] !== 'X') { rx++; continue }
      let n = 1
      while (rx + n < 5 && row[rx + n] === 'X') n++
      cells.push(`M${x + rx * P} ${y + ry * P}h${n * P}v${P}h${-n * P}z`)
      rx += n
    }
  })
  return `<path d="${cells.join('')}"/>`
}

/** Where letter `i` is at intro time `t`: not yet dropped (null), falling, hopping once as it lands, or at rest. */
function letterY(i: number, t: number | null): number | null {
  if (t === null) return LOGO_Y
  const k = (t - i * 80) / 420
  if (k < 0) return null
  if (k < 1) return snap(LOGO_Y - 110 * (1 - k * k))
  const hop = (t - i * 80 - 420) / 160
  return hop >= 0 && hop < 1 ? snap(LOGO_Y - 8 * Math.sin(Math.PI * hop)) : LOGO_Y
}

function logo(x0: number, t: number | null): string {
  let shadow = ''
  let face = ''
  for (let i = 0; i < LOGO.length; i++) {
    const y = letterY(i, t)
    if (y === null) continue
    const x = x0 + i * (LETTER_W + GAP)
    shadow += letter(LOGO[i]!, x + 4, y + 4)
    face += letter(LOGO[i]!, x, y)
  }
  return `<g fill="${GOLD_SHADOW}">${shadow}</g><g fill="${GOLD}">${face}</g>`
}

/** The die: tumbling through faces, then a natural 20 with the crit sparkle. Starts at 700 ms. */
function die(x: number, t: number | null, phase: number): string {
  const ticks = t === null ? DIE_REST : Math.floor((t - 700) / 100)
  if (ticks < 0) return ''
  const face = ticks < DIE_TUMBLE ? String(((ticks * 7 + 3) % 19) + 1) : '20'
  const at = `translate(${x} ${(HEADER_H - DIE_PX) / 2}) scale(${DIE_PX / 24})`
  let twinkle = ''
  if (t === null) {
    // idle: two sparkles that swap every beat
    const pts: [number, number][] = phase % 2 ? [[2, 3], [21, 19]] : [[21, 4], [3, 20]]
    twinkle = `<path fill="#ffd24a" d="${pts.map(([sx, sy]) => `M${sx - 1} ${sy}h3v1h-3zM${sx} ${sy - 1}h1v3h-1z`).join('')}"/>`
  }
  return `<g transform="${at}">${dieGroup(20, face, { t: Math.min(ticks, DIE_REST) })}${twinkle}</g>`
}

/** Gnarl: rises into view at 2.3 s, then waves. The raised arm alternates between two cells. */
function gnarl(x: number, t: number | null, phase: number): string {
  const rise = t === null ? 1 : clamp01((t - 2300) / 500)
  if (rise <= 0) return ''
  const wave = t === null ? phase % 2 : Math.floor(Math.max(0, t - 2800) / 250) % 2
  const g = character({ sprite: 'goblin', dir: 'down', frame: 0, pose: 'stand', blink: t === null && phase % 5 === 4 })
  // the waving arm: the right-hand edge of the body, up beside the head, alternating
  const arm = wave ? [[13, 9], [14, 8], [14, 7]] : [[13, 9], [13, 8], [14, 7]]
  for (const [ax, ay] of arm) (g[ay!] as string[])[ax!] = 'S'
  const y = HEADER_H - GNARL_H - 2 + snap((1 - rise) * (GNARL_H + 8), 4)
  const body = `<g transform="translate(${x} ${y}) scale(${GNARL_SCALE})" shape-rendering="crispEdges">${gridPaths(g, palFor('goblin'))}</g>`
  const said = t === null ? 'Pick a game!' : t >= 2900 ? 'Nat 20!' : ''
  const bubble = said
    ? `<g><rect x="${x + GNARL_W + 6}" y="26" width="${said.length * 11 + 20}" height="30" fill="#f2e8cf" stroke="#0a0910" stroke-width="3"/><text x="${x + GNARL_W + 16}" y="47" font-family="ui-monospace,Menlo,monospace" font-size="17" font-weight="700" fill="#1b1408">${said}</text></g>`
    : ''
  return body + bubble
}

/**
 * The start screen's header as an SVG fragment `width` wide and HEADER_H tall.
 * `t`: ms into the first-run intro, or null once it is over. `phase`: the idle beat (any integer).
 */
export function frontHeader(width: number, t: number | null, phase = 0): { body: string; height: number } {
  const x0 = Math.max(8, Math.round((width - GROUP_W) / 2))
  const dieX = x0 + LOGO_W + SPACE
  const gnarlX = dieX + DIE_PX + SPACE
  const body = `<clipPath id="fh"><rect width="${width}" height="${HEADER_H}"/></clipPath><g clip-path="url(#fh)">${logo(x0, t)}${die(dieX, t, phase)}${gnarl(gnarlX, t, phase)}</g>`
  return { body, height: HEADER_H }
}

/** How visible the text under the header is: it fades in over the last second of the intro. */
export function textOpacity(t: number | null): number {
  if (t === null) return 1
  return Math.round(clamp01((t - 2600) / 900) * 4) / 4
}

/** The text version of the intro for terminals without the pixel pane: three short lines, shown once. */
export function introText(): string[] {
  return [
    '  L O U D R O L L',
    '  A d20 tumbles across the table... and lands on a natural 20!',
    '  Gnarl the goblin pops up and waves hello.',
  ]
}
