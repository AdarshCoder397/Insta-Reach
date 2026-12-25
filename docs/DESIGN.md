# Insta-Reach: design

**Why.** One person running a small agency reaches real-estate agents through Instagram DMs.
The app should remove every step except the judgement and the Send tap, and make steady daily outreach easy.

**Goals.** Decide who is next, have the words ready, never lose a reply or follow-up, show what works.
**Non-goals.** Storing Instagram passwords, bots that act as the user on Instagram, automatic cold DMs.
**Failure would be:** a blocked Instagram account, or messaging somebody who said no.

## Approaches considered
1. Keep improving the spreadsheet: no build, but manual date typing and no inbox.
2. Password-login bot: fully hands-off, but breaks Instagram's terms and risks the account. Rejected.
3. **Chosen:** local Mac app + Meta's official API for the inbox, one-key manual send for cold DMs.

## How it runs
Electron window around a small server bound to 127.0.0.1, a SQLite file and a React screen. The server only answers the app's own window (a random key per launch).
Instagram opens in a separate, ordinary window that the app never reads or controls; the user pastes and presses Send.
Data lives in `~/Library/Application Support/Insta-Reach/data`, outside the app and this source folder. Secrets live in `secrets.json` (0600),
never in the database, backups, or browser responses. Host/Origin checks stop other websites calling it.

## Rules (ported from the spreadsheet)
- Stage and next action are computed from dates, never typed.
- Follow-ups 3 / 4 / 7 days, close out after 7. New DMs capped per day (20).
- A reply stops the follow-up sequence. Auto-replies do not count as replies.
- "Do not contact" is permanent for queue purposes and survives re-import.
- Added: after you answer a reply, the lead leaves the queue and returns as a nudge if silent.
- Added: new DMs are ordered by priority and by whether it is a sensible hour in the lead's own time zone.
- Added: logging an Instagram warning pauses new DMs.

## Screens
Today (one-lead-at-a-time, keyboard driven) · Inbox · Pipeline · Leads · Results · Playbook · Settings

## Instagram connection
Polls `/me/conversations`. An outbound message to a known lead is logged as the DM or follow-up;
an inbound one marks the lead replied. Sending is allowed only within 24h of their last message.

## Optional AI
Claude drafts openers and replies from the lead's research and the user's knowledge base. Drafts only.
