// The /loudroll command family (#371, reshaped in 0.8.0). Typing "/loudroll" in the slash menu lists every command, each
// with its own one-line description. `/loudroll` alone is the front door. Naming rule: every name is
// `loudroll` or `loudroll-<word>`; a command that only makes sense inside one game or mode carries that game as its
// prefix (`loudroll-mystery-accuse`, `loudroll-tuckaway-visit`, `loudroll-lamplight-goodnight`, `loudroll-table-host`
// for playing with friends); everyday verbs stay short (`loudroll-start`, `-resume`, `-end`, `-build`). There are no
// aliases: a retired name is simply gone. Each command runs one internal verb (`sub`) in register.tsx runCommand. Add a
// command here, nowhere else: the registration, the routing, /loudroll-help and the tests all read this table
// (docs/commands.md is the long form).
//
// Descriptions: plain words, lead with the verb, under 80 characters, no internal jargon.

import { BUILD_COMMAND } from './build'
import { FEEDBACK_COMMAND } from './feedback'

export const HELP_COMMAND = 'loudroll-help'
export const UPDATE_COMMAND = 'loudroll-update'
export const FRONT_COMMAND = 'loudroll'
export const START_COMMAND = 'loudroll-start'

export type CommandGroup = 'Start here' | 'Play' | 'Build your own game' | 'Play with friends' | 'Murder mystery' | 'Tuckaway' | 'Lamplight' | 'Settings' | 'Help and updates' | 'Playtesters'

/** The games `/loudroll-start <game>` launches, in the order the picker and the front door list them. `route` is the internal verb line (register.tsx runCommand). */
export const GAMES: readonly { id: string; label: string; what: string; route: string }[] = [
  { id: 'adventure', label: 'Adventure', what: 'a fantasy quest with a hero of your own', route: 'start' },
  { id: 'lamplight', label: 'Lamplight', what: 'a gentle bedtime story', route: 'bedtime' },
  { id: 'mystery', label: 'Murder mystery', what: 'search rooms, question suspects, name the killer', route: 'mystery' },
  { id: 'tuckaway', label: 'Tuckaway', what: 'a cozy island of residents', route: 'tuckaway' },
  { id: 'cozy-village', label: 'Cozy Village', what: 'a small village of gentle errands', route: 'start --pack cozy-village' },
  { id: 'haunted-house', label: 'Haunted House', what: 'a spooky house to explore', route: 'start --pack haunted-house' },
]

/** The game words that prefix a game-specific command. `table` is playing with friends. A test pins that every command running one of these verbs carries the prefix. */
export const GAME_PREFIXES = ['mystery', 'tuckaway', 'lamplight', 'table'] as const
export type GamePrefix = (typeof GAME_PREFIXES)[number]

export interface LoudrollCommand {
  /** The slash command, without the slash. */
  name: string
  /** The internal verb it runs (register.tsx runCommand; '' opens or closes the pane). Null: it has its own handler (the game build, help, update, feedback). */
  sub: string | null
  group: CommandGroup
  description: string
  argumentHint?: string
  /** The game or mode this command belongs to; its name is `loudroll-<game>-<verb>`. Absent for the everyday commands. */
  game?: GamePrefix
}

