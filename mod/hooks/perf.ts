// The per-turn timeline (#560): /loudroll-perf shows where the last few turns spent their time, so a slow turn explains
// itself (#508 and #521 took a playtest and a probe to find a 60 s hold behind 15 ms of hooks).
//
// What the mod can see without any network call and without a model turn: when the player's message was submitted
// (the prompt.submit chain), when the turn started and ended, how long each of the mod's own hooks and each Loudroll tool
// call took, and which tool calls were refused (and whether the same tool was tried again). The model's own thinking is not
// visible to a mod, so it is the time left over: "model + waiting".
//
// Cost: a recorder call is a few property writes and one array push; no I/O, no timers, nothing per frame. Memory holds the
// last PERF_KEEP turns (a ring), at most PERF_EVENTS_MAX events each. register.tsx persists the ring once per turn end (a
// single state write, not awaited) so a reload keeps it. The player's words are never stored: only times and tool names.
// Pure: every time is passed in, so tests drive it with a fake clock.

export const PERF_KEEP = 20
export const PERF_SHOW_DEFAULT = 5
export const PERF_EVENTS_MAX = 60
/** A hook or tool call at least this long gets a flagged row. */
export const SLOW_MS = 2000
/** Quiet time between two rows is shown from here on... */
export const GAP_ROW_MS = 5000
/** ...and flagged from here on. */
export const LONG_WAIT_MS = 30_000
/** A submit older than this before its turn started is not that turn's (a turn the mod did not see begin). */
const SUBMIT_FRESH_MS = 120_000

export type PerfEvent = {
  /** 'hook' is one of the mod's own hook chains; 'tool' is a Loudroll tool call. */
  kind: 'hook' | 'tool'
  name: string
  /** Absolute start time (ms, Date.now()). */
  at: number
  ms: number
  /** A tool call the mod refused (a rejected patch, a locked tool). */
  rejected?: boolean
  /** The same tool called again right after it was refused. */
  retry?: boolean
}

export type PerfTurn = {
  n: number
  id: string
  submittedAt: number
  startedAt: number
  endedAt: number | null
  reason: string
  events: PerfEvent[]
  /** Events past PERF_EVENTS_MAX that were counted but not kept. */
  dropped: number
}

export class PerfRecorder {
  private turns: PerfTurn[] = []
  private open: PerfTurn | null = null
  private pending: { at: number; ms: number } | null = null
  private count = 0

  /** The prompt.submit chain ran from `at` for `ms`: the player's message was submitted at `at`. */
  submit(at: number, ms: number): void { this.pending = { at, ms } }

  /** The main session's turn began at `now`. Any turn still open (never completed) is closed as interrupted. */
  turnStart(now: number, id: string): void {
    if (this.open) this.close(this.open, now, 'interrupted')
    const p = this.pending && now - this.pending.at >= 0 && now - this.pending.at <= SUBMIT_FRESH_MS ? this.pending : null
    this.pending = null
    const t: PerfTurn = { n: ++this.count, id, submittedAt: p ? p.at : now, startedAt: now, endedAt: null, reason: '', events: [], dropped: 0 }
    if (p) this.push(t, { kind: 'hook', name: 'prompt.submit', at: p.at, ms: p.ms })
    this.turns.push(t)
    if (this.turns.length > PERF_KEEP) this.turns.shift()
    this.open = t
  }

  /** A hook chain or a Loudroll tool call ran from `at` for `ms`. Lands on the open turn; dropped when no turn is open. */
  event(kind: PerfEvent['kind'], name: string, at: number, ms: number, rejected = false): void {
    const t = this.open ?? this.turns[this.turns.length - 1]
    if (!t || (!this.open && kind === 'tool')) return
    const prev = kind === 'tool' ? [...t.events].reverse().find(e => e.kind === 'tool' && e.name === name) : undefined
    this.push(t, { kind, name, at, ms: Math.max(0, ms), ...(rejected ? { rejected: true } : {}), ...(prev?.rejected ? { retry: true } : {}) })
  }

