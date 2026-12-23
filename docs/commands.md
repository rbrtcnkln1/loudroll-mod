# Loudroll commands

Type `/loudroll` in Claude Code. With nothing after it, it opens the **front door**: the pane shows the Loudroll start screen (the games you can start, your saved game, build your own, play with friends and the handful of commands worth knowing) and the chat prints the same next steps. The very first time you run it on a computer, a three-second pixel intro plays (the LOUDROLL logo drops in, a d20 tumbles and lands on a natural 20, Gnarl the goblin pops up and waves). After that the screen just idles with a small wave. Terminals without the pixel pane get a three-line text version of the intro, once.

Type `/loudroll-` and the slash menu lists every command below, each with its own one-line description. `/loudroll-help` prints the same list in the chat.

Install first: `claude plugin marketplace add rbrtcnkln1/loudroll-mod`, then `claude plugin install loudroll@loudroll`, then `/reload-plugins`.

## The naming rule

Every command is `/loudroll` or `/loudroll-<word>`.

- **Everyday verbs stay short:** `/loudroll-start`, `-resume`, `-end`, `-build`, `-help`, `-update`, `-feedback`, `-x`, `-character`.
- **A command that only makes sense inside one game or mode carries that game as its prefix:** `/loudroll-mystery-accuse`, `/loudroll-tuckaway-visit`, `/loudroll-lamplight-goodnight`. Playing with friends is the `table` prefix (`/loudroll-table-host`, `-invite`, `-kick`, `-round`...), because the table is the product word.
- **Starting a game is one command with the game as its first word:** `/loudroll-start mystery`, not a separate `/loudroll-mystery`. Type `/loudroll-start` alone for the picker.
- **Settings are separate short commands** (`/loudroll-music`, `-sound`, `-pane`, `-hud`, `-lean`) rather than one `/loudroll-settings NAME on|off`. Reason: each shows in the slash menu with its own description and argument hint, and "music off" is the one thing a player wants in the middle of a game; a settings umbrella would hide them behind a second word.
- **No aliases, no old names.** Nobody else had installed Loudroll when this changed (0.8.0), so the old names were deleted rather than kept. A test (`mod/hooks/commands.test.tsx`) fails if any command lacks the `loudroll` prefix, if a game-specific command lacks its game prefix, or if a retired name comes back.

## What changed in 0.8.0 (the audit)

Every command that existed in 0.7.0, what it did, and where it went.

