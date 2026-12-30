// The plugin's `loudroll_draw` (#688): the connector's `draw` tool for a game played in this session, alone or hosted. One
// implementation says what is drawn (packages/render drawcall); here it goes on the session's board and on to the friends.
// No picture comes back: a plugin tool answers in text.

import { DRAW_DESCRIPTION, DRAW_MAX, DRAW_THINGS, DRAW_TRIES, applyPatch, countRefused, drawLimitSay, drawPatch, keepsCards, parsePatch, readDrawCall, undraw } from './vendor.js'
import type { DrawLimit, TabletopWorld } from './vendor.js'

export const DRAW_TOOL = 'mcp__loudroll__loudroll_draw'

/** The shared words on when to tell the story. Here the final answer is the story, so it comes last. A game played alone only: at a hosted table the plugin asks for the pictures (./drawask). */
const ORDER = 'Patch and narrate it first (as a name card), then draw;'

export const DRAW_TOOL_SPEC = {
  name: 'loudroll_draw',
  description: `Game Master tool. ${DRAW_DESCRIPTION.replace(ORDER, 'Patch it first (as a name card), draw, then tell the story;')}`,
  inputSchema: {
    type: 'object' as const,
    properties: { things: { type: 'array', maxItems: DRAW_MAX, description: DRAW_THINGS, items: { type: 'object' } } },
    required: ['things'],
  },
}

/** Whether a world's kind of game has creatures to draw: a mystery and Tuckaway keep their own people. */
export const drawsIn = (w: Pick<TabletopWorld, 'mode'> | null | undefined): boolean => w?.mode !== 'mystery' && w?.mode !== 'tuckaway'

export type DrawIO = {
  /** Drawing is switched on for this table. */
  on: () => Promise<boolean>
  /** The model that made the call. */
  model: () => Promise<string>
  /** Counts this call; says which limit it is over, or null (#750). */
  take: () => Promise<DrawLimit | null>
  /** Runs this with no other change to the board in between: the world is read, changed and saved in it. */
  alone: <T>(fn: () => Promise<T>) => Promise<T>
  world: () => Promise<TabletopWorld | null>
  /** Which ids are a player's own character on this board: those are not drawn. */
  own: (world: TabletopWorld) => Promise<(id: string) => boolean>
  /** Keeps the world, and sends the patch to whoever else is watching it. */
  keep: (next: TabletopWorld, patch: ReturnType<typeof drawPatch>, before: TabletopWorld) => Promise<void>
}

/**
 * The host wants a drawing gone (#750): who it is, by id or name, and the world without it. It is not drawn again under that
 * name. With no name (or one that fits nobody drawn) the answer says who is drawn.
 */
export function takeOff(world: TabletopWorld | null, who: string): { text: string } | { id: string; name: string; world: TabletopWorld; patch: NonNullable<ReturnType<typeof undraw>['patch']> } {
  const drawn = (world?.entities ?? []).filter(e => e.drawing && !e.dead)
  if (!world || !drawn.length) return { text: 'Nothing on the board is drawn by Claude right now.' }
  const q = who.trim().toLowerCase()
  const name = (e: { name: string }) => e.name.toLowerCase()
  const fits = q ? [drawn.filter(e => e.id === q || name(e) === q), drawn.filter(e => name(e).includes(q))].find(l => l.length) ?? [] : []
  if (fits.length !== 1) return { text: `Whose drawing? /loudroll-table-undraw <name>. Drawn now: ${drawn.map(e => e.name).join(', ')}.` }
  const e = fits[0]!
  const off = undraw(world, e.id)
  if (!off.patch) return { text: 'That did not work. Try again in a moment.' }
  const kept = { ...off.world, drawRefused: { ...off.world.drawRefused, [e.id]: DRAW_TRIES }, drawRefusedFor: { ...off.world.drawRefusedFor, [e.id]: name(e).trim() } }
  return { id: e.id, name: e.name, world: kept, patch: off.patch }
}

const CARD = 'The name card stays: this model does not draw. Carry on, and do not call loudroll_draw again.'

export async function serveDraw(io: DrawIO, input: Record<string, unknown>): Promise<{ deny: string } | { result: string }> {
  if (!(await io.on())) return { deny: 'Drawing is not switched on. Carry on without it.' }
  if (keepsCards(await io.model())) return { result: CARD }
  const things = Array.isArray(input.things) ? input.things : []
  if (!things.length || things.length > DRAW_MAX) return { deny: `things must be a list of 1 to ${DRAW_MAX}. Nothing was drawn.` }
  return io.alone(() => drawOn(io, things))
}

async function drawOn(io: DrawIO, things: unknown[]): Promise<{ deny: string } | { result: string }> {
  const world = await io.world()
  if (!world?.active || !drawsIn(world)) return { deny: 'There is no game to draw in.' }
  const over = await io.take()
  if (over) return { deny: drawLimitSay(over) }
  const call = readDrawCall(things, world.drawRefused, await io.own(world))
  const tried = countRefused(world.drawRefused ?? {}, call.failed, call.good.map(g => g.id))
  // What a refused thing is called now, where it is on the board: a new creature under its id is another try.
  const names = Object.fromEntries(Object.entries(world.drawRefusedFor ?? {}).filter(([id]) => Object.hasOwn(tried, id)))
  for (const e of world.entities) if (call.failed.includes(e.id)) names[e.id] = e.name.trim().toLowerCase()
  const changed = JSON.stringify(tried) !== JSON.stringify(world.drawRefused ?? {})
  const counted: TabletopWorld = changed ? { ...world, drawRefused: tried, drawRefusedFor: names } : world
  if (!call.good.length) {
    if (counted !== world) await io.keep(counted, drawPatch([]), world)
    const again = call.failed.some(id => (tried[id] ?? 0) < DRAW_TRIES)
    return { deny: `Nothing was drawn:\n- ${call.refused.join('\n- ')}\n${again ? 'Fix that and call loudroll_draw once more.' : 'Carry on with the story: the name cards stay.'}` }
  }
  const parsed = parsePatch(drawPatch(call.good))
  const applied = parsed.ok ? applyPatch(counted, parsed.patch) : parsed
  if (!parsed.ok || !applied.ok) return { deny: `Nothing was drawn: ${applied.ok ? '' : applied.errors[0]}. Carry on without it.` }
  await io.keep(applied.world, drawPatch(call.good), world)
  const here = new Set(applied.world.entities.map(e => e.id))
  const on = call.good.filter(g => here.has(g.id)).map(g => g.id)
  const ahead = call.good.filter(g => !here.has(g.id)).map(g => g.id)
  return { result: [
    [on.length ? `Drawn: ${on.join(', ')}.` : '', ahead.length ? `Drawn ahead: ${ahead.join(', ')} (worn when placed).` : ''].filter(Boolean).join(' '),
    ...call.refused,
    ...call.warnings,
  ].join('\n') }
}