  /** The main session's turn `id` ended at `now`. Returns the closed turn, or null when it is not the open one. */
  turnEnd(now: number, id: string, reason: string): PerfTurn | null {
    const t = this.open
    if (!t || t.id !== id) return null
    this.close(t, now, reason)
    return t
  }

  /** The newest `n` turns, oldest first. */
  last(n: number): PerfTurn[] { return this.turns.slice(-Math.max(1, n)) }

  size(): number { return this.turns.length }

  dump(): PerfTurn[] { return this.turns.map(t => ({ ...t, events: t.events.map(e => ({ ...e })) })) }

  /** Restore a saved ring (after a reload), but never over turns this session already recorded. */
  load(saved: unknown): void {
    if (this.turns.length || !Array.isArray(saved)) return
    const ok = saved.filter(isTurn).slice(-PERF_KEEP)
    this.turns = ok.map(t => ({ ...t, endedAt: t.endedAt ?? null, events: t.events.slice(0, PERF_EVENTS_MAX) }))
    this.count = this.turns.reduce((m, t) => Math.max(m, t.n), 0)
  }

  clear(): number {
    const n = this.turns.length
    this.turns = []; this.open = null; this.pending = null
    return n
  }

  private close(t: PerfTurn, now: number, reason: string): void {
    t.endedAt = now; t.reason = reason
    if (this.open === t) this.open = null
  }

  private push(t: PerfTurn, e: PerfEvent): void {
    if (t.events.length >= PERF_EVENTS_MAX) t.dropped++
    else t.events.push(e)
  }
}

function isTurn(x: unknown): x is PerfTurn {
  if (typeof x !== 'object' || x === null) return false
  const t = x as Record<string, unknown>
  return typeof t.n === 'number' && typeof t.id === 'string' && typeof t.submittedAt === 'number' && typeof t.startedAt === 'number' && Array.isArray(t.events)
}

// ---------- the report ----------