| 0.7.0 | What it did | 0.8.0 | Why |
|---|---|---|---|
| `/tabletop <word>` | The old catch-all; every `/loudroll-*` was an alias of it | **deleted** | The retired product name. `/loudroll` is the front door now. |
| *(bare `/loudroll` did not exist)* | Typing it said "unknown command" | `/loudroll` | The front door. |
| `/loudroll-start [title]` | Started an adventure (or a pack/campaign/mode by flag) | `/loudroll-start <game> [title]` | One launcher with a game picker; `--mode` is gone. |
| `/loudroll-bedtime` | Started Lamplight | `/loudroll-start lamplight` | Merged into the launcher. |
| `/loudroll-mystery` | Started a murder mystery | `/loudroll-start mystery` | Merged into the launcher. |
| `/loudroll-tuckaway` | Started Tuckaway | `/loudroll-start tuckaway` | Merged into the launcher. |
| *(`--pack cozy-village`, `--pack haunted-house`)* | Shelf games, only by flag | `/loudroll-start cozy-village`, `/loudroll-start haunted-house` | They are games; they get a name. `--pack <file.json>` and `--campaign <name>` stay for your own. |
| `/loudroll-resume` | Resumed the saved game | `/loudroll-resume` | Unchanged. |
| `/loudroll-end` | Saved and showed the home screen | `/loudroll-end` | Unchanged; it lands on the same screen as `/loudroll`. |
| *(no X-card in the mod)* | Players tapped the X-card on the web; the host had no command | `/loudroll-x` | The host's own X-card: instant, no questions. |
| `/loudroll-character` | Drew your hero | `/loudroll-character` | Unchanged. |
| `/loudroll-game-build` | Guided game build | `/loudroll-build` | The everyday verb. |
| `/loudroll-create` | Made a shareable game pack from a few questions | `/loudroll-build-pack` | Kept, renamed under `build`: it writes a different file (a pack, for the web `/create` page and sharing) than `/loudroll-build` (a campaign you play and host). Not a duplicate of the output, only of the question. |
| `/loudroll-keep` | Saved invented places into a pack | `/loudroll-build-keep` | Belongs to `build-pack`, not to any one game. |
| `/loudroll-host` `-invite` `-admit` `-kick` `-round` `-drop` `-unpause` `-retry` `-world` `-unhost` | Playing with friends | `/loudroll-table-host` `-invite` `-admit` `-kick` `-round` `-drop` `-unpause` `-retry` `-world` `-unhost` (+ `-handoff` `-take`, new in 0.10) | One group word. `world` is sent to the Game Master with every round at a table, so it lives here. |
| `/loudroll-accuse` `-suspect` `-notes` | Murder mystery | `/loudroll-mystery-accuse` `-suspect` `-notes` | Game prefix. |
| `/loudroll-gazette` `-residents` `-visit` `-consent` `-moveout` `-newday` | Tuckaway | `/loudroll-tuckaway-gazette` `-residents` `-visit` `-consent` `-moveout` `-newday` | Game prefix. `consent` is Tuckaway's (a resident based on a real person), not the table's. |
| `/loudroll-goodnight` | Bedtime wind-down, and Tuckaway lights-out | `/loudroll-lamplight-goodnight`, `/loudroll-tuckaway-goodnight` | One verb that meant two things is two commands. |
| `/loudroll-turns` | Set the bedtime timer | `/loudroll-lamplight-turns` | Game prefix (it only works on a bedtime story). |
| `/loudroll-pane` `-hud` `-sound` `-music` `-lean` | Settings | unchanged | See the naming rule. |
| `/loudroll-observe` | The playtest observer | `/loudroll-dev-observe` | Not for players. The `dev` prefix keeps it out of the way. |
| `/loudroll-feedback` `-update` `-help` | Help and updates | unchanged | Everyday. |

Nothing else was removed: there was no `/loudroll-gm`, `/loudroll-x` or other stray command in the mod (the web player has its own X-card button), so the retired list is the table above.

## Start here

### `/loudroll`
Opens the front door. It also puts the same start screen in a browser (the game library, with a button for each game, a saved game to pick back up and a box to build your own): the chat prints the link, and in the Claude desktop app the Game Master opens it in the built-in browser pane once. A click there starts the game, exactly as if you had typed the command. The pane shows the start screen: what you played last (a short recap), your saved game, the games to start, build your own, play with friends, and the few commands worth knowing. The chat prints the same next steps, instantly (no model call). The first time ever on a computer, the pane plays a short pixel intro (about 3.6 seconds) before settling; later runs go straight to the screen with a small idle wave. If a game is already running, the game stays on screen and the chat says how to get back (`/loudroll-end`).
Use it when you open Claude Code and do not know what to type.
Example: `/loudroll`

## Play

### `/loudroll-start <game> [title]`
Starts a game; the Game Master takes over, the pixel world opens above your prompt. Name the game first: `adventure`, `lamplight` (a gentle bedtime story, `--sleep N` sets its length), `mystery` (`--case hollowmere|kettle`, `--difficulty cozy|classic`), `tuckaway` (an island name), `cozy-village` or `haunted-house`. A title can follow the game. With no game, or one it does not know, it shows the picker and the start screen. Your own: `--pack <file.json>` plays a game file, `--campaign <name>` plays a game you built with `/loudroll-build`.
Use it to begin a game. After one is saved, `/loudroll-resume` brings it back.
Example: `/loudroll-start adventure The Cheese Heist`

### `/loudroll-resume [game]`
Picks a saved game back up where you left it, in the same mode. Every game keeps its own save (a slot per game, up to 10; the oldest is removed with a warning when an 11th is made), so you can try one game, leave, try another and come back. With no name it resumes the game you played last; with a name (the id shown on the start screen, the title, or any unique part of it) it resumes that one. If a game is running, naming another one switches to it, and the running one stays saved. Not while a table is live (`/loudroll-table-unhost` first).
Use it after `/loudroll-end` or a new Claude Code session.
Example: `/loudroll-resume the-cheese-heist`

