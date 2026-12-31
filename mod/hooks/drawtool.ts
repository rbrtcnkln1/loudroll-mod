// The plugin's `loudroll_draw` (#688): the connector's `draw` tool for a game played in this session, alone or hosted. One
// implementation says what is drawn (packages/render drawcall); here it goes on the session's board and on to the friends.
// No picture comes back: a plugin tool answers in text.

import { CREATURES_ONLY, SET_PIECE, isSetPiece, DRAW_DESCRIPTION, DRAW_MAX, DRAW_THINGS, DRAW_TRIES, aimDrawings, applyPatch, bagName, carried, countRefused, drawLimitSay, drawPatch, keepsCards, namedProps, parsePatch, propDrawing, propMeant, readDrawCall, stillCards, thingList, thingsAmong, undraw } from './vendor.js'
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
  /** Items and props are drawn too, not creatures alone (#688). */
  things: () => Promise<boolean>
  /** Runs this with no other change to the board in between: the world is read, changed and saved in it. */
  alone: <T>(fn: () => Promise<T>) => Promise<T>
  world: () => Promise<TabletopWorld | null>
  /** Which ids are a player's own character on this board: those are not drawn. */
  own: (world: TabletopWorld) => Promise<(id: string) => boolean>
  /** Keeps the world, and sends the patch to whoever else is watching it. */
  keep: (next: TabletopWorld, patch: ReturnType<typeof drawPatch>, before: TabletopWorld) => Promise<void>
}

/** Everything drawn that a screen shows: who and what is on the board, its props, and what is in the bag (#688). */
function drawnHere(world: TabletopWorld): { id: string; name: string }[] {
  const bag = carried(world), here = new Set(world.entities.map(e => e.id))
  return [
    ...world.entities.filter(e => e.drawing && !e.dead).map(e => ({ id: e.id, name: e.name })),
    ...namedProps(world).filter(p => propDrawing(world, { as: p.name })),
    ...Object.entries(world.drawnFor ?? {}).filter(([id, name]) => !here.has(id) && world.drawnAhead?.[id] && bag.has(bagName(name))).map(([id, name]) => ({ id, name })),
  ]
}

/**
 * The host wants a drawing gone (#750): who it is, by id or name, and the world without it. It is not drawn again under that
 * name. With no name (or one that fits nobody drawn) the answer says who is drawn.
 */
export function takeOff(world: TabletopWorld | null, who: string): { text: string } | { id: string; name: string; /** It is a piece of a dressed place: with its drawing it is gone, there is no name card. */ piece?: true; world: TabletopWorld; /** Null: only this screen shows it (the bag). */ patch: ReturnType<typeof undraw>['patch'] } {
  const drawn: { id: string; name: string }[] = world ? drawnHere(world) : []
  if (!world || !drawn.length) return { text: 'Nothing on the board is drawn by Claude right now.' }
  const q = who.trim().toLowerCase()
  const name = (e: { name: string }) => e.name.toLowerCase()
  // A piece of a dressed place goes by what it is: the words that make its size right and mark it as scenery are ours.
  const shown = (e: { name: string }) => (isSetPiece(e.name) ? e.name.slice(0, -SET_PIECE.length) : e.name)
  const plain = (e: { name: string }) => (isSetPiece(e.name) ? shown(e).replace(/^(huge|small) /, '') : e.name).toLowerCase()
  const fits = q ? [drawn.filter(e => e.id === q || name(e) === q || plain(e) === q || shown(e).toLowerCase() === q), drawn.filter(e => name(e).includes(q))].find(l => l.length) ?? [] : []
  if (fits.length !== 1) return { text: `Whose drawing? /loudroll-table-undraw <name>. Drawn now: ${drawn.map(shown).join(', ')}.` }
  const e = fits[0]!
  const off = undraw(world, e.id)
  const kept = { ...off.world, drawRefused: { ...off.world.drawRefused, [e.id]: DRAW_TRIES }, drawRefusedFor: { ...off.world.drawRefusedFor, [e.id]: name(e).trim() } }
  return { id: e.id, name: shown(e), ...(isSetPiece(e.name) ? { piece: true as const } : {}), world: kept, patch: off.patch }
}

const CARD = 'The name card stays: this model does not draw. Carry on, and do not call loudroll_draw again.'

export async function serveDraw(io: DrawIO, input: Record<string, unknown>): Promise<{ deny: string } | { result: string }> {
  if (!(await io.on())) return { deny: 'Drawing is not switched on. Carry on without it.' }
  if (keepsCards(await io.model())) return { result: CARD }
  const things = thingList(input.things)
  if (!things.length || things.length > DRAW_MAX) return { deny: `things must be a list of 1 to ${DRAW_MAX}. Nothing was drawn.` }
  return io.alone(() => drawOn(io, things))
}

async function drawOn(io: DrawIO, sent: unknown[]): Promise<{ deny: string } | { result: string }> {
  const world = await io.world()
  if (!world?.active || !drawsIn(world)) return { deny: 'There is no game to draw in.' }
  // By the thing's own id from here on, so one that was taken off is not drawn again under another word for it (#688).
  const things = sent.map((t: unknown) => {
    const id = t && typeof t === 'object' && 'id' in t && typeof t.id === 'string' ? world.aka?.[t.id] ?? propMeant(world, t.id) : undefined
    return id ? { ...(t as object), id } : t
  })
  const over = await io.take()
  if (over) return { deny: drawLimitSay(over) }
  const call = readDrawCall(things, world.drawRefused, await io.own(world))
  if (!(await io.things())) {
    const off = thingsAmong(world, call.good.map(g => g.id))
    call.good = call.good.filter(g => !off.includes(g.id))
    call.refused.push(...off.map(id => `${id}: ${CREATURES_ONLY}`))
    if (!call.good.length && !call.failed.length) return { result: `The name cards stay: only creatures are drawn here. Carry on with the story.` }
  }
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
  const aimed = aimDrawings(world, drawPatch(call.good))
  const parsed = parsePatch(aimed.patch)
  const applied = parsed.ok ? applyPatch(counted, parsed.patch) : parsed
  if (!parsed.ok || !applied.ok) return { deny: `Nothing was drawn: ${applied.ok ? '' : applied.errors[0]}. Carry on without it.` }
  await io.keep(applied.world, aimed.patch, world)
  const here = new Set([...applied.world.entities, ...namedProps(applied.world)].map(e => e.id))
  const ids = call.good.map(g => aimed.ids[g.id] ?? g.id)
  const on = ids.filter(id => here.has(id)), ahead = ids.filter(id => !here.has(id))
  const still = stillCards(applied.world, { things: await io.things() })
  return { result: [
    [on.length ? `Drawn: ${on.join(', ')}.` : '', ahead.length ? `Drawn ahead: ${ahead.join(', ')} (worn when placed).` : ''].filter(Boolean).join(' '),
    ...call.refused,
    ...call.warnings,
    ...(still.length ? [`Still name cards, draw them too in one call: ${still.map(c => `${c.id} “${c.name.replace(/\s+/g, ' ').slice(0, 40)}”`).join(', ')}.`] : []),
  ].join('\n') }
}
