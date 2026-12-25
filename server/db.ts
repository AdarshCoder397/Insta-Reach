import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { apply, DEFAULT_SETTINGS, dayOf, effectiveCap, type Account, type Act, type Lead, type Settings, type Template } from '../shared/logic.ts';
import { SEED_KNOWLEDGE, SEED_SNIPPETS, SEED_TEMPLATES } from './seed.ts';

export const DATA = process.env.DESK_DATA ?? join(import.meta.dirname, '..', 'data');
mkdirSync(DATA, { recursive: true, mode: 0o700 });
const file = join(DATA, 'outreach.db');
export const db = new DatabaseSync(file);
chmodSync(file, 0o600);
db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS accounts(id INTEGER PRIMARY KEY, handle TEXT NOT NULL UNIQUE COLLATE NOCASE, cap INTEGER NOT NULL DEFAULT 20, paused_until TEXT, ig_id TEXT, last_sync_at TEXT, last_error TEXT, token_expires TEXT, followers INTEGER);
CREATE TABLE IF NOT EXISTS leads(id INTEGER PRIMARY KEY, handle TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL DEFAULT '', profile_url TEXT NOT NULL DEFAULT '',
 priority TEXT NOT NULL DEFAULT 'Standard', batch TEXT NOT NULL DEFAULT '', market TEXT NOT NULL DEFAULT '', tz TEXT NOT NULL DEFAULT 'America/New_York', followers INTEGER, band TEXT NOT NULL DEFAULT 'Unknown',
 angle TEXT NOT NULL DEFAULT '', why_fit TEXT NOT NULL DEFAULT '', first_dm TEXT NOT NULL DEFAULT '', team TEXT NOT NULL DEFAULT '', website TEXT NOT NULL DEFAULT '', source_url TEXT NOT NULL DEFAULT '', handle_source TEXT NOT NULL DEFAULT '',
 account_id INTEGER REFERENCES accounts(id), followed_at TEXT, engaged_at TEXT, dm_at TEXT, version TEXT, seen INTEGER NOT NULL DEFAULT 0, reply_at TEXT, reply_type TEXT,
 fu1_at TEXT, fu2_at TEXT, fu3_at TEXT, last_out_at TEXT, needs_reply INTEGER NOT NULL DEFAULT 0, call_at TEXT, call_result TEXT, proposal_at TEXT, proposal_followup_at TEXT, deal_value REAL,
 outcome TEXT, outcome_at TEXT, stop TEXT, override_date TEXT, notes TEXT NOT NULL DEFAULT '', draft TEXT);
CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY, lead_id INTEGER NOT NULL REFERENCES leads(id), type TEXT NOT NULL, at TEXT NOT NULL, text TEXT, detail TEXT, before TEXT NOT NULL, source TEXT NOT NULL DEFAULT 'you', account_id INTEGER);
CREATE INDEX IF NOT EXISTS ev_lead ON events(lead_id, id);
CREATE TABLE IF NOT EXISTS conversations(id TEXT PRIMARY KEY, account_id INTEGER NOT NULL, igsid TEXT, username TEXT, lead_id INTEGER, updated_at TEXT, last_in_at TEXT, last_out_at TEXT, archived_at TEXT);
CREATE TABLE IF NOT EXISTS messages(id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, dir TEXT NOT NULL, text TEXT NOT NULL, at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS ms_conv ON messages(conversation_id, at);
CREATE TABLE IF NOT EXISTS templates(key TEXT PRIMARY KEY, label TEXT NOT NULL, stage TEXT NOT NULL, text TEXT NOT NULL, pos INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS snippets(id INTEGER PRIMARY KEY, title TEXT NOT NULL, text TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS knowledge(id INTEGER PRIMARY KEY, title TEXT NOT NULL, text TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS daily(day TEXT NOT NULL, account_id INTEGER NOT NULL, followers INTEGER, visits INTEGER, warning TEXT, PRIMARY KEY(day, account_id));`);

export const all = <T>(q: string, ...p: SQLInputValue[]) => db.prepare(q).all(...p).map(r => ({ ...r })) as T[];
export const one = <T>(q: string, ...p: SQLInputValue[]) => { const r = db.prepare(q).get(...p); return r ? { ...r } as T : undefined; };
export const run = (q: string, ...p: SQLInputValue[]) => db.prepare(q).run(...p);
export function tx<T>(f: () => T): T { db.exec('BEGIN IMMEDIATE'); try { const r = f(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } }

if (!one('SELECT 1 FROM settings LIMIT 1')) tx(() => {
  for (const [k, v] of Object.entries({ ...DEFAULT_SETTINGS, start_date: dayOf(new Date()) })) run('INSERT INTO settings VALUES(?,?)', k, JSON.stringify(v));
  SEED_TEMPLATES.forEach((t, i) => run('INSERT INTO templates VALUES(?,?,?,?,?)', t.key, t.label, t.stage, t.text, i));
  for (const t of SEED_SNIPPETS) run('INSERT INTO snippets(title,text) VALUES(?,?)', t.title, t.text);
  for (const t of SEED_KNOWLEDGE) run('INSERT INTO knowledge(title,text) VALUES(?,?)', t.title, t.text);
  run("INSERT INTO accounts(handle,cap) VALUES('yourhandle',20)");
});

// Tokens and keys live outside the database so exports and backups never contain them.
const secretFile = join(DATA, 'secrets.json');
interface Secrets { tokens: Record<string, { token: string; expires: string; refreshed: string }>; anthropic?: string }
export const secrets: Secrets = existsSync(secretFile) ? JSON.parse(readFileSync(secretFile, 'utf8')) : { tokens: {} };
export function saveSecrets() { const t = secretFile + '.tmp'; writeFileSync(t, JSON.stringify(secrets), { mode: 0o600 }); renameSync(t, secretFile); }

export const getSettings = (): Settings => ({ ...DEFAULT_SETTINGS, ...Object.fromEntries(all<{ key: string; value: string }>('SELECT * FROM settings').map(r => [r.key, JSON.parse(r.value)])) });
export const getAccounts = (): Account[] => all<Account>('SELECT id,handle,cap,paused_until,last_sync_at,last_error,token_expires,followers FROM accounts ORDER BY id').map(a => ({ ...a, connected: !!secrets.tokens[a.id] }));
export const getTemplates = () => all<Template>('SELECT key,label,stage,text FROM templates ORDER BY pos');
export const getLead = (id: number) => { const l = one<Lead>('SELECT * FROM leads WHERE id=?', id); if (!l) throw new Error('Lead not found'); return l; };

const COLS = new Set(all<{ name: string }>('PRAGMA table_info(leads)').map(c => c.name));
function write(id: number, patch: Record<string, unknown>) {
  const k = Object.keys(patch); if (!k.length) return;
  for (const x of k) if (!COLS.has(x) || x === 'id') throw new Error('Unknown field ' + x);
  run(`UPDATE leads SET ${k.map(x => x + '=?').join(',')} WHERE id=?`, ...k.map(x => patch[x] as SQLInputValue), id);
}
/** The single way anything happens to a lead: change the fields and keep what they were, for history and undo. */
export function act(id: number, a: Act, at = new Date().toISOString(), source = 'you') {
  const l = getLead(id);
  if (source === 'you' && a.type === 'first_dm') {
    const acc = getAccounts().find(x => x.id === (a.account_id ?? l.account_id)); const today = dayOf(at);
    if (acc?.paused_until && acc.paused_until > today) throw new Error(`New DMs are paused until ${acc.paused_until}`);
    if (acc) {
      const n = all<{ dm_at: string }>('SELECT dm_at FROM leads WHERE account_id=? AND dm_at IS NOT NULL', acc.id).filter(x => dayOf(x.dm_at) === today).length;
      if (n >= effectiveCap(acc, getSettings(), today)) throw new Error(`Daily limit reached for @${acc.handle}. Raise it in Settings if you want to continue.`);
    }
  }
  const patch = apply(l, a, at) as Record<string, unknown>;
  const before = Object.fromEntries(Object.keys(patch).map(k => [k, l[k as keyof Lead]]));
  const { type, ...rest } = a as Act & { text?: string }; const { text, ...detail } = rest as Record<string, unknown> & { text?: string };
  write(id, patch);
  const ev = run('INSERT INTO events(lead_id,type,at,text,detail,before,source,account_id) VALUES(?,?,?,?,?,?,?,?)', id, type, at, text ?? null, JSON.stringify(detail), JSON.stringify(before), source, (patch.account_id as number) ?? l.account_id);
  return { lead: getLead(id), eventId: Number(ev.lastInsertRowid) };
}
export function undo(eventId: number) {
  const e = one<{ id: number; lead_id: number; before: string }>('SELECT * FROM events WHERE id=?', eventId); if (!e) throw new Error('Nothing to undo');
  if (one('SELECT 1 FROM events WHERE lead_id=? AND id>?', e.lead_id, e.id)) throw new Error('Something newer happened to this lead, so this can no longer be undone');
  tx(() => { write(e.lead_id, JSON.parse(e.before)); run('DELETE FROM events WHERE id=?', e.id); });
  return getLead(e.lead_id);
}

export function backup() {
  const dir = join(DATA, 'backups'); mkdirSync(dir, { recursive: true, mode: 0o700 });
  const out = join(dir, `outreach-${dayOf(new Date())}.db`);
  if (existsSync(out)) return;
  db.prepare('VACUUM INTO ?').run(out); chmodSync(out, 0o600);
  for (const f of readdirSync(dir).filter(f => /^outreach-\d{4}-\d\d-\d\d\.db$/.test(f)).sort().slice(0, -14)) rmSync(join(dir, f));
}
