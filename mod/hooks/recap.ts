// The rolling recap (#254). Every Game Master call re-reads the whole conversation, so a solo story gets dearer each
// turn. Every RECAP_EVERY player turns the mod compacts the conversation its own way: the older turns become one
// summary that keeps every name, item and place, and the last RECAP_KEEP turns stay word for word, so the GM still
// has the exact recent wording. The world itself is never summarised away: loudroll_look reads it whole at any time.
// Pure; register.tsx counts turns, asks for the compaction between turns and answers session.compact with this.

/** How a recap compaction's instructions open, so the mod's session.compact hook knows it is its own. */
export const RECAP_MARK = 'loudroll:recap'
/** Player turns before a recap is due; it runs once the player has been idle RECAP_IDLE_MS (#508: never in front of a waiting player). */
export const RECAP_EVERY = 14
/** Player turns after which the recap runs at once, idle or not, so the history cannot grow without bound. */
export const RECAP_MAX = 22
/** How long the player must have been quiet before a due recap compacts. */
export const RECAP_IDLE_MS = 20_000
/** Player turns kept word for word after a recap. */
export const RECAP_KEEP = 3

export type RecapMessage = { role: 'user' | 'assistant'; text: string; toolResults?: readonly unknown[]; toolUses?: readonly unknown[] }

/** A message the player typed (or a round the host sent): a user message that answers no tool call. A recap cut lands only before one, so no tool call is parted from its result. */
export const isPlayerPrompt = (m: RecapMessage): boolean => m.role === 'user' && !(m.toolResults?.length) && m.text.trim() !== ''

/** Splits the conversation before the `keep`-th last player prompt: `older` is summarised, `tail` kept as it is. Null when there is nothing older to summarise. */
export function splitForRecap<M extends RecapMessage>(messages: readonly M[], keep = RECAP_KEEP): { older: M[]; tail: M[] } | null {
  let seen = 0
  for (let i = messages.length - 1; i >= 0; i--) {
    if (!isPlayerPrompt(messages[i]!)) continue
    if (++seen === keep) return i > 0 ? { older: messages.slice(0, i), tail: messages.slice(i) } : null
  }
  return null
}

/** True for a recap request: the mod's own, or `/compact loudroll:recap` typed by hand. */
export const isRecapRequest = (instructions: string | undefined): boolean => !!instructions && instructions.trim().startsWith(RECAP_MARK)

/**
 * The instructions the mod asks for a recap with: the mark, then the story instructions. For a typed
 * `/compact loudroll:recap` the mod's session.compact hook swaps them for the split (older turns only, the rest kept as it
 * is). The engine skips that hook for the mod's own request (re-entry; seen in a real terminal session, 2026-12-23), so
 * there the summariser is asked to copy the last turns itself.
 */
export const recapRequest = (title: string) => `${RECAP_MARK}\n${recapInstructions(title)} Then, under the line "The last ${RECAP_KEEP} turns, word for word:", copy the last ${RECAP_KEEP} things the player wrote and your full replies to them exactly as they are (these do not count toward the 300 words).`

/** The engine's refusal when the session cannot compact from a plugin at all (headless -p / SDK); any other refusal is retried. */
export const isCompactUnsupported = (err: unknown): boolean => /headless|not available/i.test(String((err as Error)?.message ?? err))

/** What the summariser is told to keep: the story, not the engine's usual notes about files and code. */
export const recapInstructions = (title: string) =>
  `This conversation is a Loudroll story ("${title}") with you as its Game Master; there is no code. Summarise the story so far for the Game Master who continues it, as plain prose under 300 words: keep EVERY name (heroes, people, creatures, places), every item the hero found, carries, gave or was given, promises and open threads, what the player chose, and the tone. Leave out tool calls, patch details and anything about files or code.`
