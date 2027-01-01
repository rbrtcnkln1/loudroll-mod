# Game night: let Claude run it

Claude tells the story, and your friends play in their browser. Claude is an AI, so it can make mistakes. Loudroll is for adults (18 and up).

Be the Game Master with Claude's help, or let Claude run the game. This guide is the second way. In Claude Code you choose: you are the Game Master and Claude helps while you play, or Claude is the Game Master. Want to tell the story yourself? Read [you run it, Claude helps](you-run-it.md).

## Set up once

Only you do this, on a computer, with a paid Claude plan. Your friends only need a browser, on a computer or a phone. **Claude Code** is Anthropic's app that runs Claude on your computer, and Loudroll is an add-on for it. Pick one way.

### With the Claude desktop app

1. [Install the Claude desktop app](https://claude.com/download) and sign in.
2. Open the **Code** tab and choose an empty folder.
3. Paste this into the chat and press Enter. When Claude asks to run a command, allow it.

```
Install the Loudroll mod for Claude Code: run `claude plugin marketplace add rbrtcnkln1/loudroll-mod` and `claude plugin install loudroll@loudroll`. When it's done, tell me to run `/reload-plugins` and then `/loudroll`.
```

4. Type `/reload-plugins` and press Enter.

### In a terminal (a window you type commands into)

1. [Install Claude Code](https://code.claude.com/docs/en/terminal-guide).
2. Type `mkdir loudroll` and press Enter. This makes an empty folder for game night.
3. Type `cd loudroll` and press Enter.
4. Type `claude` and press Enter. Sign in, and say yes when it asks if you trust the folder.
5. Type `/plugin install loudroll --marketplace rbrtcnkln1/loudroll-mod`, then answer `y`. If it asks where to install, pick the first choice (user).
6. Type `/reload-plugins`.

**Check:** type `/loudroll`. You should see the Loudroll start screen with a list of games.

## Play

Type each command where you type to Claude, then press Enter.

1. Type `/loudroll-start adventure`. You should see a small pixel picture and the start of a story.
2. Type `/loudroll-table-host`. You should see that the invite link is copied.
3. Send the link to your friends in a text or group chat, with [the guide for friends](invited.md). In their browser they see this:

![A friend's screen: a name, four heroes, the 18 or older tick box, and the Join button marked](https://loudroll.com/guides/img/join.webp "375x812")

**Want to play too?** Type `/loudroll-table-hero`. Your browser opens with your own hero, and you play there like your friends do. Until you do, Claude plays your hero. The first time, tick that you are 18 or older. Done playing? `/loudroll-table-hero off` gives your hero back to Claude.

4. When you see that a friend asked to join, type `/loudroll-table-admit` and their name, for example `/loudroll-table-admit Pip`.
5. When everyone is in, type `/loudroll-table-round`. Each friend now sees **Your move**:

![A friend's turn: the story, four ideas to tap, and the Act button marked](https://loudroll.com/guides/img/turn.webp "375x812")

That is all. After each turn Claude tells what happened and the next turn opens by itself.

Every friend has their own hero on the picture from the start, with their name beside it.

**Secret moves.** A friend can send a move only for the Game Master. The others read only that the move is in, and Claude answers that friend alone. In later rounds Claude is reminded to give nothing away; that is a rule, not a lock. You can come across such a move in your Claude Code window, so do not read it out.

**The goal.** Every friend reads what they are here to do from the first moment, in one line above the story. Later it is in the Menu. Claude writes it; if the story changes it, the new one is shown.

**To finish**, type `/loudroll-end`. Moves your friends have already sent still count: Claude tells what comes of them and how the evening ends, in one go. To give everybody one more turn first, type `/loudroll-last`, and every phone says "Last round". In a hurry, `/loudroll-end now` stops at once. The game is saved, and every friend sees how it ended: a last picture of the heroes, what became of it in one large line, and a story card to keep.

## If something sticks

- **`/loudroll-table-host` shows a code and a web address:** open the address, sign in, type the code, then run the command again. You only do this once.
- **`/loudroll` is not recognised:** type `/reload-plugins`. Claude Code must be version 2.1.293 or newer: in a terminal, `claude update`.
- **Lost the link:** `/loudroll-table-invite` copies it again.
- **You closed your own hero's page:** type `/loudroll-table-hero` again.
- **It offered you a friend's hero:** type `/loudroll-table-hero off`, then `/loudroll-table-hero` and your own hero's name.
- **A hero belongs to somebody else:** type `/loudroll-table-whose`, the hero and the player, for example `/loudroll-table-whose Mira = Ana`. If Ana has another hero, the two change places.
- **Your hero's page says to open Claude Code first:** Claude Code was closed or your computer slept. Open it and the game carries on.
- **A friend looks stuck:** they reload the page. The player keeps their place.
- **The story is not moving:** type `/loudroll-table-retry`. Keep Claude Code open and your computer awake.
- **Someone is slow:** the turn plays without them after 2 minutes. If nobody has moved by then, it waits for the first move, and that move gives the others a little longer (45 seconds to 2 minutes), so they can finish reading. A friend who is still reading when the time runs out gets 45 more seconds, once a turn. `/loudroll-table-round` plays the turn now.
- **Someone pressed the red Pause button:** the game is paused. Talk it through, then type `/loudroll-table-unpause`.
- **A creature or a thing shows as a card with its name:** the game has no picture for it. Claude, which is an AI, usually draws one in its place, some seconds after the story. If the drawing fails, the card stays and the game goes on. More about it: [What Claude draws](https://loudroll.com/guides/what-claude-draws).
- **You want a drawing gone:** type `/loudroll-table-undraw` and its name, for example `/loudroll-table-undraw toad` or `/loudroll-table-undraw toll house`. It goes from every screen at once, also while the game is paused. It keeps its name card and is not drawn again.
- **You host from the Claude app and want a drawing gone:** tell Claude "take the drawing off the toad". This works while the game is paused too.
- **Every other command:** `/loudroll-help`.

## Cost and limits

Below, the *host* is you, a *table* is your game, a *seat* is a player's place, and a *round* is one turn.

<!-- paywall:pre -->
Everything is free today, however many games you play. Once payments open, everyone gets 3 games free, host or player, no card needed. After that, a Table Pass is $5 a month or $40 a year. Nobody is charged by surprise: you pay only if you choose a Pass yourself. [Pricing](https://loudroll.com/pricing) has the details.

Up to 4 friends can join a table today; your own hero does not take a seat. Once payments open, your free games and a Table Pass seat up to 8.
<!-- /paywall:pre -->
<!-- paywall:live -->
Everyone gets 3 games free, host or player, no card needed. After that, a Table Pass is $5 a month or $40 a year. [Pricing](https://loudroll.com/pricing) has the details.

Friends sign in with an email code on the invite page, about 30 seconds, and keep their own count. A game counts once someone has played about 30 minutes or 5 rounds with someone else at the table.

Up to 8 friends can join a table during your free games or with a Table Pass; your own hero does not take a seat.
<!-- /paywall:live -->

An online table is kept for 30 days after its last game, for everyone, with or without a Table Pass. After that it is deleted. Claude's answers use your own Claude plan.
