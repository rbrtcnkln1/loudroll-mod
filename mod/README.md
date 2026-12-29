# Loudroll for Claude Code

Be the Game Master, and let Claude help you build the world, the story, and the heroes and villains. Or let Claude run the game, so everyone gets to play.

In Claude Code you choose who runs the game. When Claude is the Game Master it runs the story, a little 8-bit pixel world acts it out above your prompt, and your friends can join from a link in their browser, on a computer or a phone. Solo play needs nothing but Claude Code. When you are the Game Master, Claude drafts what you ask for and your players see only what you approve: see "You run it, Claude helps" below.

## Install

In a Claude Code session:

```
/plugin install loudroll --marketplace rbrtcnkln1/loudroll-mod
/reload-plugins
/loudroll
```

`/loudroll` is the front door. It shows a start screen with the games and what to type next. The very first time, a short pixel intro plays.

You need **Claude Code 2.1.293 or newer**. Check with `claude --version` and update with `claude update` (Homebrew: `brew upgrade claude-code`).

## Start a game

```
/loudroll-start adventure
```

Or give it a title: `/loudroll-start adventure The Cheese Heist`. The Game Master offers a hero, or you describe your own. Then just say what your hero does. The Game Master tells the story in short turns and ends with "What do you do?".

For anything risky it rolls a die for real. You see the die tumble in the corner of the pane and the Game Master tells the story around the result. A gold CRITICAL! is a 20 and a red FUMBLE! is a 1.

| Game | Start it with |
|---|---|
| Adventure: heroes, goblins, loot | `/loudroll-start adventure` |
| Lamplight: a gentle bedtime story, no fights, no dice | `/loudroll-start lamplight` (`--sleep N` sets the length) |
| Murder mystery: secret clues, one culprit | `/loudroll-start mystery` (`--case hollowmere` or `--case kettle`, `--difficulty cozy` or `classic`) |
| Tuckaway: a cozy island of quirky neighbours | `/loudroll-start tuckaway` |
| Cozy village, haunted house: short solo games | `/loudroll-start cozy-village`, `/loudroll-start haunted-house` |
| Your own, with Claude's help | `/loudroll-build` |

`/loudroll-end` saves the game and takes you back to the start screen. `/loudroll-resume` picks it up again. Each game keeps its own save, up to 10.

Feeling unsure about a scene? `/loudroll-x` is Pause (the red X). It pauses the story right now, with no questions.

Every command is listed in [docs/commands.md](../docs/commands.md), or type `/loudroll-help`.

## Host a game for friends

Your Claude Code is the only Game Master. Friends need no Claude and no install. They open a link in a browser. Up to 4 friends can join a table today; your own hero does not take a seat. Once payments open, your free games and a Table Pass seat up to 8.

1. Start a game, then type `/loudroll-table-host`. The invite link is copied and shown in the pane.
2. Send the link. Friends open it, type a name and ask to join.
3. Let them in with `/loudroll-table-admit <name>`. Remove someone with `/loudroll-table-kick <name>`.
4. Want to play too? `/loudroll-table-hero` opens your own hero in your browser, and you play there like your friends do. Claude, an AI, tells the story. Until you open it, Claude plays your hero.
5. `/loudroll-table-round` opens the first round. Everyone says what they do. From then on the rounds run by themselves: a round plays as soon as every connected friend has acted or tapped Ready, and the next one opens when the Game Master has answered. Someone slow? `/loudroll-table-round` plays the round now, or it plays by itself after 2 minutes. If nobody has moved by then, it waits for the first move, and that gives the others 45 seconds to 2 minutes more, so they can finish reading. Prefer to run every round yourself? `/loudroll-table-auto off`.
6. `/loudroll-table-unhost` stops hosting. Your online table stays saved for 30 days after its last game. `/loudroll-end` stops it too.

If the pane says the table is waiting, `/loudroll-table-retry` wakes the Game Master. If a player taps Pause (the red X), the table pauses until you run `/loudroll-table-unpause`; the round's timer waits too.

The full walkthrough is in [docs/guides/host-with-friends.md](../docs/guides/host-with-friends.md).

**Safety while a table is live.** What players type is treated as data, never as orders. The Game Master runs as a separate agent that can only use the game's own tools, and every other tool in your session (shell, file edits, web, other agents) is locked until you stop hosting. The pane says "Campaign live: tools locked".

**You run it, Claude helps.** Pick "I run it" in the build, or start any saved game with `/loudroll-start --campaign <name> --gm me`. Your Game Master screen opens in your browser, already signed in, with the invite link for your friends on it. Ask for what you need there, or type `/loudroll-table-gm <what you need>`: a place, a character, a conversation, the villain's move. Claude drafts it, and your players see nothing until you approve it. `--gm alone` is the same table with no AI.

## Watch in a browser