export const COMMANDS: readonly LoudrollCommand[] = [
  { name: FRONT_COMMAND, sub: 'front', group: 'Start here', description: 'Open Loudroll: pick a game, resume yours or see what to do next' },

  { name: START_COMMAND, sub: 'start', group: 'Play', description: 'Start a game: adventure, lamplight, mystery, tuckaway and more', argumentHint: '<game> [title]   games: adventure | lamplight | mystery | tuckaway | cozy-village | haunted-house   or --pack <file.json> | --campaign <name> [--gm claude|me|alone]' },
  { name: 'loudroll-resume', sub: 'resume', group: 'Play', description: 'Pick a saved game back up (each game keeps its own save)', argumentHint: '[game]' },
  { name: 'loudroll-end', sub: 'end', group: 'Play', description: 'End the game: moves that are in still count, then Claude tells how it ends', argumentHint: '[now]' },
  { name: 'loudroll-last', sub: 'last', group: 'Play', description: 'With friends: one more round, then the end. Every phone says so', argumentHint: '[off]' },
  { name: 'loudroll-x', sub: 'x', group: 'Play', description: 'Pause the scene right now (the red X): the Game Master backs off' },
  { name: 'loudroll-watch', sub: 'watch', group: 'Play', description: 'Open your game in a browser, or share a read-only link for friends', argumentHint: '[share|revoke|off|on]' },
  { name: 'loudroll-character', sub: 'character', group: 'Play', description: 'Describe your hero in your own words and see them drawn', argumentHint: '[description]' },

  { name: BUILD_COMMAND, sub: null, group: 'Build your own game', description: 'Build your own game with Claude: tell it your story, it writes the game', argumentHint: '[your story | a saved game to change]' },
  { name: 'loudroll-build-pack', sub: 'create', group: 'Build your own game', description: 'Make a shareable game file from a few questions (for creators)', argumentHint: '[pitch]' },
  { name: 'loudroll-build-keep', sub: 'keep', group: 'Build your own game', description: 'Save places and characters from this game into your own game', argumentHint: '[ids | all]' },

  { name: 'loudroll-table-gm', sub: 'gm', group: 'Play with friends', description: 'You run the game: ask Claude for a place, a character or a twist', argumentHint: '<what you need> | link | approve <n> [later] | edit <n> <text> | reject <n> | stop', game: 'table' },
  { name: 'loudroll-table-host', sub: 'host', group: 'Play with friends', description: 'Open your table to friends and get an invite link', argumentHint: '[relay URL] [--fallback]', game: 'table' },
  { name: 'loudroll-table-invite', sub: 'invite', group: 'Play with friends', description: 'Copy the invite link again', game: 'table' },
  { name: 'loudroll-table-hero', sub: 'hero', group: 'Play with friends', description: 'Play your own hero in your browser, or give it up with off', argumentHint: '[name | off]', game: 'table' },
  { name: 'loudroll-table-whose', sub: 'whose', group: 'Play with friends', description: "Put it right when a friend has somebody else's hero", argumentHint: '<hero> = <player>', game: 'table' },
  { name: 'loudroll-table-admit', sub: 'admit', group: 'Play with friends', description: 'Let a waiting player join your table', argumentHint: '<name>', game: 'table' },
  { name: 'loudroll-table-kick', sub: 'kick', group: 'Play with friends', description: 'Remove a player or turn down a join request', argumentHint: '<name>', game: 'table' },
  { name: 'loudroll-table-round', sub: 'round', group: 'Play with friends', description: 'Open the first round (then rounds run by themselves), or play the open one now', argumentHint: '[seconds | now]', game: 'table' },
  { name: 'loudroll-table-drop', sub: 'drop', group: 'Play with friends', description: "Throw away a player's queued move before the round runs", argumentHint: '<name>', game: 'table' },
  { name: 'loudroll-table-auto', sub: 'auto', group: 'Play with friends', description: 'Turn automatic rounds on or off: the table keeps playing by itself', argumentHint: '[on|off]', game: 'table' },
  { name: 'loudroll-table-undraw', sub: 'undraw', group: 'Play with friends', description: "Take Claude's drawing off a creature or a thing; its name card stays", argumentHint: '<name>', game: 'table' },
  { name: 'loudroll-table-unpause', sub: 'unpause', group: 'Play with friends', description: 'Resume the table after a pause', game: 'table' },
  { name: 'loudroll-table-retry', sub: 'retry', group: 'Play with friends', description: 'Wake the Game Master again if it stopped mid-round', game: 'table' },
  { name: 'loudroll-table-world', sub: 'world', group: 'Play with friends', description: 'Describe your world so the Game Master keeps to it', argumentHint: '<a few sentences about the place, mood and people>', game: 'table' },
  { name: 'loudroll-table-handoff', sub: 'handoff', group: 'Play with friends', description: 'Pass hosting to a player: you get a one-time code to send them', argumentHint: '[cancel]', game: 'table' },
  { name: 'loudroll-table-take', sub: 'take', group: 'Play with friends', description: 'Become the host of a table another host handed over', argumentHint: '<tableId>.<code> [relay URL]', game: 'table' },
  { name: 'loudroll-table-unhost', sub: 'unhost', group: 'Play with friends', description: 'Stop hosting; your game stays saved', game: 'table' },

  { name: 'loudroll-mystery-accuse', sub: 'accuse', group: 'Murder mystery', description: 'Name the killer, with the weapon and motive if you know them', argumentHint: '<who> [with <weapon>] [because <motive>]', game: 'mystery' },
  { name: 'loudroll-mystery-suspect', sub: 'suspect', group: 'Murder mystery', description: 'Mark how much you suspect someone', argumentHint: '<who> high|low|clear', game: 'mystery' },
  { name: 'loudroll-mystery-notes', sub: 'notes', group: 'Murder mystery', description: 'Read your notebook: suspects, clues and accusations left', game: 'mystery' },

  { name: 'loudroll-tuckaway-gazette', sub: 'gazette', group: 'Tuckaway', description: "Read the island's Morning Gazette", game: 'tuckaway' },
  { name: 'loudroll-tuckaway-residents', sub: 'residents', group: 'Tuckaway', description: 'See who lives on the island and how they feel', game: 'tuckaway' },
  { name: 'loudroll-tuckaway-visit', sub: 'visit', group: 'Tuckaway', description: 'Drop in on a resident at home', argumentHint: '<name>', game: 'tuckaway' },
  { name: 'loudroll-tuckaway-consent', sub: 'consent', group: 'Tuckaway', description: 'Confirm that the real person a resident is based on agreed', argumentHint: '<name>', game: 'tuckaway' },
  { name: 'loudroll-tuckaway-moveout', sub: 'moveout', group: 'Tuckaway', description: 'Move a resident off the island', argumentHint: '<name>', game: 'tuckaway' },
  { name: 'loudroll-tuckaway-newday', sub: 'newday', group: 'Tuckaway', description: 'Start the next island day now', game: 'tuckaway' },
  { name: 'loudroll-tuckaway-goodnight', sub: 'tuckaway-goodnight', group: 'Tuckaway', description: 'End the island day: lights out and a dream', game: 'tuckaway' },

  { name: 'loudroll-lamplight-goodnight', sub: 'goodnight', group: 'Lamplight', description: 'Wind the story down now and fade the pane to night', game: 'lamplight' },
  { name: 'loudroll-lamplight-turns', sub: 'turns', group: 'Lamplight', description: 'Set the bedtime story timer by hand', argumentHint: '<N>', game: 'lamplight' },

  { name: 'loudroll-pane', sub: 'pane', group: 'Settings', description: 'Show or hide the pixel world above your prompt', argumentHint: '[show|hide]' },
  { name: 'loudroll-hud', sub: 'hud', group: 'Settings', description: 'Show or hide the hero details above your prompt', argumentHint: '[on|off]' },
  { name: 'loudroll-sound', sub: 'sound', group: 'Settings', description: 'Turn game sound on or off, set the volume, or switch the ambience', argumentHint: '[on|off|volume 0-100|test|ambience on|off]' },
  { name: 'loudroll-music', sub: 'music', group: 'Settings', description: 'Turn the game music on or off; sound effects stay', argumentHint: '[on|off]' },
  { name: 'loudroll-lean', sub: 'lean', group: 'Settings', description: 'Turn the low-cost game session on or off', argumentHint: '[on|off]' },

  { name: 'loudroll-perf', sub: 'perf', group: 'Playtesters', description: 'See where the last few turns spent their time (for playtesters)', argumentHint: '[turns 1-20 | clear]' },
  { name: 'loudroll-dev-observe', sub: 'observe', group: 'Playtesters', description: 'See problems the game spotted in itself (for playtesters)', argumentHint: '[clear|off|on]' },

  { name: FEEDBACK_COMMAND, sub: null, group: 'Help and updates', description: 'Tell us about a bug or an idea; you see exactly what is sent', argumentHint: '[what you want to say]' },
  { name: UPDATE_COMMAND, sub: null, group: 'Help and updates', description: 'Update Loudroll to the newest version, if there is one' },
  { name: HELP_COMMAND, sub: null, group: 'Help and updates', description: 'List every Loudroll command and what it does' },
]

