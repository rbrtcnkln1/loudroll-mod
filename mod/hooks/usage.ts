// The usage meter (#6, U5): a rough, local estimate of what each player turn costs the host, shown in the HUD and
// /loudroll-help. The mod never sees the API's token counts, so this counts what it does see (the player's message, each
// tool call and its result, the answer) at about 4 characters a token, and one model call per tool round plus the answer.
// It is a floor, not a bill: the replayed session context (cached, ~60K a call; docs/solutions/gm-token-cost-*) is not in
// it. Pure and in memory: nothing is stored, nothing leaves the machine.

/** Characters per token, the usual rule of thumb. */
export const CHARS_PER_TOKEN = 4
/** Turns kept for the average. */
const KEEP = 20

export type TurnUsage = { calls: number; tokensIn: number; tokensOut: number }

const tokens = (chars: number): number => Math.ceil(chars / CHARS_PER_TOKEN)
const size = (v: unknown): number => {
  if (v === undefined || v === null) return 0
  if (typeof v === 'string') return v.length
  try { return JSON.stringify(v)?.length ?? 0 } catch { return 0 }
}

export function createUsageMeter() {
  const done: TurnUsage[] = []
  let cur: { calls: number; charsIn: number; charsOut: number } | null = null
  return {
    /** A player's message opens a turn. */
    turnStart(text: string): void { cur = { calls: 0, charsIn: text.length, charsOut: 0 } },
    /** The model called a tool: its input is output tokens, the result is input for the next call. */
    toolCall(input: unknown, result: unknown): void {
      if (!cur) return
      cur.calls++; cur.charsOut += size(input); cur.charsIn += size(result)
    },
    /** The turn ended with an answer (one more model call). */
    turnComplete(answer: string): void {
      if (!cur) return
      done.push({ calls: cur.calls + 1, tokensIn: tokens(cur.charsIn), tokensOut: tokens(cur.charsOut + answer.length) })
      cur = null
      if (done.length > KEEP) done.shift()
    },
    turns: (): number => done.length,
    last: (): TurnUsage | null => done.at(-1) ?? null,
    /** Average of the kept turns. */
    average(): TurnUsage | null {
      if (!done.length) return null
      const sum = done.reduce((a, t) => ({ calls: a.calls + t.calls, tokensIn: a.tokensIn + t.tokensIn, tokensOut: a.tokensOut + t.tokensOut }), { calls: 0, tokensIn: 0, tokensOut: 0 })
      const n = done.length
      return { calls: Math.round(sum.calls / n), tokensIn: Math.round(sum.tokensIn / n), tokensOut: Math.round(sum.tokensOut / n) }
    },
    reset(): void { done.length = 0; cur = null },
  }
}
export type UsageMeter = ReturnType<typeof createUsageMeter>

const k = (n: number): string => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n))

/** One short HUD line, or null before the first turn finishes. */
export function usageHudText(m: UsageMeter): string | null {
  const l = m.last()
  if (!l) return null
  return `${l.calls} call${l.calls === 1 ? '' : 's'} · ~${k(l.tokensIn + l.tokensOut)} tok`
}

/** The /loudroll-help paragraph. Honest about what the number leaves out. */
export function usageHelpText(m: UsageMeter): string | null {
  const a = m.average(), l = m.last()
  if (!a || !l) return null
  return [
    `Usage this session (estimate, ${m.turns()} turn${m.turns() === 1 ? '' : 's'}): last turn ${l.calls} model call${l.calls === 1 ? '' : 's'}, ~${k(l.tokensIn)} in / ~${k(l.tokensOut)} out; average ${a.calls} call${a.calls === 1 ? '' : 's'}, ~${k(a.tokensIn)} in / ~${k(a.tokensOut)} out per turn.`,
    'Counted from the messages and tool calls this mod sees, at about 4 characters a token. It leaves out the replayed session context (cached), so your real bill is higher. Nothing is sent anywhere.',
  ].join('\n')
}
