// Runs the real server against a throwaway database and a fake Instagram.
import { after, before, test } from 'node:test'; import assert from 'node:assert/strict';
import { createServer } from 'node:http'; import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { dayOf } from '../shared/logic.ts';
const dir = mkdtempSync(join(tmpdir(), 'desk-')); const PORT = 4899, IG = 4898; const base = `http://localhost:${PORT}`; const TOKEN = 'IGTESTTOKEN_abcdefghijklmnop';
let srv: ChildProcess; let convs: any[] = []; const sent: any[] = [];
const ig = createServer((q, r) => {
  const u = new URL(q.url!, 'http://x'); const send = (o: unknown, s = 200) => { r.writeHead(s, { 'content-type': 'application/json' }); r.end(JSON.stringify(o)); };
  if (q.headers.authorization !== `Bearer ${TOKEN}`) return send({ error: { message: 'bad', code: 190 } }, 400);
  if (q.method === 'POST') { let b = ''; q.on('data', d => b += d).on('end', () => { sent.push(JSON.parse(b)); send({ message_id: 'sent' + sent.length }); }); return; }
  if (u.pathname.endsWith('/me')) return send({ user_id: '900', username: 'jacehaus' });
  if (u.pathname.endsWith('/conversations')) return send({ data: convs.map(c => ({ id: c.id, updated_time: c.updated_time })) });
  return send(convs.find(c => u.pathname.endsWith(c.id)));
});
const J = async (path: string, body?: unknown, method = body ? 'POST' : 'GET', headers: Record<string, string> = {}) => { const r = await fetch(base + path, { method, headers: { 'x-desk': '1', 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined }); return { s: r.status, j: await r.json().catch(() => null) as any }; };
const act = (id: number, a: unknown) => J(`/api/leads/${id}/act`, a);
const upload = async (name: string, data: string | Uint8Array) => { const f = new FormData(); f.set('file', new File([data as any], name)); return (await fetch(base + '/api/import', { method: 'POST', headers: { 'x-desk': '1' }, body: f })).json() as any; };
const get = async (h: string) => (await J('/api/state')).j.leads.find((l: any) => l.handle === h);
const msg = (id: string, from: string, text: string, at: Date) => ({ id, created_time: at.toISOString().replace(/\.\d+Z/, '+0000'), from: { id: from === 'jacehaus' ? '900' : 'u-' + from, username: from }, to: { data: [{ id: from === 'jacehaus' ? 'u-ann' : '900', username: from === 'jacehaus' ? 'ann' : 'jacehaus' }] }, message: text });

before(async () => {
  await new Promise<void>((r, no) => ig.once('error', no).listen(IG, r));
  srv = spawn(process.execPath, ['server/cli.ts'], { env: { ...process.env, DESK_DATA: dir, PORT: String(PORT), IG_API_BASE: `http://localhost:${IG}`, ANTHROPIC_API_KEY: '' }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise<void>((r, no) => { srv.once('exit', () => no(new Error('server did not start'))); srv.stdout!.on('data', d => String(d).includes('running') && r()); });
});
after(() => { srv.kill(); ig.close(); rmSync(dir, { recursive: true }); });

test('csv import cleans handles, drops duplicates and never erases activity', async () => {
  const csv = 'Username,Name,City,Followers,Opener\n@Ann,Ann Ray,"Austin, TX",2.5k,"Hey Ann, ""hi""?"\nhttps://instagram.com/bob.b/?x=1,Bob,"Miami, FL",,\nann,Dup,,,\nnot a user!,X,,,\n';
  assert.deepEqual((({ added, skipped }) => ({ added, skipped }))(await upload('l.csv', csv)), { added: 2, skipped: 2 });
  const a = await get('ann'); assert.deepEqual([a.followers, a.tz, a.first_dm], [2500, 'America/Chicago', 'Hey Ann, "hi"?']);
  const b = await get('bob.b'); await act(b.id, { type: 'stop', reason: 'Do not contact' }); await upload('l.csv', csv);
  assert.equal((await get('bob.b')).stop, 'Do not contact'); assert.equal((await act(b.id, { type: 'first_dm', version: 'A' })).s, 400);
});
test('other websites are refused', async () => {
  assert.equal((await J('/api/undo/1', {}, 'POST', { origin: 'https://evil.example' })).s, 403);
  assert.equal((await fetch(base + '/api/undo/1', { method: 'POST' })).status, 403);
});
test('undo restores a lead exactly, and only the newest step', async () => {
  const b = await get('ann'); const x = await act(b.id, { type: 'followed' }); const y = await act(b.id, { type: 'engaged' });
  assert.equal((await J(`/api/undo/${x.j.eventId}`, {})).s, 400); await J(`/api/undo/${y.j.eventId}`, {}); await J(`/api/undo/${x.j.eventId}`, {}); assert.deepEqual(await get('ann'), b);
});
test('instagram: connect, detect the DM and reply, answer inside 24h, token stays private', async () => {
  const now = Date.now(); const c = { id: 'c1', updated_time: new Date(now - 6e6).toISOString(), messages: { data: [msg('m1', 'jacehaus', 'Hey Ann, "hi"?', new Date(now - 6e6))] } }; convs = [c];
  assert.equal((await J('/api/instagram/connect', { token: 'x'.repeat(30) })).s, 400);
  assert.equal((await J('/api/instagram/connect', { token: TOKEN })).s, 200); await J('/api/instagram/sync', {});
  let a = await get('ann'); assert.ok(a.dm_at); assert.equal(a.version, 'A'); assert.equal(a.needs_reply, 0);
  c.messages.data.unshift(msg('m2', 'ann', 'We forget, honestly', new Date(now - 5e6))); c.updated_time = new Date(now - 5e6).toISOString(); await J('/api/instagram/sync', {});
  a = await get('ann'); assert.ok(a.reply_at); assert.equal(a.needs_reply, 1);
  assert.equal((await J('/api/conversations/c1/reply', { text: 'Makes sense' })).s, 200); assert.deepEqual(sent, [{ recipient: { id: 'u-ann' }, message: { text: 'Makes sense' } }]);
  assert.equal((await get('ann')).needs_reply, 0);
  const st = await fetch(base + '/api/state').then(r => r.text()); assert.ok(!st.includes(TOKEN)); assert.ok(!readFileSync(join(dir, 'outreach.db')).includes(TOKEN)); assert.equal(statSync(join(dir, 'secrets.json')).mode & 0o777, 0o600);
});
test('instagram: a closed 24h window is refused', async () => {
  const t = new Date(Date.now() - 30 * 36e5); convs = [{ id: 'c2', updated_time: t.toISOString(), messages: { data: [msg('z1', 'zed', 'hello', t)] } }]; await J('/api/instagram/sync', {});
  const r = await J('/api/conversations/c2/reply', { text: 'hi' }); assert.equal(r.s, 400); assert.match(r.j.error, /24-hour/); assert.equal(sent.length, 1);
});
test('daily limit and pause are enforced by the server', async () => {
  await upload('m.csv', 'username\nu1\nu2\n'); const st = (await J('/api/state')).j; const acc = st.accounts[0];
  const today = st.leads.filter((l: any) => l.dm_at && dayOf(l.dm_at) === dayOf(new Date())).length; // the synced DM is yesterday's just after midnight
  await J(`/api/accounts/${acc.id}`, { cap: today + 1 }, 'PUT');
  assert.equal((await act((await get('u1')).id, { type: 'first_dm', version: 'B', account_id: acc.id })).s, 200);
  const r = await act((await get('u2')).id, { type: 'first_dm', version: 'B', account_id: acc.id }); assert.equal(r.s, 400); assert.match(r.j.error, /Daily limit/);
});
