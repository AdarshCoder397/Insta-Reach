// First DM and follow-up texts come from the user's own spreadsheet; the rest is drawn from jacehaus.online.
export const SEED_TEMPLATES = [
  { key: 'A', label: 'Version A', stage: 'First DM', text: 'The opener researched for each lead (from your sheet).' },
  { key: 'B', label: 'Version B', stage: 'First DM', text: 'Hey {name}, quick question: when someone DMs you about moving, how do you follow up if they go quiet?' },
  { key: 'C', label: 'Version C', stage: 'First DM', text: 'Hey {name}, I liked your recent post. Who handles your Instagram enquiries, you or someone on your team?' },
  { key: 'fu1', label: 'Follow-up 1', stage: 'Nudge', text: 'Hey {name}, just bumping this in case it got buried. Curious how you handle it today.' },
  { key: 'fu2', label: 'Follow-up 2', stage: 'Add value', text: 'Hey {name}, one idea: send a two-question check-in (move date, area) a few days after someone asks for your guide. Want an example?' },
  { key: 'fu3', label: 'Follow-up 3', stage: 'Close the loop', text: 'Hey {name}, I will leave it here so I do not crowd your inbox. If follow-up is ever a headache, message me.' },
  { key: 'nudge', label: 'Conversation nudge', stage: 'They went quiet', text: 'Hey {name}, circling back on this. Still worth a quick look, or is the timing off?' },
  { key: 'rebook', label: 'Missed call', stage: 'Rebook', text: 'Hey {name}, sorry we missed each other. You can grab another time here: {booking}' },
  { key: 'chase_proposal', label: 'Proposal follow-up', stage: 'Chase', text: 'Hey {name}, any questions on the proposal? Happy to adjust the scope if one part matters more than the rest.' },
];
export const SEED_SNIPPETS = [
  { title: 'Offer the audit', text: 'Happy to map it out with you. I do a free 30-minute audit where we go through how leads and follow-up move today, and I rank five workflows by time saved. Grab a time here: {booking}' },
  { title: 'What do you do?', text: 'I build automations for real estate teams: lead follow-up, viewing bookings, listing prep, document chasing and CRM reporting. It all runs inside the tools you already use.' },
  { title: 'How much is it?', text: 'Most teams start with one workflow for US$799. I build and test it in your accounts over five business days, with 30 days of bug fixes included.' },
  { title: 'We already have a CRM', text: 'Good, I would build inside it rather than replace it. I work with GoHighLevel, Follow Up Boss, BoomTown and others. Which one are you on?' },
  { title: 'My team handles it', text: 'Makes sense. Where does it tend to slip, the first reply or the follow-up a week later?' },
  { title: 'Not right now', text: 'No problem at all, {name}. Mind if I check back in a couple of months?' },
  { title: 'Not interested', text: 'Totally fair, thanks for telling me. All the best with {market}!' },
];
export const SEED_KNOWLEDGE = [{ title: 'Jace Haus (from jacehaus.online)', text: `Jace Haus builds custom AI workflows for real estate brokerages, teams and agents. Run by Adarsh, a full-stack developer based in India, who does the architecture, build, testing and handover personally.

Six core workflow areas: lead capture and follow-up; viewing and calendar scheduling; listing creation and syndication; transaction and document chasing; post-close and client retention; CRM routing and brokerage reporting.

Works inside the client's existing stack: GoHighLevel, Follow Up Boss, BoomTown, n8n, Twilio, Cal.com, DocuSign, Google Calendar, Outlook, Slack, Google Drive. Clients own their workflows and accounts.

Offers (USD, third-party software and usage fees billed separately):
- Automation audit: free, 30-minute call. Five workflow ideas ranked by time saved, plus a Loom recap.
- First Workflow Pilot: $799. Any one workflow, built and tested in 5 business days, 30-minute walkthrough, 30-day bug fix warranty.
- Full Operations Suite: $4,200.
- Ops Retainer: $999/month.

Controls: approval gates, pause switch, opt-out handling, logs and failure alerts.
Markets: US, UAE, UK, Canada, Australia, Brazil and Europe.
Booking link: https://www.jacehaus.online/automation-demo` }];