### `/loudroll-end`
**The leave action.** Instant (no model turn): saves the game in its own slot, stops its music, stops hosting the table, and takes you to the Loudroll start screen in the pane (the same one `/loudroll` opens), which lists every saved game with its last scene and when you played it, each with its resume command, next to the games you can start new. The Game Master steps down. When a story ends (Lamplight asleep, a mystery solved) the Game Master offers this command, and every game start mentions it. #531 considered a separate `/loudroll-home`; it is not added, because the naming rule has no aliases and `-end` is already the everyday verb that lands on the start screen. The browser page's Home button uses the same start-screen model (`homeModel` in `mod/hooks/home.ts`).
Use it when you are done for now, or to pick another game.
Example: `/loudroll-end`

### `/loudroll-x`
The X-card. Pauses the scene right now, with no questions and nothing to explain: the Game Master fades the scene out, changes the subject and asks how you want to go on. At a hosted table it also pauses the table for everyone (players see the pause) until you run `/loudroll-table-unpause`. Players at a table have their own X-card button on the page; this is the host's, from the keyboard. Every game's Game Master prompt and the in-game hint point at it.
Use it the moment anything feels wrong. It is always safe to use.
Example: `/loudroll-x`

### `/loudroll-watch [share|revoke|off|on]`
Opens your game in a browser at full speed. A solo game does this by itself when it starts (`/loudroll` and `/loudroll-start` do it too, with the game library on the page): the link is printed under the start message, and in the Claude desktop app the Game Master opens it in the built-in browser pane (once per game, never holding up the turn). Run this to print and copy the link again or to open it again. While a browser tab is open the pane above your prompt drops to a light view (hero details, tips and the link) to save your computer's effort; close the tab and the full pane comes back.
`off` stops sending the game to the browser view at all (nothing from the game leaves your computer) and deletes its table; `on` turns it back on. Ending the game with `/loudroll-end` deletes the table too, and the next game gets a fresh link. With no relay reachable the game just runs in the pane.
The link is a secret: anyone who has it can watch your game (read-only). Its secret part is after the `#`, so it is never sent to a server in a URL.
Testers and developers: set the environment variable `LOUDROLL_RELAY_URL` (for example `http://localhost:8787` for `wrangler dev` of the relay, or a staging relay) before starting Claude Code and the solo browser view uses that relay instead of production; the link then carries `?relay=<url>` (not secret) and keeps the viewer secret in the `#`. Unset means production (`https://relay.loudroll.com`). The value must be `https://`, or `http://` for localhost; anything else turns the browser view off rather than falling back to production. It is read when a new table is made, so set it before `/loudroll-start`. `/loudroll-table-host [relayUrl]` already takes its own relay.
`share` makes a **spectator link** (loudroll#23) for friends who only want to watch: read-only, its own seat on the relay, secret in the `#` only. They see the board, the story and the dice, never a player's private clue or note, they cannot click (not even the library), they are not a player and never count toward the free games. At most 8 links and 12 open viewers per table; `revoke` ends every link at once. It also works while you host a table (the host makes it). The browser page has the same "Share spectator link" button. When a game ends the page shows a **recap card** (who, where, key moments, dice highlights) that can be saved as an image; it holds no links, codes or private notes.
Example: `/loudroll-watch`
Example: `/loudroll-watch share`

### `/loudroll-character [description]`
Describes your hero in your own words. Claude draws them on the board and tells you if something cannot be drawn yet. With no description it shows your current hero.
Use it before or during a game to change who you play.
Example: `/loudroll-character a tall fox in a green cloak with a lantern`

## Build your own game

### `/loudroll-build [your story]`
Builds your own game with Claude. You tell it your story in your own words, answer a few picks (for the first place, up to two of them show three drawn pictures to choose from), and Claude writes the game and shows you a plain outline. At the end it can start the game, with friends in one step.
The pane follows the whole build, not only the finished draft: a strip (Kind, Table, Story, Cast, Places, Review, Save) ticks as each answer lands, the picture changes at once (the kind sets the mood, the story's setting picks the art kit, each character stands in the scene as it is written, the places show as a strip), a one-line help says what the step does, what is recommended and what comes next, and while Claude drafts Gnarl the goblin sketches with a running clock so a long wait never looks frozen. It draws only from calls the build already makes (no extra model call). The state is a pure model (`packages/campaign/src/buildprogress.ts`) the browser page can read later.
Use it for the easiest way to a custom game. Give a saved game's name to change it.
Example: `/loudroll-build a lighthouse keeper's cat saves the village from a sea witch`

### `/loudroll-build-pack [pitch]`
Makes your own game from a few questions. Claude writes it, checks it, shows you a preview and plays it with test players. The game is saved to `~/.loudroll/packs`.
Use it when you want a game you can share as a file.
Example: `/loudroll-build-pack a spooky lighthouse with a talking seagull`

### `/loudroll-build-keep [ids | all]`
Saves the places and characters the Game Master invented in this game into your own game, so they are there next time.
Use it after a game made with `/loudroll-build-pack` when you liked what showed up.
Example: `/loudroll-build-keep all`

## Play with friends

The `table` commands. Start a game, then `/loudroll-table-host`.

### `/loudroll-table-host [relay URL] [--fallback]`
Opens your table to friends. The invite link is copied and shown in the pane. By default it uses the public relay at `https://relay.loudroll.com`.
Use it after you start a game. While a table is live only the game tools run, so a player's text cannot make Claude do anything else.
Example: `/loudroll-table-host`

### `/loudroll-table-invite`
Copies the invite link again.
Use it when you lost the link or need to send it to someone new.
Example: `/loudroll-table-invite`

### `/loudroll-table-admit <name>`
Lets a waiting player join your table. A name, a unique start of a name, or a seat number works.
Use it when someone opens your link and asks to join.
Example: `/loudroll-table-admit Ana`

### `/loudroll-table-kick <name>`
Removes a player, or turns down a request to join.
Use it when someone should not be at the table.
Example: `/loudroll-table-kick Ana`

### `/loudroll-table-round [seconds | now]`
Opens a round (60 seconds by default), or closes the open one so the Game Master plays it out. On a round nobody acted in, it only reminds you; `now` forces it.
Use it to move the game along when everyone has said what they do.
Example: `/loudroll-table-round 90`

### `/loudroll-table-drop <name>`
Throws away a player's queued move before the round runs.
Use it when a move came in by mistake or should not count.
Example: `/loudroll-table-drop Ana`

### `/loudroll-table-unpause`
Resumes the table after a player tapped the X-card. The Game Master has already steered away; this lets play go on.
Use it when the table has talked and is ready.
Example: `/loudroll-table-unpause`

### `/loudroll-table-retry`
Wakes the Game Master again if it stopped mid-round. This session never takes over the Game Master's job.
Use it when the pane says the table is waiting.
Example: `/loudroll-table-retry`

### `/loudroll-table-world <description>`
Tells the Game Master what your world is like: the place, the mood, the people, the props (up to 600 characters). It is saved with the game and sent to the Game Master with every round, so it keeps to it even after a long session. Bare, it shows what the Game Master has been told.
Use it before or while you host. While a table is live you cannot ask the Game Master for things in this chat, so this is how you change the world.
Example: `/loudroll-table-world A floating night market on a sleeping whale: lantern stalls, rope bridges, vendors selling bottled weather.`

### `/loudroll-table-handoff [cancel]`
Passes hosting to a player who runs Claude Code (loudroll#23). It pauses the table, then prints a one-time code line (`/loudroll-table-take <tableId>.<code>`) to send them privately, plus a read-only link so you can keep watching. The code lasts 15 minutes, works once and burns after three wrong tries. When they take over, your host token stops working at once; the players keep their seats. Refused while a round is open (resolve it first), for a murder mystery (the sealed case lives only in the host's session) and for a table that belongs to an account. `cancel` withdraws the offer.
Use it when the person with the best seat for the Game Master changes mid-night.
Example: `/loudroll-table-handoff`

### `/loudroll-table-take <tableId>.<code> [relay URL]`
Becomes the host of a table another host handed over. Your session gets a NEW host token (the old one dies), the board and the story so far (from the relay, public data only), a fresh invite link and a new Game Master agent. Your world description (`/loudroll-table-world`) does not travel; set it again. The table stays paused until you run `/loudroll-table-unpause`.
Example: `/loudroll-table-take a1b2c3d4e5f60718293a4b5c.Zr3k...`

### `/loudroll-table-unhost`
Stops hosting and unlocks your other tools. The game stays saved.
Use it when friends have gone home but you want to keep playing alone.
Example: `/loudroll-table-unhost`

## Murder mystery

Start it with `/loudroll-start mystery`.

### `/loudroll-mystery-accuse <who> [with <weapon>] [because <motive>]`
Names the killer. The weapon and motive earn a better grade.
Use it when you are sure. You can also just say it in the chat.
Example: `/loudroll-mystery-accuse Mrs Finch with the candlestick because of the will`

### `/loudroll-mystery-suspect <who> high|low|clear`
Marks how much you suspect someone, shown on the pane's suspects bar.
Use it to keep track as the clues come in.
Example: `/loudroll-mystery-suspect Mrs Finch high`

### `/loudroll-mystery-notes`
Shows your notebook: the suspects, the clues you found and how many accusations you have left.
Use it when you lose the thread.
Example: `/loudroll-mystery-notes`

## Tuckaway

Start it with `/loudroll-start tuckaway`.

### `/loudroll-tuckaway-gazette`
Shows the island's Morning Gazette: what happened overnight and who needs help.
Use it at the start of a day.
Example: `/loudroll-tuckaway-gazette`

### `/loudroll-tuckaway-residents`
Lists who lives on the island, their moods and their friendships.
Use it to pick whom to visit or help.
Example: `/loudroll-tuckaway-residents`

### `/loudroll-tuckaway-visit <name>`
Drops in on a resident at home.
Use it to spend time with a neighbour.
Example: `/loudroll-tuckaway-visit Wren`

### `/loudroll-tuckaway-consent <name>`
Confirms that the real person a resident is based on agreed. A resident based on a real person waits until you do.
Use it only when that person really said yes.
Example: `/loudroll-tuckaway-consent Grandpa Joe`

### `/loudroll-tuckaway-moveout <name>`
Moves a resident off the island.
Use it when a resident should not be there any more.
Example: `/loudroll-tuckaway-moveout Wren`

### `/loudroll-tuckaway-newday`
Starts the next island day now. Normally a new real day starts it.
Use it when you want to keep playing today.
Example: `/loudroll-tuckaway-newday`

### `/loudroll-tuckaway-goodnight`
Ends the island day: lights out, and someone dreams. The next day starts tomorrow (or with `/loudroll-tuckaway-newday`).
Use it when the day's helping is done.
Example: `/loudroll-tuckaway-goodnight`

## Lamplight

Start it with `/loudroll-start lamplight`. A gentle bedtime story: no fights, no dice, short soothing turns, and after about 12 story turns (or `--sleep N`) it winds down and the pane fades to night.

### `/loudroll-lamplight-goodnight`
Winds the story down now: the Game Master writes a closing and the pane fades to night.
Use it when it is time for sleep before the story would end by itself.
Example: `/loudroll-lamplight-goodnight`

### `/loudroll-lamplight-turns <N>`
Sets the bedtime story timer by hand (0-200 turns).
Use it to make a bedtime story wind down sooner or later.
Example: `/loudroll-lamplight-turns 3`

## Settings

### `/loudroll-pane [show|hide]`
Shows or hides the pixel world above your prompt. With no word it flips. `hide` keeps it hidden for the rest of the session, even when you start or resume a game, until you say `show`. The game keeps going either way. It answers at once; no model call.
Use it if the pane is in your way, or to bring it back.
Example: `/loudroll-pane hide`

### `/loudroll-hud [on|off]`
Shows or hides the hero details band above your prompt (on by default while a game runs).
Use it if the band is in the way.
Example: `/loudroll-hud off`

### `/loudroll-sound [on|off|volume 0-100|test|ambience on|off]`
Turns game sound on or off, sets the volume, switches the ambience, or plays a sample. It is on at a low volume by default and plays only while a game is running: dice, hits, doors, clues, the goodnight chime, and a small looping tune that follows the scene. The first time it plays, one line tells you how to mute it. Your choice is remembered on this computer. `test` plays a short sample (the one time sound plays outside a game); `on` after a volume of 0 brings the default volume back.
The pane plays sound through the system player, so it works in Claude Code on a Mac; on Linux and Windows it stays silent (the game table on loudroll.com has its own sound control).
**Ambience** (#37): a quiet looping bed under the music that follows the place: rain, wind, crowd murmur, fire crackle, waves, cave drips, neon hum, ship hum, forest birds, a spooky drone, bubbling water. It is picked from the words of the place (its name, the words a generated place was drawn from, the recipe, light) and the weather, at most two layers at once, and it crossfades when the place changes (the old bed plays out for 1.5 s under the new one). It stops with the game, `/loudroll-end`, a hop to another game and the end of the session. `/loudroll-sound ambience off` mutes just the bed (music and effects stay); `ambience on` brings it back and wakes sound if it was off. The ambience follows the sound switch and volume, and does not follow `/loudroll-music` (nature sounds are not music). It is a sub-word of `/loudroll-sound` rather than a new `/loudroll-ambience` command because nobody asks for it mid-game the way they ask for music off, so it does not earn a slash-menu entry of its own (naming rule above). The web table plays the same beds with its existing sound control.
Example: `/loudroll-sound volume 20`

### `/loudroll-music [on|off]`
Turns just the looping tune on or off; sound effects (dice, hits, doors) are left as they are. `on` also switches game sound on if it was off. Your choice is remembered on this computer. It answers at once; no model call.
Example: `/loudroll-music off`

### `/loudroll-lean [on|off]`
Turns the low-cost game session on or off. On (the default), other tools wait behind a search and your CLAUDE.md is left out during a game, so each turn costs less.
Use `off` if you want Claude to use its other tools in the middle of a game.
Example: `/loudroll-lean off`

## Playtesters

### `/loudroll-perf [turns | clear]`
Shows where the last few turns spent their time (5 by default, up to 20). For each turn: when your message was sent, how long the mod's own steps took before the turn started, each Loudroll tool call (world, roll, look...) with its time, any call the game refused and whether it was tried again, and when the turn ended; then the totals (hooks, tools, and "model + waiting", which is everything the mod cannot see, mostly Claude thinking and writing) and the median of the finished turns. A step over 2 seconds, a refused call, or a wait over 30 seconds gets a `!!` row, so one long hold stands out. It answers at once from memory; no model call and no network. It records only times and tool names, never what you typed, and keeps the last 20 turns in the plugin's state so a reload does not lose them. `clear` forgets them.
Use it when a game feels slow and you want to know which step it was.
Example: `/loudroll-perf 10`

### `/loudroll-dev-observe [clear|off|on]`
Shows the problems the game spotted in itself (the playtest observer), newest five. `clear` empties the list, `off` and `on` pause and resume the checks.
Use it if you are playtesting and want to report what went wrong.
Example: `/loudroll-dev-observe`

## Help and updates

### `/loudroll-feedback [what you want to say]`
Tells the Loudroll team about a bug or an idea. Claude asks which it is, helps you word it in a sentence or two, then shows you exactly what will be sent: your text, the Loudroll version, the game mode, your system and Claude Code version. Nothing leaves your computer until you pick "Send it". It never sends your chat, your game or any file, and it keeps no email or name, so nobody can reply. It does not work while friends are connected to your table (run `/loudroll-table-unhost` first). No Claude Code? Use loudroll.com/feedback.
Use it any time something breaks or you wish the game did something else.
Example: `/loudroll-feedback the pane goes blank when I resume a saved game`

### `/loudroll-update`
Updates Loudroll to the newest version, if there is one. It works from whichever repo you installed from: it has the `claude` CLI refresh the loudroll marketplace and update the plugin (`claude plugin marketplace update loudroll`, then `claude plugin update loudroll@loudroll`) with your own git credentials, reads the installed version back with `claude plugin list --json`, and says either `updated X -> Y` (run `/reload-plugins`) or `already current`. Those four `claude` commands are all it ever runs. A quick check of the public GitHub manifest can skip them when you are already current. If `claude` is missing or older than 2.1.293, or the update fails, it prints the manual steps (`/plugin` > Marketplaces > loudroll > Update). A copy loaded from a local folder (a git clone) is never touched: pull the repo instead.
Use it now and then, or when a friend mentions a new command you do not see.
Example: `/loudroll-update`

### `/loudroll-help`
Lists every Loudroll command with what it does.
Use it any time you cannot remember a name.
Example: `/loudroll-help`

