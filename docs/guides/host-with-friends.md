# Host a game with friends

You run the game on your computer. Your friends just open a link.

## What your friends need

Only the invite link, on a phone or a laptop. Nothing to install. They open the link, pick or describe a hero, and ask to join. You let them in.

## What you need

Claude Code, a paid Claude plan, and Loudroll installed in it: in Claude Code type `/plugin install loudroll --marketplace rbrtcnkln1/loudroll-mod`, answer `y`, then `/reload-plugins`. New to Claude Code? Start at [Before you start](https://loudroll.com/docs#start). The Game Master runs on your own Claude plan.

Be the Game Master with Claude's help, or let Claude run the game. This guide is the second way. In Claude Code you choose: you are the Game Master and Claude helps while you play, or Claude is the Game Master. To run it yourself, type `/loudroll-build` and pick "I run it, Claude helps": your Game Master screen opens in your browser with the invite link on it ([the steps](https://loudroll.com/docs#host-you-claude)).

## Steps

1. Start a game: `/loudroll-start adventure` (or any game below).
2. Open your table: `/loudroll-table-host`. The invite link is copied and shown in the pane.
3. Send the link to your friends. Lost it? `/loudroll-table-invite` copies it again.
4. When a friend asks to join, let them in: `/loudroll-table-admit Ana` (a name, the start of a name, or a seat number).
5. When everyone is in, open the first round: `/loudroll-table-round`. From then on the game runs itself: each round plays as soon as every friend who is still connected has said what they do (or tapped Ready), and the next round opens when the Game Master has answered. You do not need to type anything.
6. Need to remove someone: `/loudroll-table-kick Ana`. Throw away a queued move: `/loudroll-table-drop Ana`.
7. Want to set the scene? `/loudroll-table-world A floating night market on a sleeping whale.`

While it runs:

- Someone slow? After 30 seconds you get one quiet line naming them. `/loudroll-table-round` plays the round now without them; otherwise it plays by itself after 2 minutes (`/loudroll-table-round 90` sets that wait).
- A phone that closed or lost its connection does not hold up the table.
- Want to run the rounds yourself? `/loudroll-table-auto off` (and `/loudroll-table-auto on` to go back).

While a table is live, only the game tools run, so a player's text cannot make Claude do anything else.

## What it costs you

Every Game Master answer runs on your own Claude plan, so the table never spends a turn nobody asked for:

- No answer without at least one new move. A round nobody acts in stays open and costs nothing.
- The table waits, and tells you why in one line, while you are typing in Claude Code, while you have asked Claude for something else in the same chat, or when your plan has hit its usage limit. It carries on by itself afterwards.
- An X-card or a pause stops everything until you run `/loudroll-table-unpause`, which takes effect for everyone at once.
- The Game Master's answer goes to the phones only. It does not start a turn in your chat; you see one line, such as "Loudroll: round 3 answered at the table."

## Games you can host

`adventure`, `lamplight` (bedtime story, no dice), `mystery`, `tuckaway`, `cozy-village`, `haunted-house`, and game packs you build yourself (`--pack <file.json>`, `--campaign <name>`). Start any of them with `/loudroll-start <game>`, then `/loudroll-table-host`.

## How many players

<!-- paywall:pre -->
Up to 4 friends can join a table today; your own hero does not take a seat. Once payments open, your free games and a Table Pass seat up to 8.
<!-- /paywall:pre -->
<!-- paywall:live -->
Up to 8 friends can join a table during your free games or with a Table Pass; your own hero does not take a seat.
<!-- /paywall:live -->

The hero you picked on your own screen is played by the Game Master, so it needs no seat. If the table is full, the next friend is told so and that the host can make room (`/loudroll-table-kick <name>`).

## Free games and the Table Pass

Everyone gets 3 games free, host or player, no card needed. After that, a Table Pass is $5 a month or $40 a year.
<!-- paywall:pre -->
Payments are not open yet, so nobody pays today and nothing is blocked, however many games you play.
<!-- /paywall:pre -->
<!-- paywall:live -->
Friends sign in with an email code on the invite page, about 30 seconds, and keep their own count. A game counts once someone has played about 30 minutes or 5 rounds with someone else at the table.
<!-- /paywall:live -->

An online table is kept for 30 days after its last game, for everyone, with or without a Table Pass. After that it is deleted.

## If a phone looks stuck

- Ask the player to reload the page. They stay in their seat.
- If the pane says the table is waiting, run `/loudroll-table-retry` to wake the Game Master.
- If the table is paused after an X-card, talk it through, then run `/loudroll-table-unpause`.
- Still stuck: `/loudroll-table-invite` and have them open the link fresh.
- Someone tapped the X-card, or you need to stop right now: `/loudroll-x` pauses the scene for everyone.

## Ending the game

Run `/loudroll-end`. It saves the game, ends the session on the relay, and every phone shows the end screen. Use `/loudroll-table-unhost` instead if you want to keep playing alone; that stops hosting and keeps the game saved on your computer. Pick the game back up later with `/loudroll-resume`.

Type `/loudroll` in Claude Code any time to see what you can do next.
