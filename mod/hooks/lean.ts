// The lean game session (#254). While a solo campaign runs, every request the Game Master makes re-sends the whole
// session context, and most of it is Claude Code's coding kit: ~20 built-in tool schemas, the person's CLAUDE.md files
// and the skills list. A story needs none of that. So while the campaign is active the mod puts every non-game tool
// behind ToolSearch (still callable: the model loads one by name when it needs it), and leaves the CLAUDE.md block,
// those lists and the memory section out, the way the hosted Game Master agent already runs (`omitClaudeMd`, game tools only).
// `/loudroll-lean off` keeps the full kit. Pure; register.tsx wires it to tool.describe, prompt.context,
// prompt.attachment and prompt.compose, and invalidates those answers when the state flips, so the prompt cache is rewritten once per
// flip and stays stable turn to turn.

/** Tools the lean session keeps in front: the game's own (they decide their own placement) and ToolSearch, the way to the rest. */
export const isKeptTool = (tool: string): boolean => tool.startsWith('mcp__loudroll__') || tool === 'ToolSearch'

/** Context blocks the first user message carries that a story never reads: the instruction files (CLAUDE.md). */
export const LEAN_DROPPED_BLOCKS: readonly string[] = ['claudeMd']

/** Engine attachments left out while lean: the skills list and the subagent list (the Agent tool waits behind ToolSearch anyway). */
export const LEAN_DROPPED_ATTACHMENTS: readonly string[] = ['skill_listing', 'agent_listing_delta']

/** Engine system-prompt sections left out while lean: the auto-memory instructions (a story writes no memory files). */
export const LEAN_DROPPED_SECTIONS: readonly string[] = ['memory']

export type LeanInputs = {
  /** A campaign is running (the session is the Game Master, or hosts a table). */
  active: boolean
  /** The person turned it off with /loudroll-lean off. */
  off: boolean
  /** A hosted table whose Game Master is the sandboxed agent: this session is the host's own chat, not the GM. */
  hostedByAgent: boolean
}

/** Whether the session runs lean right now. */
export const leanOn = (s: LeanInputs): boolean => s.active && !s.off && !s.hostedByAgent

/** `tool.describe`: the deferral a tool gets while lean, or null to leave the engine's placement alone. */
export const leanDeferral = (tool: string, lean: boolean): true | null => (lean && !isKeptTool(tool) ? true : null)

/** `prompt.context`: the blocks kept while lean. */
export function leanBlocks<B extends { name: string }>(blocks: readonly B[], lean: boolean): readonly B[] {
  return lean ? blocks.filter(b => !LEAN_DROPPED_BLOCKS.includes(b.name)) : blocks
}
