// Runs the change of a hosted table's Game Master (#254). ./handover.ts decides; this does it through `io`, which
// register.tsx fills with the engine calls (they need its `$` and its guards around spawning and resuming the agent).

import { summarize } from '../vendor.js'
import type { TabletopWorld } from '../../types'
import type { Host } from './host'
import { adopt, giveUp, handbackFrom, handOf, handoverPrompt, handStep, isHandAgent, noteAnswer, NOTES_OFF, NOTES_REQUEST, notesAsked, noteWoken, oweAgain, startNotes, startWarm, swapDue } from './handover'

/** What this needs to know of the table's Game Master (register.tsx's GmState). */
export type GmView = { mode: 'agent' | 'main'; agentId: string | null; retry?: { prompt: string } | null; stalled?: boolean; lastRound: number }
export type AgentTurn = { agentId?: string; reason?: string; answer?: string }
export type HandIo = {
  host(): Promise<Host | null>
  gm(): Promise<GmView>
  patchGm(p: { agentId?: string; warming?: boolean; stalled?: boolean }): Promise<void>
  world(): Promise<TabletopWorld | null>
  save(): Promise<void>
  /** Messages the agent; false when it could not be delivered. */
  send(agentId: string, text: string): Promise<boolean>
  /** Starts an agent of the table's own type. Only valid inside a hook. */
  spawn(description: string, prompt: string): Promise<{ agentId: string }>
}

/** The move to a new agent, while it is being stored: a wake waits for it, so no round goes to the agent just replaced. */
let adopting: Promise<unknown> = Promise.resolve()

/** Call before a wake reads which agent runs the table: from here on a change under way is off, and one just made is finished. Answers what to put in front of the round. */
export async function handWake(h: Host): Promise<string> {
  const hand = handOf(h.state)
  const front = notesAsked(hand) ? `${NOTES_OFF}\n\n` : ''
  noteWoken(hand) // before any await, so handTurn cannot adopt in between
  await adopting
  return front
}

/** The table's Game Master answered and the players have it. When it is time for a change, the next host tick asks for its notes. */
export async function handAnswered(io: HandIo, h: Host, a: { round: number; prompt: string | null; told: string }): Promise<void> {
  const hand = handOf(h.state)
  noteAnswer(hand, a)
  if (hand.phase) giveUp(hand) // a round came first: this answer was the old agent's, and it keeps the table
  const gm = await io.gm()
  if (swapDue(hand, gm.mode === 'agent' && !!gm.agentId && !gm.retry && !gm.stalled && !h.state.paused && !h.state.ended)) {
    startNotes(hand)
  }
  await io.save()
}

/**
 * The end of a host tick: ask the running agent for its notes if a change is due and no round went out meanwhile. From the
 * tick, like every round, and not from the turn.complete hook or a timer it starts: a message sent while one of this
 * plugin's hooks runs meets the tool lockdown and is refused (live run, 2026-12-23).
 */
export async function handTick(io: HandIo, h: Host, now: number): Promise<void> {
  const redo = h.state.hand?.redo
  if (redo && !redo.done && !h.state.ended && !h.state.paused && now >= (redo.at ??= now + redo.wait)) {
    redo.done = true
    const gm = await io.gm()
    if (!gm.retry) return
    if (!gm.agentId || !(await io.send(gm.agentId, `${NOTES_OFF}\n\n${gm.retry.prompt}`).catch(() => false))) await io.patchGm({ stalled: true })
    return
  }
  const p = h.state.hand?.phase
  if (p?.kind !== 'notes' || p.asked || p.woken || h.state.ended || h.state.paused) return
  p.asked = true
  const { agentId } = await io.gm()
  if (!agentId || !(await io.send(agentId, NOTES_REQUEST).catch(() => false))) giveUp(handOf(h.state))
}

/** A finished agent turn that is about the change, not the story. True when it was: nothing of it is narrated. (The new agent itself is started by startNextGm.) */
export async function handTurn(io: HandIo, h: Host | null, gm: GmView | null, e: AgentTurn): Promise<boolean> {
  if (!h || h.state.ended || gm?.mode !== 'agent' || !e.agentId) return false
  const hand = handOf(h.state)
  const step = handStep(hand, { agentId: e.agentId, gmId: gm.agentId, answered: e.reason === 'answer', answer: String(e.answer ?? '') })
  if (step.do === 'none') return false
  if (step.do === 'adopt') {
    adopt(hand, gm.agentId)
    adopting = io.patchGm({ agentId: step.to, warming: false }).catch(() => undefined)
    await adopting
  } else if (step.do === 'private') {
    // Notes while a round is owed: that round has no answer yet. It is sent again by itself once, then the host is offered the retry.
    if (e.agentId === gm.agentId && gm.retry && !oweAgain(hand, !hand.phase)) await io.patchGm({ stalled: true })
    if (e.agentId === gm.agentId || hand.phase?.to === e.agentId) giveUp(hand)
  }
  await io.save()
  return true
}

/** The notes are in: start the agent that takes over. `turn` is which of the two hooks is asking. A failure leaves the table with the old agent. */
export async function startNextGm(io: HandIo, turn: 0 | 1, e: AgentTurn): Promise<void> {
  if (!e.agentId) return
  const h = await io.host()
  if (!h || h.state.ended) return
  const hand = handOf(h.state)
  const gm = await io.gm()
  if (gm.mode !== 'agent' || hand.swaps % 2 !== turn) return
  const step = handStep(hand, { agentId: e.agentId, gmId: gm.agentId, answered: e.reason === 'answer', answer: String(e.answer ?? '') })
  if (step.do !== 'spawn') return
  try {
    const w = await io.world()
    if (!w) throw new Error('no world')
    startWarm(hand, (await io.spawn(`Loudroll table, part ${hand.swaps + 2}`, handoverPrompt({ world: summarize(w), brief: w.brief, notes: step.notes, hand }))).agentId)
  } catch { giveUp(hand) }
  await io.save()
}

/** The line the host's chat shows for an agent's hand-back that is part of a change; null for any other message. */
export function handNotice(h: Host | null, gmId: string | null, text: string): string | null {
  const from = h && handbackFrom(text)
  if (!from) return null
  const hand = handOf(h.state)
  return isHandAgent(hand, from) || (from === gmId && hand.phase) ? 'Loudroll: the Game Master is putting its notes in order; the table plays on.' : null
}