export const fmtMs = (ms: number): string => (ms < 1000 ? `${Math.round(ms)}ms` : ms < 10_000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.round(ms / 1000)}s`)

export type PerfTotals = { total: number; hooks: number; tools: number; model: number; rejected: number; retried: number; firstWait: number; running: boolean }

export function turnTotals(t: PerfTurn, now: number): PerfTotals {
  const end = t.endedAt ?? now
  const total = Math.max(0, end - t.submittedAt)
  const hooks = t.events.filter(e => e.kind === 'hook').reduce((s, e) => s + e.ms, 0)
  const tools = t.events.filter(e => e.kind === 'tool').reduce((s, e) => s + e.ms, 0)
  return {
    total, hooks, tools,
    model: Math.max(0, total - hooks - tools),
    rejected: t.events.filter(e => e.rejected).length,
    retried: t.events.filter(e => e.retry).length,
    firstWait: Math.max(0, t.startedAt - t.submittedAt),
    running: t.endedAt === null,
  }
}

export function median(xs: number[]): number | null {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m]! : Math.round((s[m - 1]! + s[m]!) / 2)
}

type Row = { at: number; ms: number; text: string; flag?: string }

/** The rows of one turn, in time order, with quiet gaps and slow rows flagged. */
export function turnRows(t: PerfTurn, now: number): { rows: string[]; flagged: number } {
  const end = t.endedAt ?? now
  const rel = (at: number) => `+${fmtMs(Math.max(0, at - t.submittedAt))}`
  const raw: Row[] = [{ at: t.submittedAt, ms: 0, text: 'message sent' }]
  for (const e of t.events) {
    const slow = e.ms >= SLOW_MS
    const tag = e.rejected ? ' REFUSED' : e.retry ? ' (tried again)' : ''
    raw.push({ at: e.at, ms: e.ms, text: `${e.kind === 'hook' ? `${e.name} hook` : e.name}  ${fmtMs(e.ms)}${tag}`, flag: slow ? 'slow' : e.rejected ? 'refused' : undefined })
  }
  raw.push({ at: t.startedAt, ms: 0, text: `turn started (${fmtMs(Math.max(0, t.startedAt - t.submittedAt))} after send)` })
  raw.sort((a, b) => a.at - b.at)
  const out: Row[] = []
  let cursor = t.submittedAt
  for (const r of raw) {
    const gap = r.at - cursor
    if (gap >= GAP_ROW_MS) out.push({ at: cursor, ms: 0, text: `waiting ${fmtMs(gap)} (the model, or the host being busy)`, flag: gap >= LONG_WAIT_MS ? 'long wait' : undefined })
    out.push(r)
    cursor = Math.max(cursor, r.at + r.ms)
  }
  const gap = end - cursor
  if (gap >= GAP_ROW_MS) out.push({ at: cursor, ms: 0, text: `waiting ${fmtMs(gap)} (the model, or the host being busy)`, flag: gap >= LONG_WAIT_MS ? 'long wait' : undefined })
  out.push({ at: end, ms: 0, text: t.endedAt === null ? 'still running' : `turn ended (${t.reason || 'done'})` })
  const rows = out.map(r => `${r.flag ? '!!' : '  '} ${rel(r.at).padEnd(8)} ${r.text}${r.flag ? `   <-- ${r.flag}` : ''}`)
  return { rows, flagged: out.filter(r => r.flag).length }
}

/** What /loudroll-perf prints: the newest `n` turns with a row per step, totals per turn and the median. */
export function perfReport(turns: PerfTurn[], now: number): string {
  if (!turns.length) return 'No turns recorded yet. Play a turn, then run /loudroll-perf again. Nothing is recorded before the first message of a session.'
  const head = `Loudroll turn timeline: the last ${turns.length} turn${turns.length === 1 ? '' : 's'}, newest last. The mod sees its own hooks and tool calls, not Claude's thinking, so "model + waiting" is everything between them. Rows marked !! are slow (a step over ${fmtMs(SLOW_MS)}), refused, or a wait over ${fmtMs(LONG_WAIT_MS)}.`
  const blocks = turns.map(t => {
    const x = turnTotals(t, now)
    const parts = [`${fmtMs(x.total)} total`, `hooks ${fmtMs(x.hooks)}`, `tools ${fmtMs(x.tools)}`, `model + waiting ${fmtMs(x.model)}`]
    if (x.rejected) parts.push(`${x.rejected} refused${x.retried ? `, ${x.retried} tried again` : ''}`)
    const { rows } = turnRows(t, now)
    return [`Turn ${t.n}${x.running ? ' (running)' : ''}: ${parts.join(' · ')}`, ...rows, ...(t.dropped ? [`   (${t.dropped} more steps not kept)`] : [])].join('\n')
  })
  const med = median(turns.filter(t => t.endedAt !== null).map(t => turnTotals(t, now).total))
  return [head, '', blocks.join('\n\n'), '', med === null ? 'Median: no finished turn yet.' : `Median of ${turns.filter(t => t.endedAt !== null).length} finished turn${turns.filter(t => t.endedAt !== null).length === 1 ? '' : 's'}: ${fmtMs(med)}.`].join('\n')
}

/** Parses /loudroll-perf's argument: a count 1-PERF_KEEP, `clear`, or nothing. */
export function parsePerfArgs(args: string): { n: number } | { clear: true } | { error: string } {
  const a = args.trim().toLowerCase()
  if (!a) return { n: PERF_SHOW_DEFAULT }
  if (a === 'clear' || a === 'reset') return { clear: true }
  if (/^\d+$/.test(a) && Number(a) >= 1 && Number(a) <= PERF_KEEP) return { n: Number(a) }
  return { error: `Usage: /loudroll-perf [N | clear]. N is how many turns to show (1-${PERF_KEEP}, default ${PERF_SHOW_DEFAULT}); clear forgets them.` }
}
