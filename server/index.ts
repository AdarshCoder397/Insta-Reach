import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { join, relative } from 'node:path';
import { z } from 'zod';
import { dayOf, type Act, type Lead } from '../shared/logic.ts';
import { act, all, backup, getAccounts, getSettings, getTemplates, run, saveSecrets, secrets, tx, undo } from './db.ts';
import { importFile } from './importer.ts';
import { connect, disconnect, reply, sync, syncAll } from './instagram.ts';
import { aiReady, draft } from './ai.ts';

const app = new Hono(); const hosts = new Set<string>(); let launchKey = '';
app.use(async (c, next) => { // only this computer's own page may talk to the app
  if (!hosts.has(c.req.header('host') ?? '')) return c.text('Forbidden', 403);
  if (launchKey && c.req.header('x-desk-key') !== launchKey) return c.text('Open this in the Insta-Reach app', 403); // the Mac app's window only
  if (c.req.method !== 'GET') { const o = c.req.header('origin'); if (c.req.header('x-desk') !== '1' || (o && !hosts.has(o.replace(/^http:\/\//, '')))) return c.text('Forbidden', 403); }
  await next();
  c.header('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
  c.header('X-Content-Type-Options', 'nosniff'); c.header('Referrer-Policy', 'no-referrer');
  if (c.req.path.startsWith('/api')) c.header('Cache-Control', 'no-store');
});
app.use('/api/*', bodyLimit({ maxSize: 25 * 1024 * 1024 }));
app.onError((e, c) => c.json({ error: e instanceof z.ZodError ? 'Check the values: ' + e.issues[0].path.join('.') + ' ' + e.issues[0].message : e.message }, 400));
const id = (s: string) => z.coerce.number().int().positive().parse(s);

app.get('/api/state', c => c.json({
  leads: all<Lead>('SELECT * FROM leads ORDER BY id'), accounts: getAccounts(), settings: getSettings(), templates: getTemplates(),
  snippets: all('SELECT * FROM snippets ORDER BY id'), knowledge: all('SELECT * FROM knowledge ORDER BY id'), daily: all('SELECT * FROM daily ORDER BY day'),
  events: all("SELECT id,lead_id,type,at,source,account_id FROM events WHERE type NOT IN ('edit','snooze') ORDER BY id"),
  conversations: all("SELECT c.*,(SELECT text FROM messages m WHERE m.conversation_id=c.id ORDER BY at DESC LIMIT 1) last_text FROM conversations c ORDER BY updated_at DESC"), ai: aiReady(),
}));
app.get('/api/leads/:id/events', c => c.json(all('SELECT id,type,at,text,detail,source FROM events WHERE lead_id=? ORDER BY id DESC', id(c.req.param('id')))));

const txt = z.string().max(5000).optional(); const when = z.string().refine(s => !isNaN(Date.parse(s)), 'is not a date'); const money = z.number().nonnegative().nullable();
const Action = z.discriminatedUnion('type', [
  z.object({ type: z.literal('first_dm'), version: z.enum(['A', 'B', 'C']).nullable(), text: txt, account_id: z.number().nullable().optional() }),
  ...(['fu1', 'fu2', 'fu3', 'nudge', 'chase_proposal', 'answered'] as const).map(t => z.object({ type: z.literal(t), text: txt })),
  z.object({ type: z.literal('replied'), reply_type: z.enum(['Positive', 'Neutral', 'Objection', 'Not interested', 'Auto-reply']).nullable(), text: txt }),
  z.object({ type: z.literal('reply_type'), reply_type: z.enum(['Positive', 'Neutral', 'Objection', 'Not interested', 'Auto-reply']) }),
  ...(['followed', 'engaged', 'seen', 'reopen', 'lost'] as const).map(t => z.object({ type: z.literal(t) })),
  z.object({ type: z.literal('call_booked'), at: when }), z.object({ type: z.literal('call_result'), result: z.enum(['Held', 'No-show']) }),
  z.object({ type: z.literal('proposal'), value: money }), z.object({ type: z.literal('won'), value: money }),
  z.object({ type: z.literal('stop'), reason: z.enum(['Skip', 'Do not contact']) }), z.object({ type: z.literal('snooze'), date: z.string().regex(/^\d{4}-\d\d-\d\d$/) }),
  z.object({ type: z.literal('edit'), patch: z.object({ notes: z.string().max(20000), draft: z.string().max(2000).nullable(), name: z.string().min(1).max(200), market: z.string().max(200), account_id: z.number().nullable(), deal_value: money, team: z.string().max(200), angle: z.string().max(100) }).partial().strict() }),
]);
app.post('/api/leads/:id/act', async c => { const a = Action.parse(await c.req.json()) as Act; return c.json(tx(() => act(id(c.req.param('id')), a))); });
app.post('/api/leads/bulk', async c => {
  const b = z.object({ ids: z.array(z.number()).min(1).max(5000), action: Action }).parse(await c.req.json()); const a = b.action as Act;
  if (!['stop', 'snooze', 'edit', 'reopen'].includes(a.type)) throw new Error('That cannot be done in bulk');
  return c.json({ done: tx(() => b.ids.map(i => act(i, a)).length) });
});
app.post('/api/undo/:id', c => c.json({ lead: undo(id(c.req.param('id'))) }));
app.post('/api/import', async c => { const f = (await c.req.parseBody()).file; if (!(f instanceof File)) throw new Error('Choose a file'); return c.json(importFile(f.name, new Uint8Array(await f.arrayBuffer()))); });
app.get('/api/export.csv', c => {
  const rows = all<Record<string, unknown>>('SELECT * FROM leads ORDER BY id'); const k = Object.keys(rows[0] ?? { handle: '' });
  const esc = (v: unknown) => { let s = String(v ?? ''); if (/^[=+@\-\t\r]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s; }; // no spreadsheet formulas
  c.header('Content-Type', 'text/csv; charset=utf-8'); c.header('Content-Disposition', `attachment; filename="outreach-${dayOf(new Date())}.csv"`);
  return c.body('\uFEFF' + [k.join(','), ...rows.map(r => k.map(x => esc(r[x])).join(','))].join('\n'));
});

const SettingsIn = z.object({ days_fu1: z.number().int().min(1).max(60), days_fu2: z.number().int().min(1).max(60), days_fu3: z.number().int().min(1).max(60), days_close: z.number().int().min(1).max(90), days_nudge: z.number().int().min(1).max(60), ramp_per_week: z.number().int().min(0).max(20), ramp_max: z.number().int().min(1).max(100), hour_from: z.number().int().min(0).max(23), hour_to: z.number().int().min(1).max(24), business: z.string().max(100), booking_url: z.string().url().startsWith('http'), my_name: z.string().max(60), ai_model: z.string().regex(/^claude-[a-z0-9-]+$/), start_date: z.string() }).partial().strict();
app.put('/api/settings', async c => { const s = SettingsIn.parse(await c.req.json()); tx(() => { for (const [k, v] of Object.entries(s)) run('INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, JSON.stringify(v)); }); return c.json(getSettings()); });
app.put('/api/templates/:key', async c => { const { text } = z.object({ text: z.string().min(1).max(1000) }).parse(await c.req.json()); run('UPDATE templates SET text=? WHERE key=?', text, c.req.param('key')); return c.json({ ok: true }); });
for (const t of ['snippets', 'knowledge'] as const) {
  const B = z.object({ id: z.number().optional(), title: z.string().min(1).max(200), text: z.string().min(1).max(t === 'knowledge' ? 200_000 : 1000) });
  app.post(`/api/${t}`, async c => { const b = B.parse(await c.req.json()); if (b.id) run(`UPDATE ${t} SET title=?,text=? WHERE id=?`, b.title, b.text, b.id); else run(`INSERT INTO ${t}(title,text) VALUES(?,?)`, b.title, b.text); return c.json({ ok: true }); });
  app.delete(`/api/${t}/:id`, c => { run(`DELETE FROM ${t} WHERE id=?`, id(c.req.param('id'))); return c.json({ ok: true }); });
}
const Acc = z.object({ handle: z.string().transform(s => s.trim().replace(/^@/, '').toLowerCase()).pipe(z.string().regex(/^[a-z0-9._]{1,30}$/)), cap: z.number().int().min(0).max(100), paused_until: z.string().regex(/^\d{4}-\d\d-\d\d$/).nullable() }).partial();
app.post('/api/accounts', async c => { const a = Acc.required({ handle: true }).parse(await c.req.json()); run('INSERT INTO accounts(handle,cap) VALUES(?,?)', a.handle, a.cap ?? 20); return c.json({ ok: true }); });
app.put('/api/accounts/:id', async c => { const a = Acc.parse(await c.req.json()); for (const k of ['handle', 'cap', 'paused_until'] as const) if (a[k] !== undefined) run(`UPDATE accounts SET ${k}=? WHERE id=?`, a[k]!, id(c.req.param('id'))); return c.json({ ok: true }); });
app.put('/api/daily', async c => {
  const d = z.object({ day: z.string().regex(/^\d{4}-\d\d-\d\d$/), account_id: z.number(), followers: z.number().int().nullable().optional(), visits: z.number().int().nullable().optional(), warning: z.string().max(500).nullable().optional() }).parse(await c.req.json());
  run('INSERT OR IGNORE INTO daily(day,account_id) VALUES(?,?)', d.day, d.account_id);
  for (const k of ['followers', 'visits', 'warning'] as const) if (d[k] !== undefined) run(`UPDATE daily SET ${k}=? WHERE day=? AND account_id=?`, d[k]!, d.day, d.account_id);
  return c.json({ ok: true });
});
app.post('/api/instagram/connect', async c => { const { token } = z.object({ token: z.string().trim().min(20).max(2000) }).parse(await c.req.json()); const a = await connect(token); sync(a).catch(() => {}); return c.json({ ok: true }); });
app.post('/api/instagram/:id/disconnect', c => { disconnect(id(c.req.param('id'))); return c.json({ ok: true }); });
app.post('/api/instagram/sync', async c => { const r = await syncAll(); return c.json({ changed: r.reduce((n, x) => n + (x.status === 'fulfilled' ? x.value : 0), 0), errors: r.flatMap(x => x.status === 'rejected' ? [(x.reason as Error).message] : []) }); });
app.get('/api/conversations/:id', c => c.json(all('SELECT * FROM messages WHERE conversation_id=? ORDER BY at', c.req.param('id'))));
app.post('/api/conversations/:id/reply', async c => { const { text } = z.object({ text: z.string().min(1) }).parse(await c.req.json()); await reply(c.req.param('id'), text); return c.json({ ok: true }); });
app.post('/api/conversations/:id/archive', c => { run('UPDATE conversations SET archived_at=? WHERE id=?', new Date().toISOString(), c.req.param('id')); return c.json({ ok: true }); });
app.put('/api/ai/key', async c => { const { key } = z.object({ key: z.string().trim().max(300).nullable() }).parse(await c.req.json()); if (key) secrets.anthropic = key; else delete secrets.anthropic; saveSecrets(); return c.json({ ready: aiReady() }); });
app.post('/api/ai/draft', async c => { const b = z.object({ lead_id: z.number().nullable(), purpose: z.enum(['opener', 'followup', 'reply']), conversation_id: z.string().nullable(), hint: z.string().max(500) }).parse(await c.req.json()); return c.json(await draft(b.lead_id, b.purpose, b.conversation_id, b.hint)); });

const dist = relative(process.cwd(), process.env.DESK_DIST ?? join(import.meta.dirname, '..', 'web', 'dist')) || '.';
app.use('/*', serveStatic({ root: dist })); app.get('/*', serveStatic({ path: 'index.html', root: dist }));
/** Starts on the wanted port, or any free one, reachable from this computer only. */
export async function start(port: number, key = ''): Promise<number> {
  launchKey = key;
  const listen = (p: number) => new Promise<number>((ok, no) => { const srv = serve({ fetch: app.fetch, port: p, hostname: '127.0.0.1' }, i => ok(i.port)); srv.once('error', no); });
  const got = await listen(port).catch((e: NodeJS.ErrnoException) => { if (e.code === 'EADDRINUSE' && key) return listen(0); throw e; });
  hosts.add(`localhost:${got}`).add(`127.0.0.1:${got}`);
  backup(); setInterval(backup, 36e5).unref(); setTimeout(syncAll, 2000); setInterval(syncAll, 60_000);
  return got;
}
