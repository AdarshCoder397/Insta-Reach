import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { buildQueue, type Account, type Act, type Lead, type QueueItem, type Settings, type Template } from '../../shared/logic.ts';
export interface Ev { id: number; lead_id: number; type: string; at: string; source: string; account_id: number | null }
export interface Conv { id: string; account_id: number; username: string | null; lead_id: number | null; updated_at: string; last_in_at: string | null; last_out_at: string | null; last_text: string | null; archived_at: string | null }
export interface Doc { id: number; title: string; text: string }
export interface Daily { day: string; account_id: number; followers: number | null; visits: number | null; warning: string | null }
export interface State { leads: Lead[]; accounts: Account[]; settings: Settings; templates: Template[]; snippets: Doc[]; knowledge: Doc[]; daily: Daily[]; events: Ev[]; conversations: Conv[]; ai: boolean }
export async function api<T = any>(path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST'): Promise<T> {
  const form = body instanceof FormData;
  const r = await fetch('/api' + path, { method, headers: { 'x-desk': '1', ...(body !== undefined && !form ? { 'content-type': 'application/json' } : {}) }, body: form ? body : body === undefined ? undefined : JSON.stringify(body) }).catch(() => { throw new Error('The app is not running. Quit Insta-Reach and open it again.'); });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error ?? 'Something went wrong'); return j;
}
interface Toast { id: number; text: string; bad?: boolean; undo?: number }
interface Ctx { s: State; queue: QueueItem[]; now: Date; act: (id: number, a: Act, say?: string) => Promise<boolean>; undoLast: () => void; reload: () => Promise<void>; say: (t: string, bad?: boolean) => void; go: (v: string) => void; view: string; open: (id: number | null) => void; openId: number | null; tryDo: (f: () => Promise<unknown>, ok?: string) => Promise<boolean> }
const C = createContext<Ctx>(null!); export const useDesk = () => useContext(C);
export function Provider({ children }: { children: ReactNode }) {
  const [s, setS] = useState<State | null>(null); const [err, setErr] = useState(''); const [toasts, setToasts] = useState<Toast[]>([]);
  const [view, setView] = useState(location.hash.slice(1) || 'today'); const [openId, open] = useState<number | null>(null); const [now, setNow] = useState(new Date()); const last = useRef<number | null>(null);
  const reload = useCallback(async () => { try { setS(await api<State>('/state')); setErr(''); } catch (e) { setErr((e as Error).message); } }, []);
  useEffect(() => { reload(); const t = setInterval(() => { setNow(new Date()); if (!document.hidden) reload(); }, 30_000); const f = () => { setNow(new Date()); reload(); }; window.addEventListener('focus', f); const h = () => setView(location.hash.slice(1) || 'today'); window.addEventListener('hashchange', h); return () => { clearInterval(t); window.removeEventListener('focus', f); window.removeEventListener('hashchange', h); }; }, [reload]);
  const push = (t: Omit<Toast, 'id'>) => { const id = Math.random(); setToasts(x => [...x.slice(-2), { ...t, id }]); setTimeout(() => setToasts(x => x.filter(y => y.id !== id)), t.bad ? 7000 : 5000); };
  const say = (text: string, bad?: boolean) => push({ text, bad });
  const putLead = (l: Lead) => setS(x => x && { ...x, leads: x.leads.map(y => y.id === l.id ? l : y) });
  const act = async (id: number, a: Act, text?: string) => {
    try { const r = await api<{ lead: Lead; eventId: number }>(`/leads/${id}/act`, a); putLead(r.lead); if (a.type !== 'edit') last.current = r.eventId;
      setS(x => x && { ...x, events: a.type === 'edit' ? x.events : [...x.events, { id: r.eventId, lead_id: id, type: a.type, at: new Date().toISOString(), source: 'you', account_id: r.lead.account_id }] });
      if (text) push({ text, undo: r.eventId }); return true; } catch (e) { say((e as Error).message, true); return false; }
  };
  const undo = async (id: number) => { try { const r = await api<{ lead: Lead }>(`/undo/${id}`, {}); putLead(r.lead); setS(x => x && { ...x, events: x.events.filter(e => e.id !== id) }); setToasts([]); last.current = null; say('Undone'); } catch (e) { say((e as Error).message, true); } };
  const tryDo = async (f: () => Promise<unknown>, ok?: string) => { try { await f(); await reload(); if (ok) say(ok); return true; } catch (e) { say((e as Error).message, true); return false; } };
  const queue = useMemo(() => s ? buildQueue(s.leads, s.accounts, s.settings, now) : [], [s, now]);
  if (!s) return <div className="boot">{err || 'Opening your desk…'}{err && <button className="btn" onClick={reload}>Try again</button>}</div>;
  return <C.Provider value={{ s, queue, now, act, undoLast: () => last.current && undo(last.current), reload, say, go: v => { location.hash = v; }, view, open, openId, tryDo }}>
    {err && <div className="offline" role="alert">{err}</div>}{children}
    <div className="toasts" role="status">{toasts.map(t => <div key={t.id} className={'toast' + (t.bad ? ' bad' : '')}>{t.text}{t.undo && <button onClick={() => undo(t.undo!)}>Undo <kbd>Z</kbd></button>}</div>)}</div>
  </C.Provider>;
}
