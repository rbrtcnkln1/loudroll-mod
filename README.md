# Loudroll

![A pixel party of four heroes faces a goblin on a night street while a fireball flies](https://loudroll.com/links/stage.gif)

**Game night in a little 8-bit pixel world.** Be the Game Master, and let Claude help you build the world, the story, and the heroes and villains. Or let Claude run the game, so everyone gets to play. Your friends join from one link in their browser, on a computer or a phone. They need nothing to install.

With this plugin in Claude Code you choose. Claude is the Game Master: an AI tells the story, and it can make mistakes. Or you are the Game Master: type `/loudroll-build`, pick "I run it, Claude helps", and Claude drafts what you ask for while your players see only what you approve.

This repo is the Loudroll plugin for [Claude Code](https://claude.com/product/claude-code). The website, the dice server and everything else live at [loudroll.com](https://loudroll.com).

Everyone gets 3 games free, host or player. After that, a Table Pass is $5 a month or $40 a year. Payments are not open yet, so nobody pays today; [loudroll.com/pricing](https://loudroll.com/pricing) has the details. Up to 4 friends can join a table today; your own hero does not take a seat. Once payments open, your free games and a Table Pass seat up to 8. Solo play in Claude Code does not use up free games.

## What you need

- **Claude Code 2.1.293 or newer**, and a Claude account that can use it (a paid Claude plan; see [claude.com/pricing](https://claude.com/pricing)). Check with `claude --version`, update with `claude update`.
- **An internet connection.** The dice and the shared table run on our server at loudroll.com.
- **Friends need only a phone or laptop browser.** Only the host needs Claude.
- The AI runs on **your own Claude plan**. Loudroll never asks for an AI key and never sees your login. A long game uses a fair slice of your plan's usage, like any long chat.
- Sound effects and music play on a Mac. Everything else works on any system Claude Code runs on.

Prefer the regular Claude app (claude.ai) to Claude Code? Hosting from the Claude app through a connector is coming soon: it is built and in testing, and not switched on yet. Today this plugin is how you host.

## Install (two steps)

In Claude Code, run:

```
/plugin install loudroll --marketplace rbrtcnkln1/loudroll-mod
/reload-plugins
```

Answer `y` when it asks to add the marketplace. That is it. (From a terminal instead: `claude plugin marketplace add rbrtcnkln1/loudroll-mod`, then `claude plugin install loudroll@loudroll`.)

The Claude desktop app's Code tab does not have `/plugin`. Paste this into a chat there:

> Install the Loudroll plugin for Claude Code: run `claude plugin marketplace add rbrtcnkln1/loudroll-mod` and `claude plugin install loudroll@loudroll`. When it is done, tell me to run `/reload-plugins` and then `/loudroll`.

## Start a game

Type `/loudroll`. The pane shows the start screen with the games you can play. Then pick one:

| Game | Start it with |
| --- | --- |
| **Adventure**: heroes, goblins, loot and one very bad fireball | `/loudroll-start adventure` |
| **Lamplight**: a gentle bedtime story, no dice | `/loudroll-start lamplight` |
| **Murder mystery**: secret clues, one culprit | `/loudroll-start mystery` |
| **Tuckaway**: a cozy island of tiny neighbours | `/loudroll-start tuckaway` |
| **Your own**: describe it and Claude builds it | `/loudroll-build` |

The pixel world opens above your prompt and the Game Master sets the scene. Say what your character does.

## Bring your friends

1. Type `/loudroll-table-host`. You get an invite link (it is also copied for you).
2. Send the link to your friends. They open it in a browser, pick a name and a hero, and wait.
3. Let each one in with `/loudroll-table-admit NAME`.
4. When everyone is in, run `/loudroll-table-round` once to open the first round. After that the game runs itself: each round plays when your friends have said what they do, and the next one opens when the Game Master has answered. The server rolls every die, so nobody can fudge a result.

Any player can tap the X-card to pause the table. The full walkthrough, including what to do when a friend looks stuck, is in [docs/guides/host-with-friends.md](docs/guides/host-with-friends.md). Every command is listed in [docs/commands.md](docs/commands.md), or type `/loudroll-help`.

## Get help

- **Something broke or you have an idea:** type `/loudroll-feedback` in Claude Code (it shows you exactly what will be sent first), or use [loudroll.com/feedback](https://loudroll.com/feedback). No GitHub account needed.
- **`/loudroll` says "Unknown command":** the plugin did not load, usually an old Claude Code. Run `claude update`, start a new session, then `/reload-plugins`. [mod/README.md](mod/README.md) has the longer fix.
- **Open an issue** on [this repo](https://github.com/rbrtcnkln1/loudroll-mod/issues), or email hello@loudroll.com.
- **Security problem:** see [SECURITY.md](SECURITY.md).

To update later, run `/loudroll-update`.

## License

The Claude Code plugin in this repo is open source under the MIT license; see [LICENSE](LICENSE). The loudroll.com website and the relay that runs tables are a separate service and are not open source. This repo is a published copy of the plugin; the source of truth is built and checked elsewhere, so pull requests here are best opened as an issue first.
