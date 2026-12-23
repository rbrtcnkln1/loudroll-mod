// Test helper: the command a player would type for an internal verb line ("start The Test", "host", "accuse Finch").
// The mod's tests were written against the verb grammar; this maps each verb line to the real /loudroll* command and
// arguments, so every test goes through the same registered hook a player's command does.
import { COMMANDS, GAMES } from './commands'

const MODE_GAME: Record<string, string> = { bedtime: 'lamplight', lamplight: 'lamplight', island: 'tuckaway', tuckaway: 'tuckaway', mystery: 'mystery', adventure: 'adventure' }

export function asCommand(line: string): { command: string; args: string } {
  const text = line.trim()
  const [verb = '', ...rest] = text.split(/\s+/)
  const args = rest.join(' ')
  if (verb === 'help') return { command: 'loudroll-help', args: '' }
  if (verb === '') return { command: 'loudroll-pane', args: '' }
  if (verb === 'start') {
    if (/^--(pack|campaign)\b/.test(args)) return { command: 'loudroll-start', args }
    const mode = /^--mode[ =](\w+)\s*(.*)$/.exec(args)
    if (mode) return { command: 'loudroll-start', args: `${MODE_GAME[mode[1]!] ?? mode[1]} ${mode[2]}`.trim() }
    return { command: 'loudroll-start', args: `adventure ${args}`.trim() }
  }
  const game = GAMES.find(g => g.route === verb)
  if (game && game.id !== 'adventure') return { command: 'loudroll-start', args: `${game.id} ${args}`.trim() }
  const c = COMMANDS.find(x => x.sub === verb)
  if (!c) throw new Error(`asCommand: no command runs "${verb}"`)
  return { command: c.name, args }
}
