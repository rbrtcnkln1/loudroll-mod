# Security policy

## Report a vulnerability

Please report security problems privately, not in a public issue.

1. **Preferred:** use GitHub's private reporting. On the repo page, open **Security** > **Report a vulnerability**.
2. **Otherwise:** email hello@loudroll.com with the subject `Security: <short summary>`.

Include what you found, the steps or a small proof of concept to reproduce it, and which part is affected (this plugin, or the service at loudroll.com). Do not include other people's data. If you hit real data by accident, stop and tell us.

We aim to acknowledge a report within a few working days and to tell you what we plan to do within two weeks. This is a small project, so there is no bug bounty, but we credit reporters who want it.

## Scope

In scope: the plugin in this repo (its hooks, commands and the way it handles invite links and table text), and the service it talks to at loudroll.com and relay.loudroll.com.

Out of scope: denial-of-service and load testing against the live service, social engineering, spam, third-party services, and findings that need a malicious host who already controls the machine running the plugin.

## Supported versions

Only the newest published version is supported. Run `/loudroll-update` to get it.
