// The plugin's `loudroll_draw` (#688): the connector's `draw` tool for a game played in this session, alone or hosted. One
// implementation says what is drawn (packages/render drawcall); here it goes on the session's board and on to the friends.
// No picture comes back: a plugin tool answers in text.

import { DRAW_DESCRIPTION, DRAW_MAX, DRAW_THINGS, DRAW_TRIES, applyPatch, countRefused, drawPatch, keepsCards, parsePatch, readDrawCall } from './vendor.js'
import type { TabletopWorld } from './vendor.js'

export const DRAW_TOOL = 'mcp__loudroll__loudroll_draw'

export const DRAW_TOOL_SPEC = {
  name: 'loudroll_draw',
  description: `Game Master tool. ${DRAW_DESCRIPTION}`,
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
  world: () => Promise<TabletopWorld | null>
  /** Keeps the world, and sends the patch to whoever else is watching it. */
  keep: (next: TabletopWorld, patch: ReturnType<typeof drawPatch>, before: TabletopWorld) => Promise<void>
}

const CARD = 'The name card stays: this model does not draw. Carry on, and do not call loudroll_draw again.'

export async function serveDraw(io: DrawIO, input: Record<string, unknown>): Promise<{ deny: string } | { result: string }> {
  if (!(await io.on())) return { deny: 'Drawing is not switched on. Carry on without it.' }
  if (keepsCards(await io.model())) return { result: CARD }
  const world = await io.world()
  if (!world?.active || !drawsIn(world)) return { deny: 'There is no game to draw in.' }
  const things = Array.isArray(input.things) ? input.things : []
  if (!things.length || things.length > DRAW_MAX) return { deny: `things must be a list of 1 to ${DRAW_MAX}. Nothing was drawn.` }
  const call = readDrawCall(things, world.drawRefused)
  const tried = countRefused(world.drawRefused ?? {}, call.failed)
  const counted: TabletopWorld = call.failed.length ? { ...world, drawRefused: tried } : world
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