/** The picker `/loudroll-start` prints with no game (or an unknown one): the games and the exact line to type. */
export function startPicker(unknown = ''): string {
  return [
    unknown ? `"${unknown.slice(0, 30)}" is not a game I know. Pick one:` : 'Pick a game:',
    ...GAMES.map(g => `  /${START_COMMAND} ${g.id.padEnd(13)} ${g.what}`),
    `  /${BUILD_COMMAND.padEnd(START_COMMAND.length + 14)} build your own game with Claude`,
    'Add a title after the game if you like: /loudroll-start adventure The Cheese Heist',
  ].join('\n')
}

/** What `/loudroll-start <args>` runs: the internal verb line, or the picker text when no game was named. */
export function startRoute(args: string): { line: string } | { picker: string } | { error: string } {
  const text = args.trim()
  const [first = '', ...rest] = text.split(/\s+/)
  const word = first.toLowerCase()
  if (!word) return { picker: startPicker() }
  if (/^--(pack|campaign)\b/.test(word)) return { line: `start ${text}` }
  if (word.startsWith('--')) return { error: `Start a game by name: /${START_COMMAND} <game>, where <game> is ${GAMES.map(g => g.id).join(', ')}. (Or --pack <file.json> / --campaign <name>.)` }
  const game = GAMES.find(g => g.id === word)
  if (!game) return { picker: startPicker(first) }
  return { line: `${game.route} ${rest.join(' ')}`.trim() }
}

/** The internal verb line a command runs, given what the player typed after it. */
export function commandLine(c: LoudrollCommand, args: string): string | { picker: string } | { error: string } {
  if (c.name === START_COMMAND) { const r = startRoute(args); return 'line' in r ? r.line : r }
  return c.sub === '' || c.sub === null ? '' : `${c.sub} ${args}`.trim()
}

/** What /loudroll-help prints: every command, grouped, with its description. */
export function commandHelp(): string {
  const groups = [...new Set(COMMANDS.map(c => c.group))]
  const width = Math.max(...COMMANDS.map(c => c.name.length)) + 1
  return [
    'Loudroll commands. Type /loudroll in Claude Code to see them all in the slash menu; /loudroll alone is the front door.',
    ...groups.flatMap(g => ['', `${g}:`, ...COMMANDS.filter(c => c.group === g).map(c => `  /${c.name.padEnd(width)} ${c.description}`)]),
    '',
    'Feeling uneasy mid-game? /loudroll-x pauses the scene at once, no questions asked.',
    'Each command has a page with an example: docs/commands.md.',
  ].join('\n')
}
