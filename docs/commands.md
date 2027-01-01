# Loudroll commands

Type `/loudroll` in Claude Code. With nothing after it, it opens the **front door**: the pane shows the Loudroll start screen (the games you can start, your saved game, build your own, play with friends and the handful of commands worth knowing) and the chat prints the same next steps. The very first time you run it on a computer, a short pixel intro plays (the LOUDROLL logo drops in, a d20 tumbles and lands on a natural 20, Gnarl the goblin pops up and waves). After that the screen just idles with a small wave. Terminals without the pixel pane get a short text version of the intro, once.

Type `/loudroll-` and the slash menu lists every command below, each with its own one-line description. `/loudroll-help` prints the same list in the chat.

Install first: `claude plugin marketplace add rbrtcnkln1/loudroll-mod`, then `claude plugin install loudroll@loudroll`, then `/reload-plugins`.

## The naming rule

Every command is `/loudroll` or `/loudroll-<word>`.

- **Everyday verbs are short:** `/loudroll-start`, `-resume`, `-end`, `-build`, `-help`, `-update`, `-feedback`, `-x`, `-character`.
- **A command that only makes sense in one game carries that game's name:** `/loudroll-mystery-accuse`, `/loudroll-tuckaway-visit`, `/loudroll-lamplight-goodnight`. Playing with friends uses `table`: `/loudroll-table-host`, `-invite`, `-kick`, `-round` and so on.
- **Starting a game is one command with the game as its first word:** `/loudroll-start mystery`. Type `/loudroll-start` alone for the picker.
- **Settings are separate short commands** (`/loudroll-music`, `-sound`, `-pane`, `-hud`, `-lean`), so "music off" is one short word in the middle of a game.
- **No aliases.** Each command has exactly one name.

## Start here

### `/loudroll`
Opens the front door. It also puts the same start screen in a browser (the game library, with a button for each game, a saved game to pick back up and a box to build your own): the chat prints the link, and in the Claude desktop app the Game Master opens it in the built-in browser pane once. A click there starts the game, exactly as if you had typed the command. The pane shows the start screen: what you played last (a short recap), your saved game, the games to start, build your own, play with friends, and the few commands worth knowing. The chat prints the same next steps, instantly (no model call). The first time ever on a computer, the pane plays a short pixel intro before settling; later runs go straight to the screen with a small idle wave. If a game is already running, the game stays on screen and the chat says how to get back (`/loudroll-end`).
Use it when you open Claude Code and do not know what to type.
Example: `/loudroll`

## Play

### `/loudroll-start <game> [title]`
Starts a game; the Game Master takes over, the pixel world opens above your prompt. Name the game first: `adventure`, `lamplight` (a gentle bedtime story, `--sleep N` sets its length), `mystery` (`--case hollowmere|kettle`, `--difficulty cozy|classic`), `tuckaway` (an island name), `cozy-village` or `haunted-house`. A title can follow the game. With no game, or one it does not know, it shows the picker and the start screen. Your own: `--pack <file.json>` plays a game file, `--campaign <name>` plays a game you built with `/loudroll-build`; who runs it was picked in the build, and `--gm claude`, `--gm me` (you, with Claude helping) or `--gm alone` (you, no AI) changes that for this start.
Use it to begin a game. After one is saved, `/loudroll-resume` brings it back.
Example: `/loudroll-start adventure The Cheese Heist`

### `/loudroll-resume [game]`
Picks a saved game back up where you left it, in the same mode. Every game keeps its own save (a slot per game, up to 10; the oldest is removed with a warning when an 11th is made), so you can try one game, leave, try another and come back. With no name it resumes the game you played last; with a name (the id shown on the start screen, the title, or any unique part of it) it resumes that one. If a game is running, naming another one switches to it, and the running one stays saved. Not while a table is live (`/loudroll-table-unhost` first).
Use it after `/loudroll-end` or a new Claude Code session.
Example: `/loudroll-resume the-cheese-heist`

