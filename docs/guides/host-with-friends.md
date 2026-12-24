# Host a game with friends

You run the game on your computer. Your friends just open a link.

## What your friends need

Only the invite link, on a phone or a laptop. Nothing to install. They open the link, pick or describe a hero, and ask to join. You let them in.

## What you need

Loudroll installed in Claude Code (`claude plugin marketplace add rbrtcnkln1/loudroll-mod`, then `claude plugin install loudroll@loudroll`, then `/reload-plugins`). The Game Master runs on your own Claude plan.

## Steps

1. Start a game: `/loudroll-start adventure` (or any game below).
2. Open your table: `/loudroll-table-host`. The invite link is copied and shown in the pane.
3. Send the link to your friends. Lost it? `/loudroll-table-invite` copies it again.
4. When a friend asks to join, let them in: `/loudroll-table-admit Ana` (a name, the start of a name, or a seat number).
5. Each round, everyone says what they do. Close the round when they are ready: `/loudroll-table-round` (60 seconds by default), or `/loudroll-table-round now`.
6. Need to remove someone: `/loudroll-table-kick Ana`. Throw away a queued move: `/loudroll-table-drop Ana`.
7. Want to set the scene? `/loudroll-table-world A floating night market on a sleeping whale.`

While a table is live, only the game tools run, so a player's text cannot make Claude do anything else.

## Games you can host

`adventure`, `lamplight` (bedtime story, no dice), `mystery`, `tuckaway`, `cozy-village`, `haunted-house`, and game packs you build yourself (`--pack <file.json>`, `--campaign <name>`). Start any of them with `/loudroll-start <game>`, then `/loudroll-table-host`.

## How many players

<!-- paywall:pre -->
Up to 4 friends can join a table today; your own hero does not take a seat. Once payments open, your free games and a Table Pass seat up to 8.
<!-- /paywall:pre -->
<!-- paywall:live -->
Up to 8 friends can join a table during your free games or with a Table Pass; your own hero does not take a seat.
<!-- /paywall:live -->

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