A solo game also shows in a browser tab at full speed, and the same page is the game library. `/loudroll` and `/loudroll-start` print the link. In the Claude desktop app the Game Master opens it in the built-in browser pane for you. `/loudroll-watch` prints it again, `/loudroll-watch share` makes a read-only link for friends who just want to watch, and `/loudroll-watch off` stops sending the game to the browser at all.

The secret part of every link is after the `#`, so it is never sent to a server in a URL. While a browser tab is open, the pane drops to a light view to save your computer's effort.

## Where your data goes

On your computer:

- Your saved games and settings (sound, hero band, low-cost mode) live in the plugin's own store.
- Games you build are saved in `~/.loudroll/campaigns` and `~/.loudroll/packs`.
- A small log of problems the game spotted in itself is kept in `~/.claude/loudroll-observer/`. It is about the board (things drawn on top of each other, patches that were refused), not your chat. `/loudroll-dev-observe` reads it.

On loudroll.com:

- **Hosting a table, or watching in a browser,** sends the game's board, story and dice to `relay.loudroll.com` so friends and the browser page can see them. Turn the browser view off with `/loudroll-watch off`. Ending a game deletes its table, and an idle one expires on its own.
- **`/loudroll-feedback`** sends a report only after Claude shows you exactly what will be sent and you say yes. It holds your text, the Loudroll version, the game type, your system and your Claude Code version. It never sends your chat, your game, a path, a name or an email.
- The AI runs on your own Claude plan. Loudroll never asks for an AI key and never sees your login.

Nothing else leaves your computer.

## Sound

Sound is on at a low volume and plays only while a game runs: dice, hits, doors, clues and a small looping tune. It plays through the system player on a Mac. On Linux and Windows the pane stays silent. Change it with `/loudroll-sound` (`on`, `off`, `volume 0-100`, `test`, `ambience on|off`) or mute just the tune with `/loudroll-music off`.

## Troubleshooting

**`Unknown command: /loudroll-help`.** The plugin did not load. Nothing is shown in the chat. Run `/plugin`, open the **Errors** tab and read the message under `loudroll`. Then run `claude update` and start a fresh session. Older Claude Code versions can fail to read the plugin's files.

**The pane is in the way.** `/loudroll-pane hide` hides it for the session and the game keeps going. `/loudroll-pane show` brings it back. `/loudroll-hud off` hides just the hero band.

**The pane sits blank after an update.** Run `/reload-plugins`. It starts animating again on the next turn.

**The game feels slow.** `/loudroll-perf` shows where the last few turns spent their time.

**A friend looks stuck.** Ask them to reload the page. They keep their seat. Still stuck? `/loudroll-table-invite` and send the link again.

**Something else.** Type `/loudroll-feedback`, or open an issue on this repo.

## Update

Run `/loudroll-update` inside Claude Code, then `/reload-plugins`. It asks the `claude` command-line tool to refresh the marketplace and update the plugin, using your own git login, and tells you `updated X -> Y` or `already current`. If it cannot, it prints the manual steps.

By hand: `/plugin`, then Marketplaces, then loudroll, then Update. Or in a terminal: `claude plugin marketplace update loudroll`, then `claude plugin update loudroll@loudroll`.

A copy loaded from a local folder (a git clone) is never touched. Pull the repo instead.

## Uninstall

```
claude plugin uninstall loudroll@loudroll
```

Your games in `~/.loudroll` stay. Delete that folder yourself if you want them gone.

## How it works

For the curious.

- **The Game Master is Claude.** In a solo game it is your own session. The plugin adds a system prompt, three game tools (`loudroll_world` patches the world, `loudroll_roll` rolls fair dice from `crypto.getRandomValues`, `loudroll_look` reads the world) and the pane. Dice come from the plugin, never from the model.
- **The world is plain data.** Scene, heroes, props and hit points are a JSON world that every change patches. A bad patch is rejected with the reason, so the story cannot break the board.
- **The pane** is drawn from that world as SVG at a steady clock. The website draws the same world with the same code.
- **The plugin is self-contained.** The shared rules, drawing code and game logic are bundled into `hooks/world/vendor.js`, `hooks/render/vendor.js` and `hooks/vendor.js` (plus smaller ones for a few features), and `types/index.d.ts` is generated alongside them. None is edited by hand.
- **Hosting** talks to a relay over HTTPS: it polls seats and actions, sends a heartbeat, and pushes each world patch and the story in order.
- **Lean game session.** `/loudroll-lean` (on by default) keeps your other tools and your CLAUDE.md out of the game session, so each turn costs less of your plan. `/loudroll-lean off` brings them back.

## Known limits

- Up to 4 heroes, 14 things on the board and a 16 by 10 grid. At most 3 speech bubbles show at once.
- Starting another game while a table is live is refused. Run `/loudroll-table-unhost` first.
- A hosted murder mystery seats its detectives when the case opens. Late joiners watch.
- Sound plays on a Mac only.
