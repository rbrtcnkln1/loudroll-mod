// The GM agent's answer each round is whatever it hands back to the host's session (the engine makes SubagentHandback the
// agent's result, and a plain text turn before it is dropped), and that answer is what every player reads (#427). A report
// written for the host carries what players must never see: coordinates, HP, sprite names, seats, commands, the GM's plans
// and NPC secrets. The prompt asks the GM to hand back the narration itself; this is the check behind that ask.

/** Shapes that appear in a note to the host and never in narration. Dice lines ("d20+1 = 9") and numbers in prose pass. */
const HOST_REPORT_SHAPES: readonly RegExp[] = [
  /\bround\s+\d+\s+(?:is\s+)?(?:resolved|complete|done|finished)\b/i,
  /^\s*(?:next(?:\s+steps?)?|plan|notes?(?:\s+for\s+(?:the\s+)?host)?)\s*:/im,
  /\(\s*\d{1,2}\s*,\s*\d{1,2}\s*\)|\bat\s+\d{1,2}\s*,\s*\d{1,2}(?![\d,]|\s+(?:and|or|o'clock)\b)|\bx\s*\d+\s*,\s*y\s*\d+\b/i,
  // HP as data ("10/10 HP", "hp: 6"); "2 HP left" in a fight is narration, the HUD shows HP to players.
  /\b\d+\s*\/\s*\d+\s*hp\b|\bhp\s*[:=]\s*\d/i,
  // A stat block in brackets ("(rogue, 12 hp)").
  /\([^)]*\b\d+\s*hp\b[^)]*\)/i,
  // A sprite name as data ("mage sprite"); a puddle-sprite or forest sprite in the story is fine.
  /\b(?:fighter|mage|rogue|cleric|goblin|skeleton|slime|villager|butler|noble|lady|merchant|knight|king|cook|detective|baker|prankster|softie|fixer|gossip|drifter)\s+sprite\b|\bsprite\s*[:=]/i,
  /\bseat\s+\d+\b/i,
  /\/(?:loudroll|tabletop)\b/i,
  /\b(?:tabletop|loudroll)_\w+|\bSubagentHandback\b|\bplayer_action\b|\bworld patch\b/i,
]

/** True when `text` reads as the GM's note to the host rather than narration for the players. */
export function looksLikeHostReport(text: string): boolean {
  return HOST_REPORT_SHAPES.some(re => re.test(text))
}
