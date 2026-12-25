import { useEffect, useRef, useState, type ReactNode } from 'react';
import { hourIn, type Lead } from '../../shared/logic.ts';
const P: Record<string, string> = {
  today: 'M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1M12 8.500a3.500 3.500 0 1 0 0 7 3.500 3.500 0 0 0 0-7',
  inbox: 'M4 13l2.500-8h11L20 13v6H4zM4 13h5l1 2.500h4l1-2.500h5', pipeline: 'M4 5h4v14H4zM10 5h4v9h-4zM16 5h4v6h-4z', leads: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01', results: 'M4 20h16M7 16v-5M12 16V6M17 16v-8',
  playbook: 'M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11', settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4', search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14M16 16l4 4', x: 'M6 6l12 12M18 6L6 18', send: 'M20 4L4 11l6 2.500L13 20z', check: 'M5 12.500l4.500 4.500L19 7.500',
};
export const Icon = ({ n, size = 18 }: { n: string; size?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={P[n]} /></svg>;
export const fmtDay = (v: string | null, y = false) => v ? new Date(v.length === 10 ? v + 'T12:00' : v).toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(y ? { year: 'numeric' } : {}) }) : '';
export const fmtTime = (v: string) => new Date(v).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
export const localTime = (l: Lead, now: Date) => now.toLocaleTimeString('en-US', { timeZone: l.tz, hour: 'numeric', minute: '2-digit' });
export const count = (n: number | null) => n == null ? '' : n >= 1000 ? (n / 1000).toFixed(n < 10000 ? 1 : 0).replace(/\.0$/, '') + 'K' : String(n);
export const LocalClock = ({ l, now, from, to }: { l: Lead; now: Date; from: number; to: number }) => { const h = hourIn(l.tz, now); const ok = h >= from && h < to; return <span className={'clock' + (ok ? ' ok' : '')} title={ok ? 'Good time to message' : 'Outside your sending hours for this lead'}><i />{localTime(l, now)}{ok ? '' : ' (off hours)'}</span>; };
export function openChat(l: Lead) { const w = 480, h = Math.min(860, screen.availHeight); const x = window.screenX + window.outerWidth; window.open(`https://ig.me/m/${encodeURIComponent(l.handle)}`, 'desk-instagram', `popup,width=${w},height=${h},left=${Math.min(x, screen.availWidth - w)},top=${window.screenY}`); }
export async function copy(t: string) { try { await navigator.clipboard.writeText(t); return true; } catch { return false; } }
export function Modal({ title, children, close, wide }: { title: string; children: ReactNode; close: () => void; wide?: boolean }) {
  const r = useRef<HTMLDialogElement>(null); useEffect(() => { r.current?.showModal(); }, []);
  return <dialog ref={r} className={wide ? 'wide' : ''} onClose={close} onClick={e => e.target === r.current && r.current.close()}><header><h2>{title}</h2><button className="icon" aria-label="Close" onClick={() => r.current?.close()}><Icon n="x" /></button></header>{children}</dialog>;
}
export function Ask({ title, label, type, initial = '', ok, done, close }: { title: string; label: string; type: 'date' | 'datetime-local' | 'number' | 'text'; initial?: string; ok: string; done: (v: string) => void; close: () => void }) {
  const [v, set] = useState(initial);
  return <Modal title={title} close={close}><form onSubmit={e => { e.preventDefault(); done(v); close(); }}><label className="field">{label}<input autoFocus type={type} min={type === 'number' ? 0 : undefined} required={type !== 'number'} value={v} onChange={e => set(e.target.value)} /></label><div className="row end"><button className="btn primary">{ok}</button></div></form></Modal>;
}
export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => <div className="empty"><h3>{title}</h3>{children}</div>;
