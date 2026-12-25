// Pure rules shared by the server and the screen. Stages and next actions are always derived from dates.
export interface Lead {
  id: number; handle: string; name: string; profile_url: string;
  priority: string; batch: string; market: string; tz: string;
  followers: number | null; band: string; angle: string; why_fit: string; first_dm: string;
  team: string; website: string; source_url: string; handle_source: string;
  account_id: number | null;
  followed_at: string | null; engaged_at: string | null;
  dm_at: string | null; version: string | null; seen: number;
  reply_at: string | null; reply_type: string | null;
  fu1_at: string | null; fu2_at: string | null; fu3_at: string | null;
  last_out_at: string | null; needs_reply: number;
  call_at: string | null; call_result: string | null;
  proposal_at: string | null; proposal_followup_at: string | null; deal_value: number | null;
  outcome: string | null; outcome_at: string | null;
  stop: string | null; override_date: string | null;
  notes: string; draft: string | null;
}
export interface Settings {
  days_fu1: number; days_fu2: number; days_fu3: number; days_close: number; days_nudge: number;
  ramp_per_week: number; ramp_max: number; start_date: string;
  hour_from: number; hour_to: number; business: string; booking_url: string; my_name: string; ai_model: string;
}
export const DEFAULT_SETTINGS: Settings = {
  days_fu1: 3, days_fu2: 4, days_fu3: 7, days_close: 7, days_nudge: 3,
  ramp_per_week: 0, ramp_max: 40, start_date: '', hour_from: 9, hour_to: 19,
  business: 'Jace Haus', booking_url: 'https://www.jacehaus.online/automation-demo', my_name: 'Adarsh', ai_model: 'claude-opus-5-6',
};
export interface Account { id: number; handle: string; cap: number; paused_until: string | null; connected: boolean; last_sync_at: string | null; last_error: string | null; token_expires: string | null; followers: number | null }

export type Stage = 'Not contacted' | 'Warmed up' | 'DM sent' | 'Followed up 1' | 'Followed up 2' | 'Followed up 3' |
  'In conversation' | 'Not interested' | 'Call booked' | 'No-show' | 'Call held' | 'Proposal sent' | 'Won' | 'Lost' | 'Skip' | 'Do not contact';

export const isReply = (l: Lead) => !!l.reply_at && l.reply_type !== 'Auto-reply';
export const fuCount = (l: Lead) => [l.fu1_at, l.fu2_at, l.fu3_at].filter(Boolean).length;

export function stage(l: Lead): Stage {
  if (l.stop) return l.stop as Stage;
  if (l.outcome) return l.outcome as Stage;
  if (l.proposal_at) return 'Proposal sent';
  if (l.call_result === 'Held') return 'Call held';
  if (l.call_result === 'No-show') return 'No-show';
  if (l.call_at) return 'Call booked';
  if (l.reply_type === 'Not interested') return 'Not interested';
  if (isReply(l)) return 'In conversation';
  const n = fuCount(l);
  if (n) return `Followed up ${n}` as Stage;
  if (l.dm_at) return 'DM sent';
  if (l.followed_at || l.engaged_at) return 'Warmed up';
  return 'Not contacted';
}

export type ActionKind = 'reply' | 'nudge' | 'run_call' | 'rebook' | 'send_proposal' | 'chase_proposal' | 'fu1' | 'fu2' | 'fu3' | 'close' | 'first_dm' | null;
export const ACTION_LABEL: Record<Exclude<ActionKind, null>, string> = {
  reply: 'Reply', nudge: 'Nudge', run_call: 'Run call', rebook: 'Rebook call', send_proposal: 'Send proposal',
  chase_proposal: 'Chase proposal', fu1: 'Follow-up 1', fu2: 'Follow-up 2', fu3: 'Follow-up 3', close: 'Close out', first_dm: 'First DM',
};
export function nextAction(l: Lead): ActionKind {
  switch (stage(l)) {
    case 'Skip': case 'Do not contact': case 'Won': case 'Lost': case 'Not interested': return null;
    case 'Proposal sent': return l.needs_reply ? 'reply' : 'chase_proposal';
    case 'Call held': return 'send_proposal';
    case 'No-show': return 'rebook';
    case 'Call booked': return l.needs_reply ? 'reply' : 'run_call';
    case 'In conversation': return l.needs_reply ? 'reply' : 'nudge';
  }
  if (!l.dm_at) return 'first_dm';
  return l.fu3_at ? 'close' : l.fu2_at ? 'fu3' : l.fu1_at ? 'fu2' : 'fu1';
}

