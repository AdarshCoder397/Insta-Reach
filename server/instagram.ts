// Meta's official Instagram API with Instagram Login. Reads conversations and replies inside the 24h window; it cannot start chats.
import { inferFromMessage, isReply } from '../shared/logic.ts';
import { act, all, getLead, getSettings, getTemplates, one, run, saveSecrets, secrets, tx } from './db.ts';
const HOST = process.env.IG_API_BASE ?? 'https://graph.instagram.com'; const V = 'v27.0'; const DAY = 864e5;

class IgError extends Error { code: number; constructor(m: string, code: number) { super(m); this.code = code; } }
async function call<T>(token: string, path: string, params: Record<string, string> = {}, body?: unknown): Promise<T> {
  const u = new URL(HOST + path); for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  const r = await fetch(u, { method: body ? 'POST' : 'GET', signal: AbortSignal.timeout(20_000), headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({})) as T & { error?: { message?: string; code?: number } };
  if (!r.ok || j.error) throw new IgError(j.error?.code === 190 ? 'Instagram access has expired. Reconnect this account in Settings.' : j.error?.message ?? `Instagram returned ${r.status}`, j.error?.code ?? r.status);
  return j;
}
type Me = { user_id: string; username: string; followers_count?: number };
export async function connect(token: string) {
  const r = await call<Me & { data?: Me[] }>(token, `/${V}/me`, { fields: 'user_id,username,followers_count' }); const me = r.data?.[0] ?? r;
  if (!me.username || !me.user_id) throw new Error('Instagram did not return an account for that token');
  await call(token, `/${V}/me/conversations`, { platform: 'instagram', limit: '1' }); // proves message access before saving
  const existing = one<{ id: number }>('SELECT id FROM accounts WHERE handle=? OR ig_id=?', me.username, me.user_id) ?? one<{ id: number }>("SELECT id FROM accounts WHERE handle='yourhandle'");
  const id = existing?.id ?? Number(run('INSERT INTO accounts(handle) VALUES(?)', me.username).lastInsertRowid);
  const expires = new Date(Date.now() + 60 * DAY).toISOString();
  run('UPDATE accounts SET handle=?,ig_id=?,followers=?,token_expires=?,last_error=NULL,last_sync_at=NULL WHERE id=?', me.username, me.user_id, me.followers_count ?? null, expires, id);
  secrets.tokens[id] = { token, expires, refreshed: new Date().toISOString() }; saveSecrets(); return id;
}
export function disconnect(id: number) { delete secrets.tokens[id]; saveSecrets(); run('UPDATE accounts SET token_expires=NULL,last_error=NULL WHERE id=?', id); }

async function refresh(id: number) {
  const s = secrets.tokens[id]; if (Date.now() - Date.parse(s.refreshed) < 7 * DAY) return;
  const u = new URL(HOST + '/refresh_access_token'); u.searchParams.set('grant_type', 'ig_refresh_token'); u.searchParams.set('access_token', s.token);
  const r = await fetch(u, { signal: AbortSignal.timeout(20_000) }); if (!r.ok) return; // still valid; tried again next sync
  const j = await r.json() as { access_token: string; expires_in: number }; const expires = new Date(Date.now() + j.expires_in * 1000).toISOString();
  secrets.tokens[id] = { token: j.access_token, expires, refreshed: new Date().toISOString() }; saveSecrets(); run('UPDATE accounts SET token_expires=? WHERE id=?', expires, id);
}
type Msg = { id: string; created_time: string; from?: { id: string; username?: string }; to?: { data: { id: string; username?: string }[] }; message?: string };
type Conv = { id: string; updated_time: string; messages?: { data: Msg[] } };
const iso = (t: string) => new Date(/^\d+$/.test(t) ? +t * (t.length > 11 ? 1 : 1000) : t.replace(/([+-]\d\d)(\d\d)$/, '$1:$2')).toISOString();

function store(accId: number, igId: string, handle: string, c: Conv) {
  const isMe = (p?: { id: string; username?: string }) => !!p && (p.id === igId || p.username?.toLowerCase() === handle.toLowerCase());
  const msgs = (c.messages?.data ?? []).map(m => ({ ...m, at: iso(m.created_time), out: isMe(m.from) })).sort((a, b) => a.at.localeCompare(b.at));
  const other = msgs.flatMap(m => m.out ? m.to?.data ?? [] : m.from ? [m.from] : []).find(p => !isMe(p)); let changed = 0;
  tx(() => {
    const lead = other?.username ? one<{ id: number }>('SELECT id FROM leads WHERE handle=?', other.username) : undefined;
    run(`INSERT INTO conversations(id,account_id,igsid,username,lead_id,updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET igsid=COALESCE(excluded.igsid,igsid),username=COALESCE(excluded.username,username),lead_id=COALESCE(excluded.lead_id,lead_id),updated_at=excluded.updated_at`,
      c.id, accId, other?.id ?? null, other?.username ?? null, lead?.id ?? null, iso(c.updated_time));
    for (const m of msgs) {
      if (!run('INSERT OR IGNORE INTO messages VALUES(?,?,?,?,?)', m.id, c.id, m.out ? 'out' : 'in', m.message || '[attachment]', m.at).changes) continue;
      changed++;
      if (!lead) continue;
      const l = getLead(lead.id); const a = inferFromMessage(l, m.out ? 'out' : 'in', m.at, m.message ?? '', getTemplates(), getSettings());
      if (a?.type === 'first_dm') a.account_id = accId;
      if (a) act(lead.id, a, m.at, 'instagram');
      else if (m.out && isReply(l)) run('UPDATE leads SET last_out_at=MAX(COALESCE(last_out_at,?),?) WHERE id=?', m.at, m.at, lead.id);
    }
    run(`UPDATE conversations SET last_in_at=(SELECT MAX(at) FROM messages WHERE conversation_id=?1 AND dir='in'), last_out_at=(SELECT MAX(at) FROM messages WHERE conversation_id=?1 AND dir='out') WHERE id=?1`, c.id);
  });
  return changed;
}
const busy = new Map<number, Promise<number>>();
export function sync(id: number): Promise<number> {
  const p = busy.get(id) ?? doSync(id).finally(() => busy.delete(id)); busy.set(id, p); return p;
}
async function doSync(id: number) {
  const s = secrets.tokens[id]; if (!s) return 0;
  const a = one<{ ig_id: string; handle: string }>('SELECT ig_id,handle FROM accounts WHERE id=?', id)!; let changed = 0;
  try {
    await refresh(id); const { token } = secrets.tokens[id]; let after = '';
    for (let page = 0; page < 5; page++) {
      const r = await call<{ data: Conv[]; paging?: { cursors?: { after?: string }; next?: string } }>(token, `/${V}/me/conversations`, { platform: 'instagram', fields: 'id,updated_time', limit: '50', ...(after ? { after } : {}) });
      const fresh = r.data.filter(c => one<{ updated_at: string }>('SELECT updated_at FROM conversations WHERE id=?', c.id)?.updated_at !== iso(c.updated_time));
      for (const c of fresh) {
        const m = await call<Conv>(token, `/${V}/${encodeURIComponent(c.id)}`, { fields: 'id,updated_time,messages{id,created_time,from,to,message}' });
        changed += store(id, a.ig_id, a.handle, { ...c, ...m, updated_time: c.updated_time }); await new Promise(r => setTimeout(r, HOST.includes('localhost') ? 0 : 550)); // stay near 2 calls a second
      }
      after = r.paging?.next ? r.paging.cursors?.after ?? '' : ''; if (!after || !fresh.length) break;
    }
    run('UPDATE accounts SET last_sync_at=?,last_error=NULL WHERE id=?', new Date().toISOString(), id); return changed;
  } catch (e) { run('UPDATE accounts SET last_error=? WHERE id=?', (e as Error).message, id); throw e; }
}
export async function reply(convId: string, text: string) {
  const c = one<{ account_id: number; igsid: string; lead_id: number | null; last_in_at: string | null }>('SELECT * FROM conversations WHERE id=?', convId); if (!c) throw new Error('Conversation not found');
  const s = secrets.tokens[c.account_id]; if (!s) throw new Error('This account is not connected');
  if (!text.trim()) throw new Error('Write a message first'); if (Buffer.byteLength(text) > 1000) throw new Error('Instagram allows about 1,000 characters per message');
  if (!c.last_in_at || Date.now() - Date.parse(c.last_in_at) > DAY) throw new Error('The 24-hour reply window has closed. Send this one from Instagram.');
  if (c.lead_id && getLead(c.lead_id).stop === 'Do not contact') throw new Error('This person is marked Do not contact');
  const r = await call<{ message_id: string }>(s.token, `/${V}/me/messages`, {}, { recipient: { id: c.igsid }, message: { text } }); const at = new Date().toISOString();
  tx(() => {
    run('INSERT OR IGNORE INTO messages VALUES(?,?,?,?,?)', r.message_id, convId, 'out', text, at); run('UPDATE conversations SET last_out_at=? WHERE id=?', at, convId);
    if (c.lead_id) act(c.lead_id, { type: 'answered', text }, at, 'desk');
  });
}
export const syncAll = () => Promise.allSettled(all<{ id: number }>('SELECT id FROM accounts').filter(a => secrets.tokens[a.id]).map(a => sync(a.id)));
