import { test } from 'node:test'; import assert from 'node:assert/strict';
import { apply, buildQueue, DEFAULT_SETTINGS as S, dayOf, effectiveCap, inferFromMessage, looksLikeOptOut, messageFor, nextAction, nextDate, stage, tzFor, type Account, type Lead, type Act } from '../shared/logic.ts';
export const lead = (p: Partial<Lead> = {}): Lead => ({ id: 1, handle: 'a', name: 'Sam Lee', profile_url: '', priority: 'Standard', batch: '', market: 'Austin, TX', tz: 'America/Chicago', followers: 3000, band: '', angle: '', why_fit: '', first_dm: 'Hey Sam, hi?', team: '', website: '', source_url: '', handle_source: '', account_id: null, followed_at: null, engaged_at: null, dm_at: null, version: null, seen: 0, reply_at: null, reply_type: null, fu1_at: null, fu2_at: null, fu3_at: null, last_out_at: null, needs_reply: 0, call_at: null, call_result: null, proposal_at: null, proposal_followup_at: null, deal_value: null, outcome: null, outcome_at: null, stop: null, override_date: null, notes: '', draft: null, ...p });
const acc = (p: Partial<Account> = {}): Account => ({ id: 1, handle: 'me', cap: 2, paused_until: null, connected: false, last_sync_at: null, last_error: null, token_expires: null, followers: null, ...p });
const run = (l: Lead, ...steps: [Act, string][]) => steps.reduce((x, [a, at]) => ({ ...x, ...apply(x, a, at) }), l);
const T = [{ key: 'B', label: '', stage: '', text: 'Hey {name}, b?' }, { key: 'C', label: '', stage: '', text: 'c' }, { key: 'fu1', label: '', stage: '', text: 'bump {name}' }];
const D = (d: string) => d + 'T12:00:00';

