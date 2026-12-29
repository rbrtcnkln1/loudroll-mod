// #510: the Loudroll start screen. /loudroll opens it and /loudroll-end lands on it, so both share one screen: what you
// played last (a short recap from the saved world), the saved game to resume, the games to start (and build your own),
// playing with friends, and the few commands worth knowing. The first /loudroll ever adds the intro animation
// (./front.ts). Pure: register.tsx hands in the saved world and draws the model as pixel-style SVG (graphical panes) or
// plain lines (terminal). World text is the Game Master's, so it is escaped and clipped, never trusted.

import { BUILD_COMMAND } from './build'
import { GAMES, START_COMMAND } from './commands'
import { type SaveEntry, agoText, entryOf, idFor, kindOf } from './saves'
import { CLAUDE_CODE_TODAY, type TabletopWorld } from './vendor.js'

export type HomeSave = { id: string; title: string; kind: string; scene: string; ago: string; cmd: string }

export type HomeModel = {
  /** The game just played (or last saved): title, what kind of game, a few lines of what happened. Null on a fresh install. */
  last: { title: string; kind: string; recap: string[] } | null
  /** One line per saved game (newest first): title, kind, last scene, when played, and the command that resumes it. */
  saved: string[]
  /** The same saved games, structured, for the browser page's Home view (#531). `cmd` resumes that game. */
  saves: HomeSave[]
  starts: { cmd: string; what: string }[]
  /** The same games as `starts`, by id: what the browser's library draws (a click on one starts it). */
  games: { id: string; label: string; what: string }[]
  /** Playing with friends. */
  friends: { cmd: string; what: string }[]
  keys: { cmd: string; what: string }[]
}

export const HOME_STARTS: readonly { cmd: string; what: string }[] = [
  ...GAMES.map(g => ({ cmd: `/${START_COMMAND} ${g.id}`, what: `${g.label}: ${g.what}` })),
  { cmd: `/${BUILD_COMMAND}`, what: 'Build your own game with Claude' },
]

export const HOME_FRIENDS: readonly { cmd: string; what: string }[] = [
  { cmd: '/loudroll-table-host', what: 'open your table, get an invite link' },
  { cmd: '/loudroll-build', what: 'run it yourself, with Claude helping' },
]

export const HOME_KEYS: readonly { cmd: string; what: string }[] = [
  { cmd: '/loudroll-resume', what: 'pick a saved game back up (add its name for a specific one)' },
  { cmd: '/loudroll-end', what: 'leave to this screen; the game stays saved' },
  { cmd: '/loudroll-x', what: 'pause the scene right now' },
  { cmd: '/loudroll-music on|off', what: 'the tune' },
  { cmd: '/loudroll-pane show|hide', what: 'the pixel world' },
  { cmd: '/loudroll-help', what: 'every command' },
]

const clip = (s: string, n: number): string => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t }

/** The last few things that happened, newest last: the Game Master's own log lines from the saved world. */
export function recapOf(w: TabletopWorld, n = 3): string[] {
  const out = (w.log ?? []).filter(l => typeof l === 'string' && l.trim()).slice(-n).map(l => clip(l, 70))
  return out.length ? out : ['No story beats were logged yet.']
}

/**
 * The start screen's model (pure; the browser page's Home view reuses it). `saves` is the save index, newest played first;
 * `now` is the clock for "played 5 min ago". Without an index, a paused world still shows as one saved game.
 */
export function homeModel(world: TabletopWorld | null, saves: readonly SaveEntry[] = [], now = 0): HomeModel {
  const last = world ? { title: clip(world.title, 40), kind: kindOf(world), recap: recapOf(world) } : null
  const list = saves.length || !world || world.active ? saves : [entryOf(idFor([], world), world, 0)]
  const rows: HomeSave[] = list.map(e => ({ id: e.id, title: clip(e.title, 40), kind: e.kind, scene: clip(e.scene, 40), ago: agoText(e.at, now), cmd: `/loudroll-resume ${e.id}` }))
  const saved = rows.map(r => `${r.title} (${r.kind})${r.scene ? `, ${r.scene}` : ''}, played ${r.ago}: ${r.cmd}`)
  return { last, saved, saves: rows, starts: [...HOME_STARTS], games: GAMES.map(g => ({ id: g.id, label: g.label, what: g.what })), friends: [...HOME_FRIENDS], keys: [...HOME_KEYS] }
}

/** Plain lines for the terminal pane and the image's alt text. */
export function homeLines(m: HomeModel): string[] {
  return [
    'LOUDROLL: start screen',
    ...(m.last ? [`Last played: ${m.last.title} (${m.last.kind})`, ...m.last.recap.map(l => `  ${l}`)] : ['Nothing played yet. Pick a game below.']),
    'Saved games:', ...(m.saved.length ? m.saved.map(s => `  ${s}`) : ['  none yet']),
    'Start a game:', ...m.starts.map(s => `  ${s.cmd}  ${s.what}`),
    'With friends:', ...m.friends.map(s => `  ${s.cmd}  ${s.what}`),
    'Handy:', ...m.keys.map(k => `  ${k.cmd}  ${k.what}`),
  ]
}

const esc = (s: string): string => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string)
const FONT = 'font-family="ui-monospace,Menlo,monospace"'

/** What sits above the text rows: the animated logo header (./front.ts), and how visible the text is while the intro plays. */
export type HomeHeader = { body: string; height: number; textOpacity?: number }

