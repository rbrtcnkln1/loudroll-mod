// The tool lockdown while a hosted campaign is live. Remote player text can
// reach the Game Master's loop, so every tool outside the game is refused, in
// every loop of the session (the GM agent's and the main one). This is the
// backstop behind the GM agent's own one-tool list.
//
// The hook that applies it is written fail-closed in register.tsx:
//   on('tool.call', guard).catch(($, e, next) => next.called ? next(e) : { deny })
// so a guard that throws or overruns refuses instead of letting the tool run.

import { isNotes } from './handover'
import { looksLikeHostReport } from './report'
import { DRAW_TOOL } from '../drawtool'

export const GAME_TOOLS: readonly string[] = [
  'mcp__loudroll__loudroll_world',
  'mcp__loudroll__loudroll_roll',
  'mcp__loudroll__loudroll_look',
  'mcp__loudroll__loudroll_island',
]

/** The tools the GM agent is given: every schema is re-read on every model call, so the island tool goes only to an island's Game Master (#254), and the draw tool only where drawing is on (#688). */
export const gmTools = (island: boolean, draws = false): readonly string[] => [...(island ? GAME_TOOLS : GAME_TOOLS.filter(t => t !== 'mcp__loudroll__loudroll_island')), ...(draws ? [DRAW_TOOL] : [])]

/** The GM agent type this mod registers (`<plugin>:<name>`). */
export const DM_AGENT_TYPE = 'loudroll:gm'

export const LOCKED_REASON =
  'Loudroll: a hosted campaign is live, so tools outside the game are locked (remote player text is in play). Run /loudroll-table-unhost to unlock.'

/**
 * The engine's tool a background subagent hands its report to its parent with. The GM agent reaches for it when a round is
 * done, and the report becomes the agent's turn.complete answer, which is posted to the players as narration (#427). The
 * agent's own loop may call it (refused outright, the GM tells the players it "could not deliver its report", #279), but
 * only with the narration: see REPORT_REFUSED.
 */
export const HANDBACK_TOOL = 'SubagentHandback'

/** How many host-facing reports in a row a turn may be refused before the call goes through (and the answer is withheld instead). */
export const MAX_REPORT_REFUSALS = 2

/**
 * The engine makes the GM agent's handback its turn's answer, and the answer is posted to every player as narration (#427).
 * A report written for the host (coordinates, HP, plans, NPC secrets) is refused with this, so the GM hands back the narration.
 */
export const REPORT_REFUSED =
  'Loudroll: the report you hand back is read word for word by every player, not by the host. Send the in-world narration itself as the report (plain prose, no coordinates, HP, sprite names, seat numbers, commands, plans or secrets), ending with "What do you do?".'

/** Shown to the main session when it reaches for the game tools while the sandboxed GM agent owns them (#252). */
export const GM_ONLY_REASON =
  'Loudroll: the Game Master agent runs this table, not this session. Do not play the Game Master or roll for it. If the agent failed, tell the host to run /loudroll-table-retry. To change or add to the world, tell the host to run /loudroll-table-world <description>; the Game Master gets it with the next round. To take a drawing off the board, tell the host to run /loudroll-table-undraw <name> (it works while the table is paused).'

/**
 * Null to let the call through, else the refusal. `live` false means no
 * hosted campaign: nothing is locked (solo play is unchanged).
 * The one other call allowed while live is this plugin starting the GM agent
 * itself (the Agent tool naming exactly the GM type, while `ownSpawn`), which
 * is sandboxed in turn.
 *
 * `gm` is how the table's Game Master runs. In 'agent' mode the game tools
 * belong to the sandboxed agent: a call with no `agentId` is the host's main
 * session, which has untrusted player text nowhere near it by design, so it
 * is refused rather than allowed to stand in when the agent fails (#252).
 * Only the GM type can be started while live (any other Agent call is
 * denied above), so any agent making a game-tool call is the GM. Anything
 * but a known 'main' fallback is treated as agent mode: fail closed.
 *
 * The GM's handback is its narration (#427): a host-shaped one is refused up to MAX_REPORT_REFUSALS times in a row
 * (`reportRefusals`, kept by the caller), so a GM that will not comply cannot loop; turn.complete withholds what gets through.
 * Its private hand-over notes (#254, ./handover.ts) are written in that shape on purpose and never reach a player.
 */
export function lockdownDecision(input: { tool: string; subagent_type?: unknown; agentId?: unknown; message?: unknown }, live: boolean, gm: 'agent' | 'main' = 'agent', ownSpawn = false, reportRefusals = 0): string | null {
  if (!live) return null
  if (GAME_TOOLS.includes(input.tool) || input.tool === DRAW_TOOL) {
    if (gm === 'main') return null
    return typeof input.agentId === 'string' && input.agentId !== '' ? null : GM_ONLY_REASON
  }
  // The plugin's own spawn of its GM (`ownSpawn`: it is inside $.agent.spawn right now). The model naming the type itself is
  // refused, even while agent.offer shows it for a resume (#279).
  if ((input.tool === 'Agent' || input.tool === 'Task') && input.subagent_type === DM_AGENT_TYPE && ownSpawn) return null
  if (input.tool === HANDBACK_TOOL && typeof input.agentId === 'string' && input.agentId !== '') {
    return typeof input.message === 'string' && reportRefusals < MAX_REPORT_REFUSALS && looksLikeHostReport(input.message) && !isNotes(input.message) ? REPORT_REFUSED : null
  }
  return LOCKED_REASON
}