### `/loudroll-end`
**The way to finish.** With friends at the table, moves that are in still count: the round closes, Claude tells what comes of them, brings the goal to a result and ends the evening in that same answer, so it takes one normal round and then ends by itself. With no move waiting, Claude writes the last words at once. `/loudroll-end now` (or a second `/loudroll-end`) ends without waiting. In a game of your own it is instant (no model turn). Every way saves the game in its own slot, stops its music, stops hosting the table, and takes you to the Loudroll start screen in the pane (the same one `/loudroll` opens), which lists every saved game with its last scene and when you played it, each with its resume command, next to the games you can start new. The Game Master steps down. When a story ends (Lamplight asleep, a mystery solved) the Game Master offers this command, and every game start mentions it. The browser page's Home button goes to the same start screen.
Use it when you are done for now, or to pick another game.
Example: `/loudroll-end`, `/loudroll-end now`

### `/loudroll-last`
With friends: one more round, then the end. Every phone says "Last round" beside the clock, so everybody can make it count, and when the round has been told the game ends by itself. Between two rounds it means the next one. `/loudroll-last off` takes it back. The same button is in the Menu of the host's own page.
Use it when you know it is getting late; `/loudroll-end` is enough when you just want to stop.
Example: `/loudroll-last`

### `/loudroll-x`
Pause (the red X, the safety tool many tables call the X-card). Pauses the scene right now, with no questions and nothing to explain: the Game Master fades the scene out, changes the subject and asks how you want to go on. At a hosted table it also pauses the table for everyone (players see the pause) until you run `/loudroll-table-unpause`. Players at a table have their own Pause button (red X) on the page; this is the host's, from the keyboard. Every game's Game Master prompt and the in-game hint point at it.
Use it the moment anything feels wrong. It is always safe to use.
Example: `/loudroll-x`

### `/loudroll-watch [share|revoke|off|on]`
Opens your game in a browser at full speed. A solo game does this by itself when it starts (`/loudroll` and `/loudroll-start` do it too, with the game library on the page): the link is printed under the start message, and in the Claude desktop app the Game Master opens it in the built-in browser pane (once per game, never holding up the turn). Run this to print and copy the link again or to open it again. While a browser tab is open the pane above your prompt drops to a light view (hero details, tips and the link) to save your computer's effort; close the tab and the full pane comes back.
`off` stops sending the game to the browser view at all (nothing from the game leaves your computer) and deletes its table; `on` turns it back on. Ending the game with `/loudroll-end` deletes the table too, and the next game gets a fresh link. With no relay reachable the game just runs in the pane.
The link is a secret: anyone who has it can watch your game (read-only). Its secret part is after the `#`, so it is never sent to a server in a URL.
A creature or a thing the game has no body for shows as a card with its name, in every game: the name (or what the Game Master said about it) is what counts, so "Toad King" is a card and "Rat Catcher" is a person. A made-up name that says no creature ("Glimmerfang") keeps the body the Game Master picked. Claude, which is an AI, also draws what it invents (`draw` in the Claude app, `loudroll_draw` in Claude Code): the card goes up first and the drawing grows into its place. At a table hosted from Claude Code the Game Master does not draw and has no draw tool: once the story is out, the plugin asks Claude for the pictures of what came in as a card (creatures, items and made-up props), beside the game and on the same plan, so neither the story nor the next round waits. A creature has a request of its own, up to three things share one, and one story brings at most three requests: what the story names comes first, then what stands beside a hero, and the rest waits for the next story. In a solo game it does that for what the Game Master left as a card. A thing refused twice keeps its card until something else comes under its id, and so does everything when the Game Master is Haiku or does not say which model it is. A drawing comes in only through the draw tool; `drawing: "none"` on an entity takes one off. A character a player built or picked is never drawn over: the call is refused for it with one line, and every screen ignores a drawing that arrives anyway; only a hero that shows as a name card or cut-out may be drawn. A drawing that was being made when somebody paused is dropped. A turn takes at most 6 draw calls and a table 40 an hour. The server's `DRAW_ANYTHING` switch (on) rules hosted tables and solo games alike: the relay says it with every answer, so switching it off takes effect with the next push. A solo game hears it through its browser view, so with `/loudroll-watch off` there is no drawing; `LOUDROLL_DRAW_ANYTHING=1` in the environment still switches it on for testers and developers. Where Claude draws, it is a soft glow with its name until the drawing is there, and the card only when none has come after 25 seconds; the terminal says `(*) Mire Crane, still being drawn`.