const pad = (n: number) => String(n).padStart(2, '0');
/** Local calendar day, YYYY-MM-DD. */
export const dayOf = (v: string | Date) => {
  if (typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v)) return v;
  const d = new Date(v); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
export const addDays = (v: string, n: number) => { const [y, m, d] = dayOf(v).split('-').map(Number); return dayOf(new Date(y, m - 1, d + n, 12)); };
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(dayOf(b) + 'T12:00Z') - Date.parse(dayOf(a) + 'T12:00Z')) / 864e5);

/** Day the next action falls due. null = no date (new prospects, finished leads). */
export function nextDate(l: Lead, s: Settings): string | null {
  const a = nextAction(l);
  if (!a) return null;
  if (l.override_date) return dayOf(l.override_date);
  switch (a) {
    case 'first_dm': return null;
    case 'reply': return dayOf(l.reply_at!);
    case 'nudge': return addDays(l.last_out_at ?? l.reply_at!, s.days_nudge);
    case 'run_call': case 'rebook': case 'send_proposal': return l.call_at ? dayOf(l.call_at) : dayOf(new Date());
    case 'chase_proposal': return addDays(l.proposal_followup_at ?? l.proposal_at!, s.days_fu1);
    case 'fu1': return addDays(l.dm_at!, s.days_fu1);
    case 'fu2': return addDays(l.fu1_at!, s.days_fu2);
    case 'fu3': return addDays(l.fu2_at!, s.days_fu3);
    case 'close': return addDays(l.fu3_at!, s.days_close);
  }
}

