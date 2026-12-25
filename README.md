# Insta-Reach

A Mac app that organizes Instagram outreach for one person: who to message today, the words ready to paste, follow-ups on time, and what is working.

- **Today:** one lead at a time, with the message copied and the chat opened for you
- **Follow-ups:** scheduled automatically, and stopped when someone replies
- **Inbox:** read and answer DMs through Meta's official API (optional, needs your own access token)
- **Pipeline and Results:** calls, proposals, deals, and reply rates by message, angle and state
- **Safety:** daily limits, a permanent "Do not contact" list, a pause when Instagram warns you, daily backups

It does not send cold DMs by itself and never asks for your Instagram password. You press Send in Instagram.

## Install
Download the DMG from [Releases](../../releases), open it, and drag Insta-Reach to Applications. It is built for Apple silicon Macs.

The app is not notarized by Apple, so macOS blocks the first launch of a downloaded copy. If you trust it, allow it in System Settings → Privacy & Security → Open Anyway. Or build it yourself, below.

## Build it yourself
Needs macOS and Node.js 24 or newer.

```bash
npm ci
npm run package
```

The app and DMG appear in `release/`. Other commands: `npm test`, `npm run check`, `npm run app`.

## Your data
Everything stays on your Mac in `~/Library/Application Support/Insta-Reach/data`: `outreach.db`, 14 daily backups, and `secrets.json` for tokens and keys. Never share or commit that folder. The app contacts Instagram, and Anthropic only if you turn on AI drafts.

## Shortcuts
On Today: Enter copies and opens, Enter again logs it and moves on. 1/2/3 pick a version, E edit, S tomorrow, X not a fit, J/K move, Z undo, ⌘K find.
Anywhere in the app, including the Instagram window: ⌘J does the same as Enter, ⌘1 shows the desk, ⌘2 shows Instagram.

How it works: [docs/DESIGN.md](docs/DESIGN.md)