test('silent lead walks through 3/4/7/7 like the spreadsheet', () => {
  let l = run(lead(), [{ type: 'first_dm', version: 'A' }, D('2026-12-01')]);
  assert.deepEqual([stage(l), nextAction(l), nextDate(l, S)], ['DM sent', 'fu1', '2026-12-04']);
  l = run(l, [{ type: 'fu1' }, D('2026-12-04')]); assert.equal(nextDate(l, S), '2026-12-08');
  l = run(l, [{ type: 'fu2' }, D('2026-12-08')]); assert.equal(nextDate(l, S), '2026-12-15');
  l = run(l, [{ type: 'fu3' }, D('2026-12-15')]); assert.deepEqual([nextAction(l), nextDate(l, S)], ['close', '2026-12-22']);
});
test('reply stops follow-ups; answering clears it and nudges later', () => {
  let l = run(lead(), [{ type: 'first_dm', version: 'B' }, D('2026-12-01')], [{ type: 'replied', reply_type: 'Positive' }, D('2026-12-02')]);
  assert.deepEqual([stage(l), nextAction(l), nextDate(l, S)], ['In conversation', 'reply', '2026-12-02']);
  l = run(l, [{ type: 'answered' }, D('2026-12-02')]); assert.deepEqual([nextAction(l), nextDate(l, S)], ['nudge', '2026-12-05']);
});
test('auto-reply keeps the follow-up sequence, a later real reply counts', () => {
  let l = run(lead(), [{ type: 'first_dm', version: 'A' }, D('2026-12-01')], [{ type: 'replied', reply_type: 'Auto-reply' }, D('2026-12-01')]);
  assert.equal(nextAction(l), 'fu1');
  l = run(l, [{ type: 'replied', reply_type: null }, D('2026-12-03')]); assert.equal(nextAction(l), 'reply'); assert.equal(dayOf(l.reply_at!), '2026-12-03');
});
test('do not contact blocks every kind of message and cannot be reopened', () => {
  const l = lead({ stop: 'Do not contact', dm_at: D('2026-12-01') });
  for (const type of ['fu1', 'nudge', 'answered'] as const) assert.throws(() => apply(l, { type }, D('2026-12-05')));
  assert.throws(() => apply(l, { type: 'reopen' }, D('2026-12-05'))); assert.equal(nextAction(l), null);
});
test('follow-ups cannot be skipped or double logged', () => {
  const l = run(lead(), [{ type: 'first_dm', version: 'A' }, D('2026-12-01')]);
  assert.throws(() => apply(l, { type: 'fu2' }, D('2026-12-04'))); assert.throws(() => apply(l, { type: 'first_dm', version: 'A' }, D('2026-12-04')));
});
test('queue: replies first, cap respected, sent-today counts, future dates hidden', () => {
  const now = new Date(D('2026-12-10'));
  const leads = [lead({ id: 1 }), lead({ id: 2, priority: 'First' }), lead({ id: 3 }), lead({ id: 4, dm_at: D('2026-12-10'), account_id: 1 }),
    lead({ id: 5, dm_at: D('2026-12-01'), reply_at: D('2026-12-09'), reply_type: 'Positive', needs_reply: 1 }), lead({ id: 6, dm_at: D('2026-12-01') }), lead({ id: 7, override_date: '2026-12-20' })];
  assert.deepEqual(buildQueue(leads, [acc()], S, now).map(q => [q.lead.id, q.action]), [[5, 'reply'], [6, 'fu1'], [2, 'first_dm']]);
  assert.equal(buildQueue(leads, [acc({ paused_until: '2026-12-12' })], S, now).filter(q => q.action === 'first_dm').length, 0);
});
test('two accounts share leads without overlap', () => {
  const q = buildQueue([1, 2, 3, 4, 5].map(id => lead({ id })), [acc(), acc({ id: 2 })], S, new Date(D('2026-12-10')));
  assert.equal(q.length, 4); assert.equal(new Set(q.map(x => x.lead.id)).size, 4); assert.equal(q.filter(x => x.accountId === 2).length, 2);
});
test('ramp grows weekly up to its limit', () => {
  const s = { ...S, ramp_per_week: 5, ramp_max: 12, start_date: '2026-12-01' };
  assert.deepEqual(['2026-12-02', '2026-12-08', '2026-12-29'].map(d => effectiveCap(acc(), s, d)), [2, 7, 12]);
});
test('sync infers what happened from messages', () => {
  const l = lead();
  assert.deepEqual(inferFromMessage(l, 'out', D('2026-12-01'), 'Hey Sam,  b?', T, S), { type: 'first_dm', version: 'B', text: 'Hey Sam,  b?' });
  const sent = run(l, [{ type: 'first_dm', version: 'B' }, D('2026-12-01')]);
  assert.equal(inferFromMessage(sent, 'out', '2026-12-01T12:03:00', 'Hey Sam, b?', T, S), null);
  assert.equal(inferFromMessage(sent, 'out', D('2026-12-04'), 'bump', T, S)?.type, 'fu1');
  assert.equal(inferFromMessage(sent, 'in', D('2026-12-04'), 'yes?', T, S)?.type, 'replied');
});
test('names, time zones, opt-outs', () => {
  assert.equal(messageFor(lead({ name: 'Pat & Sam', first_dm: 'Hey Pat & Sam, x' }), 'first_dm', 'B', T, S), 'Hey Pat & Sam, b?');
  assert.deepEqual(['Scottsdale, AZ', 'Pensacola, FL', 'Kansas City, MO / KS', 'Texas', 'Nashville, TN'].map(tzFor), ['America/Phoenix', 'America/Chicago', 'America/Chicago', 'America/Chicago', 'America/Chicago']);
  assert.ok(looksLikeOptOut('Please don’t message me')); assert.ok(looksLikeOptOut('STOP')); assert.ok(!looksLikeOptOut("don't stop, tell me more"));
});
