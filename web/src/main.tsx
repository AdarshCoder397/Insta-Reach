import { createRoot } from 'react-dom/client'; import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'; import '@fontsource-variable/manrope'; import './app.css';
import { Provider, useDesk } from './store.tsx'; import { Icon } from './ui.tsx'; import { stage } from '../../shared/logic.ts';
import { Today } from './Today.tsx'; import { Inbox } from './Inbox.tsx'; import { Pipeline } from './Pipeline.tsx'; import { Leads } from './Leads.tsx'; import { Results } from './Results.tsx'; import { Playbook } from './Playbook.tsx'; import { Settings } from './Settings.tsx'; import { Drawer } from './Drawer.tsx';
const V = { today: ['Today', Today], inbox: ['Inbox', Inbox], pipeline: ['Pipeline', Pipeline], leads: ['Leads', Leads], results: ['Results', Results], playbook: ['Playbook', Playbook], settings: ['Settings', Settings] } as const;
/** One broken screen shows a message instead of blanking the whole app. */
class Guard extends Component<{ children: ReactNode }, { e: Error | null }> {
  state = { e: null as Error | null }; static getDerivedStateFromError(e: Error) { return { e }; }
  render() { return this.state.e ? <main className="page"><div className="empty"><h3>This screen hit a problem</h3><p>Your data is safe. {this.state.e.message}</p><button className="btn" onClick={() => location.reload()}>Reload</button></div></main> : this.props.children; }
}
function App() {
  const { view, go, queue, openId, undoLast, s } = useDesk(); const [cmd, setCmd] = useState(false); const k = (view.split('/')[0] in V ? view.split('/')[0] : 'today') as keyof typeof V; const View = V[k][1];
  useEffect(() => { document.title = queue.length ? `(${queue.length}) Insta-Reach` : 'Insta-Reach'; }, [queue.length]);
  useEffect(() => { const h = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key === 'k') { e.preventDefault(); setCmd(x => !x); } else if (e.key === 'z' && !e.metaKey && !e.ctrlKey && !(e.target as HTMLElement).closest('input,textarea,select')) undoLast(); }; window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h); });
  const replies = queue.filter(q => q.action === 'reply').length; const before = useRef(replies);
  useEffect(() => { if (replies > before.current && document.hidden && s.accounts.some(a => a.connected)) new Notification('New reply', { body: `${replies} ${replies === 1 ? 'person is' : 'people are'} waiting for an answer` }); before.current = replies; }, [replies]);
  return <div className="app"><nav aria-label="Main"><div className="brand"><img src="/icon.svg" alt="" width="28" height="28" /><span>{s.settings.business}</span></div>{(Object.keys(V) as (keyof typeof V)[]).map(x => <a key={x} href={'#' + x} aria-current={k === x ? 'page' : undefined}><Icon n={x} /><span>{V[x][0]}</span>{x === 'inbox' && replies > 0 && s.accounts.some(a => a.connected) && <b>{replies}</b>}</a>)}<button className="find" onClick={() => setCmd(true)}><Icon n="search" /><span>Find</span><kbd>⌘K</kbd></button></nav><Guard key={k}><View /></Guard>{openId && <Drawer key={openId} id={openId} />}{cmd && <Command close={() => setCmd(false)} go={go} />}</div>;
}
function Command({ close, go }: { close: () => void; go: (v: string) => void }) {
  const { s, open } = useDesk(); const [q, setQ] = useState(''); const [i, setI] = useState(0);
  const r = useMemo(() => { const w = q.toLowerCase().trim(); return [...Object.entries(V).filter(([, v]) => v[0].toLowerCase().includes(w)).map(([k, v]) => ({ k, t: v[0], x: 'Go to', f: () => go(k) })), ...(w ? s.leads.filter(l => `${l.name} ${l.handle} ${l.market}`.toLowerCase().includes(w)).slice(0, 12).map(l => ({ k: 'l' + l.id, t: l.name, x: `@${l.handle}, ${stage(l)}`, f: () => open(l.id) })) : [])]; }, [q, s.leads]);
  return <div className="cmd" onClick={e => e.target === e.currentTarget && close()}><div role="dialog" aria-label="Find"><input autoFocus aria-label="Find a lead or page" placeholder="Find a lead or page" value={q} onChange={e => { setQ(e.target.value); setI(0); }} onKeyDown={e => { if (e.key === 'Escape') close(); else if (e.key === 'ArrowDown') { e.preventDefault(); setI(Math.min(i + 1, r.length - 1)); } else if (e.key === 'ArrowUp') { e.preventDefault(); setI(Math.max(0, i - 1)); } else if (e.key === 'Enter' && r[i]) { e.preventDefault(); close(); r[i].f(); } }} /><ul>{r.map((x, n) => <li key={x.k}><button aria-current={n === i} onMouseEnter={() => setI(n)} onClick={() => { close(); x.f(); }}><b>{x.t}</b><small>{x.x}</small></button></li>)}{!r.length && <li className="muted pad">No match</li>}</ul></div></div>;
}
if (navigator.userAgent.includes('Electron')) document.documentElement.classList.add('mac');
createRoot(document.getElementById('root')!).render(<Provider><App /></Provider>);