/** The pane's start screen as SVG, in the pane's own palette: dark lamplit background, gold headings, crisp edges. */
export function homeSvg(m: HomeModel, width: number, bg = '#14121c', header?: HomeHeader): { svg: string; height: number } {
  const fs = 13, lh = 18, pad = 14
  const top = header ? header.height : 0
  const rows: { t: string; c: string; b?: boolean }[] = []
  const head = (t: string) => rows.push({ t, c: '#f4c542', b: true })
  if (!header) rows.push({ t: 'LOUDROLL', c: '#e8e4f4', b: true })
  rows.push({ t: m.last ? `Last played: ${m.last.title} (${m.last.kind})` : 'Nothing played yet. Pick a game below.', c: '#4fbf6a' })
  if (m.last) for (const l of m.last.recap) rows.push({ t: `  ${l}`, c: '#b9b4cc' })
  head('Saved games')
  for (const s of m.saved.length ? m.saved : ['none yet']) rows.push({ t: `  ${s}`, c: '#e8e4f4' })
  head('Start a game')
  for (const s of m.starts) rows.push({ t: `  ${s.cmd}  ${s.what}`, c: '#e8e4f4' })
  head('With friends')
  for (const s of m.friends) rows.push({ t: `  ${s.cmd}  ${s.what}`, c: '#e8e4f4' })
  head('Handy')
  for (const k of m.keys) rows.push({ t: `  ${k.cmd}  ${k.what}`, c: '#b9b4cc' })
  const height = top + pad * 2 + rows.length * lh
  const text = rows.map((r, i) => `<text x="${pad}" y="${top + pad + (i + 1) * lh - 5}" ${FONT} font-size="${fs}"${r.b ? ' font-weight="700"' : ''} fill="${r.c}" xml:space="preserve">${esc(r.t)}</text>`).join('')
  const opacity = header?.textOpacity ?? 1
  const textGroup = opacity >= 1 ? text : opacity <= 0 ? '' : `<g opacity="${opacity}">${text}</g>`
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" shape-rendering="crispEdges"><rect width="${width}" height="${height}" fill="${bg}"/><rect x="2" y="2" width="${width - 4}" height="${height - 4}" fill="none" stroke="#f4c542" stroke-width="2"/>${header?.body ?? ''}${textGroup}</svg>`, height }
}

/**
 * What /loudroll prints in the chat: a short friendly welcome with the same next steps as the start screen. No model round
 * trip. `intro` adds the three-line text version of the first-run animation; `running` says a game is already on.
 */
export function frontWelcome(m: HomeModel, opts: { intro?: string[]; running?: boolean } = {}): string {
  const games = GAMES.map(g => g.id).join(' | ')
  return [
    ...(opts.intro ?? []),
    `Welcome to Loudroll: game night. ${CLAUDE_CODE_TODAY} Next:`,
    ...(opts.running ? ['  A game is running now. /loudroll-end leaves it saved and brings you back to the start screen; every game keeps its own save.'] : []),
    ...(m.saves.length ? [`  Pick up where you left off: ${m.saves[0]!.cmd}   (${m.saves[0]!.title}${m.saves.length > 1 ? `; ${m.saves.length - 1} more saved game${m.saves.length > 2 ? 's' : ''} are on the start screen` : ''})`] : []),
    `  Start a game:       /${START_COMMAND} <game>      games: ${games}`,
    `  Build your own:     /${BUILD_COMMAND}   (and run it yourself: pick "I run it, Claude helps")`,
    '  Play with friends:  /loudroll-table-host   (opens your table and copies an invite link)',
    '  Handy:              /loudroll-x pauses the scene   /loudroll-music on|off   /loudroll-pane show|hide   /loudroll-help lists everything',
  ].join('\n')
}

/** The game being built, as the browser shows it while Claude writes it (a clipped copy of the build preview). */
export type FrontBuild = { title: string; pitch: string; opening: string; others: string[]; cast: { name: string; kind: string; look: string }[]; saved: boolean }

/**
 * What the browser's library page draws: the same home model the pane draws (so page and pane agree), cut down to fit one
 * `game` event (4000 characters). `running` is the title of the game on screen (the page then shows the world, not the library).
 * Everything a player or the Game Master wrote is already clipped by `homeModel`; the page renders it as text, never markup.
 */
export type FrontModel = {
  v: 1
  running: string | null
  last: HomeModel['last']
  saved: string[]
  games: HomeModel['games']
  build: FrontBuild | null
  /** The build strip (Kind, Table, Story, Cast, Places, Review, Save) with each step's state; null when no build is under way (#523). */
  steps: { label: string; state: 'done' | 'now' | 'todo' }[] | null
  /** The characters the player built (#545), by hero id: what the pane dresses its heroes in. Only while a game runs. The page clamps them again. */
  looks?: Record<string, unknown>
  /** The art style the running game asks for (its pack's preset, #609), so the browser view draws the board as the pane does. Absent: the default. */
  style?: string
}
export function frontOf(m: HomeModel, o: { running: string | null; build?: FrontBuild | null; steps?: FrontModel['steps']; looks?: Record<string, unknown>; style?: string }): FrontModel {
  const build = o.build ? { ...o.build, others: o.build.others.slice(0, 6), cast: o.build.cast.slice(0, 8) } : null
  // A running game shows the world, not the library: the library is left out so the looks fit in one `game` event.
  const running = !!o.running
  return { v: 1, running: o.running ? clip(o.running, 60) : null, last: running ? null : m.last, saved: running ? [] : m.saved.slice(0, 5), games: running ? [] : m.games, build, steps: o.steps ?? null, ...(o.running && o.looks && Object.keys(o.looks).length ? { looks: o.looks } : {}), ...(o.running && o.style ? { style: o.style } : {}) }
}