Testers and developers: set the environment variable `LOUDROLL_RELAY_URL` (for example `http://localhost:8787` for `wrangler dev` of the relay, or a staging relay) before starting Claude Code and the solo browser view uses that relay instead of production; the link then carries `?relay=<url>` (not secret) and keeps the viewer secret in the `#`. Unset means production (`https://relay.loudroll.com`). The value must be `https://`, or `http://` for localhost; anything else turns the browser view off rather than falling back to production. It is read when a new table is made, so set it before `/loudroll-start`. `/loudroll-table-host [relayUrl]` already takes its own relay.
`share` makes a **spectator link** for friends who only want to watch: read-only, its own seat on the relay, secret in the `#` only. They see the board, the story and the dice, never a player's private clue or note, they cannot click (not even the library), they are not a player and never count toward the free games. At most 8 links and 12 open viewers per table; `revoke` ends every link at once. It also works while you host a table (the host makes it). The browser page has the same "Share spectator link" button. When a game ends the page shows a **recap card** (who, where, key moments, dice highlights) that can be saved as an image; it holds no links, codes or private notes.
Example: `/loudroll-watch`
Example: `/loudroll-watch share`

### `/loudroll-character [description]`
Describes your hero in your own words. Claude draws them on the board and tells you if something cannot be drawn yet. With no description it shows your current hero.
Use it before or during a game to change who you play.
Example: `/loudroll-character a tall fox in a green cloak with a lantern`

## Build your own game