export function hourIn(tz: string, now: Date): number {
  return Number(new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', hourCycle: 'h23' }).format(now));
}
export const goodHour = (l: Lead, s: Settings, now: Date) => { const h = hourIn(l.tz, now); return h >= s.hour_from && h < s.hour_to; };

export function score(l: Lead, s: Settings, now: Date): number {
  let n = 0;
  if (goodHour(l, s, now)) n += 40;
  if (l.priority === 'First') n += 30;
  if (l.followers != null && l.followers >= 2000 && l.followers < 20000) n += 12;
  if (/^(DM|Text) |DM keyword|Guide|Booking|Team inbox|Team follow-up/.test(l.angle)) n += 8;
  if (l.team) n += 4;
  if (l.followed_at || l.engaged_at) n += 10;
  return n;
}

export function effectiveCap(a: Account, s: Settings, today: string): number {
  if (a.paused_until && a.paused_until > today) return 0;
  if (!s.ramp_per_week || !s.start_date) return a.cap;
  const weeks = Math.max(0, Math.floor(daysBetween(s.start_date, today) / 7));
  return Math.max(a.cap, Math.min(s.ramp_max, a.cap + weeks * s.ramp_per_week));
}

const ORDER: Record<string, number> = { reply: 0, run_call: 1, rebook: 2, send_proposal: 3, chase_proposal: 4, nudge: 5, fu3: 6, fu2: 7, fu1: 8, close: 9, first_dm: 10 };
export interface QueueItem { lead: Lead; action: Exclude<ActionKind, null>; due: string | null; accountId: number | null }

export function buildQueue(leads: Lead[], accounts: Account[], s: Settings, now = new Date()): QueueItem[] {
  const today = dayOf(now);
  const due: QueueItem[] = []; const fresh: Lead[] = [];
  const sent = new Map<number, number>();
  for (const l of leads) {
    if (l.dm_at && l.account_id && dayOf(l.dm_at) === today) sent.set(l.account_id, (sent.get(l.account_id) ?? 0) + 1);
    const action = nextAction(l); if (!action) continue;
    const d = nextDate(l, s);
    if (action === 'first_dm') { if (!d || d <= today) fresh.push(l); }
    else if (d && d <= today) due.push({ lead: l, action, due: d, accountId: l.account_id });
  }
  due.sort((a, b) => ORDER[a.action] - ORDER[b.action] || a.due!.localeCompare(b.due!) || a.lead.id - b.lead.id);
  const left = new Map(accounts.map(a => [a.id, Math.max(0, effectiveCap(a, s, today) - (sent.get(a.id) ?? 0))]));
  const ranked = fresh.map(l => ({ l, n: score(l, s, now) })).sort((a, b) => b.n - a.n || a.l.id - b.l.id);
  const items: QueueItem[] = [];
  for (const { l } of ranked) {
    // a lead already assigned to an account stays with it; others go to the account with most room
    const id = l.account_id ?? [...left].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (id == null || !(left.get(id)! > 0)) continue;
    left.set(id, left.get(id)! - 1);
    items.push({ lead: l, action: 'first_dm', due: null, accountId: id });
  }
  return [...due, ...items];
}

export interface Template { key: string; label: string; stage: string; text: string }
export const firstName = (n: string): string => {
  const p = /\(([A-Z][^()&/\d]+)\)/.exec(n)?.[1]; if (p) return p.split(' ')[0]; // "The Example Group (Sam Example)"
  return /^the\b|\b(realty|group|homes|properties|real estate)\b/i.test(n.split(/[\/|,]/)[0]) ? 'there' : n.trim().split(/\s+/)[0] || 'there';
};
export function render(t: string, l: Lead, s: Settings): string {
  // "Pat & Sam" and team names: reuse the greeting already researched for the first DM
  const greet = /^(?:Hey|Hi|Hello)\s+([^,]{1,40}),/.exec(l.first_dm)?.[1] ?? firstName(l.name);
  return t.replaceAll('{name}', greet).replaceAll('{market}', l.market || 'your area').replaceAll('{team}', l.team || 'your team')
    .replaceAll('{booking}', s.booking_url).replaceAll('{me}', s.my_name);
}
export function messageFor(l: Lead, a: ActionKind, version: string, ts: Template[], s: Settings): string {
  const t = (k: string) => render(ts.find(x => x.key === k)?.text ?? '', l, s);
  if (a === 'first_dm') return l.draft ?? (version === 'A' ? l.first_dm || t('B') : t(version));
  if (a === 'fu1' || a === 'fu2' || a === 'fu3' || a === 'nudge' || a === 'chase_proposal' || a === 'rebook') return t(a);
  return '';
}
/** Rotates versions and stays the same for a lead, so the comparison is fair. C says "I liked your post", so it needs a like first. */
export const autoVersion = (l: Lead) => l.engaged_at ? 'ABC'[l.id % 3] : 'AB'[l.id % 2];

export type Act =
  | { type: 'first_dm'; version: string | null; text?: string; account_id?: number | null }
  | { type: 'fu1' | 'fu2' | 'fu3' | 'nudge' | 'chase_proposal' | 'answered'; text?: string }
  | { type: 'replied'; reply_type: string | null; text?: string }
  | { type: 'reply_type'; reply_type: string }
  | { type: 'followed' | 'engaged' | 'seen' | 'reopen' }
  | { type: 'call_booked'; at: string } | { type: 'call_result'; result: 'Held' | 'No-show' }
  | { type: 'proposal'; value: number | null } | { type: 'won'; value: number | null } | { type: 'lost' }
  | { type: 'stop'; reason: 'Skip' | 'Do not contact' } | { type: 'snooze'; date: string }
  | { type: 'edit'; patch: Partial<Pick<Lead, 'notes' | 'draft' | 'name' | 'market' | 'account_id' | 'deal_value' | 'team' | 'angle'>> };

/** Turns something that happened into the fields that change. Throws when it makes no sense. */
export function apply(l: Lead, a: Act, at: string): Partial<Lead> {
  const contact = ['first_dm', 'fu1', 'fu2', 'fu3', 'nudge', 'chase_proposal', 'answered'].includes(a.type);
  if (contact && l.stop === 'Do not contact') throw new Error(`${l.handle} is marked Do not contact`);
  const out = { last_out_at: at, override_date: null, needs_reply: 0 };
  switch (a.type) {
    case 'first_dm': if (l.dm_at) throw new Error('First DM is already logged'); return { ...out, dm_at: at, version: a.version, account_id: a.account_id ?? l.account_id, draft: null };
    case 'fu1': case 'fu2': case 'fu3': {
      if (!l.dm_at) throw new Error('No first DM logged yet');
      const n = Number(a.type[2]); if (fuCount(l) !== n - 1) throw new Error(`Follow-up ${fuCount(l) + 1} comes next`);
      return { ...out, [`${a.type}_at`]: at };
    }
    case 'nudge': case 'answered': return out;
    case 'chase_proposal': return { ...out, proposal_followup_at: at };
    case 'replied': {
      if (a.reply_type === 'Auto-reply' && !isReply(l)) return { reply_at: at, reply_type: 'Auto-reply' };
      const first = !isReply(l);
      return { reply_at: first ? at : l.reply_at, reply_type: a.reply_type ?? (first ? null : l.reply_type), needs_reply: a.reply_type === 'Not interested' ? 0 : 1, override_date: null, seen: 1 };
    }
    case 'reply_type': return { reply_type: a.reply_type, ...(a.reply_type === 'Not interested' || a.reply_type === 'Auto-reply' ? { needs_reply: 0 } : {}) };
    case 'followed': return { followed_at: l.followed_at ? null : at };
    case 'engaged': return { engaged_at: l.engaged_at ? null : at };
    case 'seen': return { seen: l.seen ? 0 : 1 };
    case 'call_booked': return { call_at: a.at, call_result: null, override_date: null, needs_reply: 0 };
    case 'call_result': return { call_result: a.result, override_date: null };
    case 'proposal': return { proposal_at: at, proposal_followup_at: null, deal_value: a.value ?? l.deal_value, override_date: null, needs_reply: 0 };
    case 'won': return { outcome: 'Won', outcome_at: at, deal_value: a.value ?? l.deal_value, override_date: null, needs_reply: 0 };
    case 'lost': return { outcome: 'Lost', outcome_at: at, override_date: null, needs_reply: 0 };
    case 'stop': return { stop: a.reason, needs_reply: 0 };
    case 'reopen': if (l.stop === 'Do not contact') throw new Error('Do not contact is permanent. Use Undo right after a mistake.');
      return { stop: null, outcome: null, outcome_at: null, ...(l.reply_type === 'Not interested' ? { reply_type: 'Neutral' } : {}) };
    case 'snooze': return { override_date: a.date };
    case 'edit': return a.patch;
  }
}

/** What an Instagram message seen by the sync means for a lead. null = already known. */
export function inferFromMessage(l: Lead, dir: 'in' | 'out', at: string, text: string, ts: Template[], s: Settings): Act | null {
  const hrs = (x: string | null) => x ? (Date.parse(at) - Date.parse(x)) / 36e5 : Infinity;
  if (dir === 'in') return isReply(l) && l.last_out_at && hrs(l.last_out_at) <= 0 ? null : // answered since
    { type: 'replied', reply_type: null, text };
  if (l.stop === 'Do not contact') return null;
  if (!l.dm_at) {
    const norm = (x: string) => x.replace(/\s+/g, ' ').trim();
    const v = ['A', 'B', 'C'].find(k => norm(messageFor({ ...l, draft: null }, 'first_dm', k, ts, s)) === norm(text)) ?? null;
    return { type: 'first_dm', version: v, text };
  }
  if (l.last_out_at && hrs(l.last_out_at) < 12 && !l.needs_reply) return null; // same send, already logged by hand
  if (isReply(l)) return { type: 'answered', text };
  const n = fuCount(l); return n < 3 ? { type: `fu${n + 1}` as 'fu1', text } : null;
}
export const looksLikeOptOut = (t: string) => /^\s*(stop|unsubscribe)\s*[.!]*\s*$|not interested|remove me|(don'?t|do not|stop) (contact|messag|dm)/i.test(t.replaceAll('’', "'"));

const TZ: Record<string, string> = {};
for (const [z, sts] of Object.entries({
  'America/New_York': 'FL NC SC GA NJ PA OH VA KY MI IN DC MA MD NY CT RI NH VT ME DE WV', 'America/Chicago': 'TX TN WI OK AL MN IL KS NE MO LA AR MS IA ND SD',
  'America/Denver': 'CO UT ID NM WY MT', 'America/Phoenix': 'AZ', 'America/Los_Angeles': 'CA NV WA OR', 'America/Anchorage': 'AK', 'Pacific/Honolulu': 'HI',
})) for (const st of sts.split(' ')) TZ[st] = z;
/** Best guess from the state; border cities that differ from most of their state are listed. */
export function tzFor(market: string): string {
  if (/pensacola|destin|panama city|fort walton|30a\b/i.test(market)) return 'America/Chicago';
  if (/knoxville|chattanooga|johnson city/i.test(market)) return 'America/New_York';
  if (/el paso/i.test(market)) return 'America/Denver';
  if (/coeur d/i.test(market)) return 'America/Los_Angeles';
  if (/louisville|lexington/i.test(market)) return 'America/New_York';
  if (/dubai|abu dhabi|uae/i.test(market)) return 'Asia/Dubai';
  if (/london|manchester|\buk\b/i.test(market)) return 'Europe/London';
  for (const m of market.matchAll(/\b[A-Z]{2}\b/g)) if (TZ[m[0]]) return TZ[m[0]];
  if (/texas/i.test(market)) return 'America/Chicago';
  if (/florida/i.test(market)) return 'America/New_York';
  return 'America/New_York';
}
export const bandFor = (n: number | null) => n == null ? 'Unknown' : n < 2000 ? 'Under 2K' : n < 5000 ? '2K–5K' : n < 20000 ? '5K–20K' : '20K+';
