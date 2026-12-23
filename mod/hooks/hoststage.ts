// Board motion for a hosted mystery (#571), free of model calls: the host turns what it already knows (an interview
// started, a clue shared, an accusation, the reveal) into world patches applied with the same applyPatch the Game
// Master's tool uses.
//
// Secrecy: a patch is built from the PUBLIC outputs only (the ones with no `to`) plus the command that caused them.
// An ask looks the same whether or not it yielded a private clue, so the board never tells the table who learned what.

import type { TabletopEntityPatch, TabletopFacing, TabletopPatch, TabletopWorld } from '../types'
import { displayName } from './host/escape'
import { isMystery } from './mystery'
import { tableId } from './vendor.js'
import type { MysteryOut } from './vendor.js'

/** Board entity id of a seated detective. */
export const detectiveId = (seat: number) => `det${seat}`
/** Board entity id of a clue shared on the board (ids are capped at 24 characters). */
export const clueItemId = (clue: string) => `c-${clue}`.slice(0, 24)

/** The detectives stand along the bottom row, two tiles apart, so a walk to a suspect always has somewhere to start. */
const ROW_Y = 9
/** Shared clues pop up along the top row. */
const CLUE_Y = 1

/** The patch that puts each detective on the board at the start of a case. */
export function detectivesPatch(detectives: readonly { seat: number; name: string }[]): TabletopPatch {
  return {
    entities: detectives.slice(0, 8).map((d, i): TabletopEntityPatch => ({ id: detectiveId(d.seat), name: displayName(d.name).slice(0, 20), kind: 'npc', sprite: 'detective', x: 1 + 2 * i, y: ROW_Y, facing: 'up' })),
  }
}

/** The board id of the suspect the table calls `id`, when the board has them. */
function suspectEntity(w: TabletopWorld, id: string): string | undefined {
  const s = isMystery(w) ? w.mystery.case?.suspects.find(x => tableId(x.id) === id) : undefined
  return s && w.entities.some(e => e.id === s.id && !e.dead) ? s.id : undefined
}

/** Which way to face to look at a tile. */
function toward(from: { x: number; y: number }, to: { x: number; y: number }): TabletopFacing {
  const dx = to.x - from.x, dy = to.y - from.y
  return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up')
}

/**
 * The patch for one handled command, or null when nothing should move. `outs` is everything the engine answered; only
 * the public part is read. `world` is the board as it stands now (positions, who is there).
 */
export function stageCommand(world: TabletopWorld, seat: number, cmd: { cmd: string; suspect?: string } | null, outs: readonly MysteryOut[]): TabletopPatch | null {
  const pub = outs.filter(o => !o.to).map(o => o.msg)
  const has = (id: string) => world.entities.some(e => e.id === id && !e.dead)
  const at = (id: string) => world.entities.find(e => e.id === id)

  const reveal = pub.find(m => m.t === 'reveal')
  if (reveal?.t === 'reveal') {
    const culprit = suspectEntity(world, tableId(reveal.solution.culprit))
    const dets = world.entities.filter(e => /^det\d+$/.test(e.id) && !e.dead).map(e => e.id)
    const actions: NonNullable<TabletopPatch['actions']> = [
      ...(culprit ? [{ id: culprit, action: reveal.solved ? 'cower' as const : 'celebrate' as const }] : []),
      ...dets.map(id => ({ id, action: reveal.solved ? 'celebrate' as const : 'cower' as const })),
    ]
    return actions.length ? { actions } : null
  }

  const proposal = pub.find(m => m.t === 'proposal')
  if (proposal?.t === 'proposal') {
    const accused = suspectEntity(world, proposal.accusation.suspect)
    const spot = accused ? at(accused) : undefined
    if (!accused || !spot) return null
    // Everyone else turns to look at the accused, who cowers.
    const turns: TabletopEntityPatch[] = world.entities.filter(e => e.id !== accused && !e.dead && e.kind !== 'item').map(e => ({ id: e.id, facing: toward(e, spot) }))
    return { entities: turns, actions: [{ id: accused, action: 'cower' }] }
  }

  const shared = pub.find(m => m.t === 'clue' && m.board)
  if (shared?.t === 'clue') {
    const item = clueItemId(shared.clue.id)
    if (has(item)) return null
    const pop = world.entities.filter(e => e.id.startsWith('c-')).length
    const patch: TabletopPatch = { entities: [{ id: item, name: shared.clue.title.slice(0, 24), kind: 'item', sprite: 'scroll', x: 1 + 2 * (pop % 8), y: CLUE_Y }] }
    // A clue pointing at a suspect makes them uneasy; that is already public on the board.
    const uneasy = shared.clue.suspect ? suspectEntity(world, shared.clue.suspect) : undefined
    if (uneasy) patch.actions = [{ id: uneasy, action: 'sweat' }]
    return patch
  }

  if (cmd?.cmd === 'ask' && cmd.suspect && pub.some(m => m.t === 'log')) {
    const suspect = suspectEntity(world, cmd.suspect)
    const asker = detectiveId(seat)
    if (!suspect) return null
    // The detective walks over (the engine stops beside the suspect) and the suspect talks, whatever the answer was.
    return { actions: [...(has(asker) ? [{ id: asker, action: 'walk' as const, target: suspect }] : []), { id: suspect, action: 'talk', ...(has(asker) ? { then: true } : {}) }] }
  }
  return null
}