### `/loudroll-build [your story]`
Builds your own game with Claude. You tell it your story in your own words, answer a few picks (for the first place, up to two of them show three drawn pictures to choose from), and Claude writes the game and shows you a plain outline. At the end it can start the game, with friends in one step.
The pane follows the whole build, not only the finished draft: a strip (Kind, Table, Story, Cast, Places, Review, Save) ticks as each answer lands, the picture changes at once (the kind sets the mood, the story's setting picks the art kit, each character stands in the scene as it is written, the places show as a strip), a one-line help says what the step does, what is recommended and what comes next, and while Claude drafts Gnarl the goblin sketches with a running clock so a long wait never looks frozen. It draws only from calls the build already makes (no extra model call).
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

### `/loudroll-table-gm [what you need]`
For a game **you** run ("I run it, Claude helps"). Say what you need and Claude drafts it: a place, a character, a conversation, the villain's move. The drafts show on your Game Master screen and in the pane; your players see nothing until you approve one.
`link` opens your Game Master screen again (a new one-time link; the old screen is signed out). It also opens a table again that had closed. `approve <n>`, `approve <n> later`, `edit <n> <new text>` and `reject <n>` deal with a draft from here. `stop` ends Claude's help; `help` turns it on, also for a game you started without AI. After a restart, plain `/loudroll-table-gm` picks your last table up again.
Example: `/loudroll-table-gm a new place under the bridge`

### `/loudroll-table-invite`
Copies the invite link again.
Use it when you lost the link or need to send it to someone new.
Example: `/loudroll-table-invite`

### `/loudroll-table-hero [name | off]`
Play your hero: opens your own hero in your browser, already seated, with no name or hero to choose. You play there like your friends do, and the rounds wait for you. Claude, an AI, keeps telling the story and stops playing your hero. Your seat does not count as one of your friends' seats.
Use it after `/loudroll-table-host`, and again if you closed the page or want to move to another device. The link works once, for 10 minutes, and is only for you. If no browser can be opened from where you are, it is in the pane and copied. Until you use it, Claude plays your hero. A name picks the hero of that name; you only need one when you have no hero yet, your hero was never named, a friend already has that name, or the one offered is not yours. `off` gives your hero back to the Game Master: your page says so, the name is free, nobody is removed or banned, and the command without `off` brings you back. Friends are kept off your hero's name once you have played it, or when it is named like your saved character; a hero only guessed to be yours is held for nobody. The first time, your page asks you to tick that you are 18 or older, as your friends do. If a table was handed to you, you keep the seat you already had and are not offered a second hero.
Example: `/loudroll-table-hero`

### `/loudroll-table-whose <hero> = <player>`
Puts it right when a friend has somebody else's hero. If that friend already had a hero, the two change places. Everybody's screen shows it at once, and it stays that way.
Use it when somebody says "that is not my hero". Normally Claude says whose a hero is when it brings it in. In the Claude app, just say it: "the wizard is Ana's".
Example: `/loudroll-table-whose Mira = Ana`

### `/loudroll-table-admit <name>`
Lets a waiting player join your table. A name, a unique start of a name, or a seat number works.
Use it when someone opens your link and asks to join.
Example: `/loudroll-table-admit Ana`

### `/loudroll-table-kick <name>`
Removes a player, or turns down a request to join.
Use it when someone should not be at the table.
Example: `/loudroll-table-kick Ana`

### `/loudroll-table-round [seconds | now]`
Opens a round, or closes the open one so the Game Master plays it out. The first one starts the table: after it, rounds open and play by themselves (see `/loudroll-table-auto`), and `seconds` sets how long a round waits for a slow friend (120 by default with auto rounds, 60 without). On a round nobody acted in, it only reminds you; `now` forces it.
Use it to start the game, or to play a round now without someone who is slow.
Example: `/loudroll-table-round 90`

### `/loudroll-table-auto [on | off]`
Turns automatic rounds on or off (on by default; no word flips it). With them on, a round plays as soon as every friend who is still connected has acted or tapped Ready, and the next one opens when the Game Master has answered. A slow friend gets the round's wait (you get one line naming them after 30 seconds), and a phone that is gone does not hold the table. No Game Master turn ever runs without a new move, and the table waits, saying why, while you are typing, while your chat is busy with something else, or while your plan is at its usage limit. A pause always wins: the round's timer stops with it, and after Resume the round has the time it had left, never less than 20 seconds.
Use it when you would rather open and play every round yourself, or to switch the flow back on.
Example: `/loudroll-table-auto off`

### `/loudroll-table-drop <name>`
Throws away a player's queued move before the round runs.
Use it when a move came in by mistake or should not count.
Example: `/loudroll-table-drop Ana`

### `/loudroll-table-undraw <name>`
Takes Claude's drawing off a creature or a thing (a prop, an item, something in the bag), on every screen at once. It stays, with its name card, and Claude does not draw it again. It runs without the Game Master, so it also works while the table is paused, and after drawing was switched off for everyone. With no name it lists what is drawn.
Use it when a drawing is wrong, or somebody does not want to see it.
Example: `/loudroll-table-undraw toad`

### `/loudroll-table-unpause`
Resumes a paused table (a player tapped Pause, the red X, or you did). The Game Master has already steered away; this lets play go on, and an open round's timer picks up where it stopped. It runs at once, even while the Game Master is still answering, and every phone resumes the moment it does.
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
Passes hosting to a player who runs Claude Code. It pauses the table, then prints a one-time code line (`/loudroll-table-take <tableId>.<code>`) to send them privately, plus a read-only link so you can keep watching. The code lasts 15 minutes, and works once. When they take over, your host token stops working at once; the players keep their seats. If you were playing your hero you stay on as one of the players, unless the table is full: then your hero goes back to the Game Master. Refused while a round is open (resolve it first), for a murder mystery (the sealed case lives only in the host's session) and for a table that belongs to an account. `cancel` withdraws the offer.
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
**Ambience:** a quiet looping bed under the music that follows the place: rain, wind, crowd murmur, fire crackle, waves, cave drips, neon hum, ship hum, forest birds, a spooky drone, bubbling water. It is picked from the words of the place (its name, the words a generated place was drawn from, the recipe, light) and the weather, at most two layers at once, and it crossfades when the place changes (the old bed plays out for 1.5 s under the new one). It stops with the game, `/loudroll-end`, a hop to another game and the end of the session. `/loudroll-sound ambience off` mutes just the bed (music and effects stay); `ambience on` brings it back and wakes sound if it was off. The ambience follows the sound switch and volume, and does not follow `/loudroll-music` (nature sounds are not music). The web table plays the same beds with its existing sound control.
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

