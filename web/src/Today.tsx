import { useEffect, useMemo, useRef, useState } from 'react';
import { ACTION_LABEL, addDays, autoVersion, dayOf, effectiveCap, goodHour, messageFor, type Act, type QueueItem } from '../../shared/logic.ts';
import { useDesk } from './store.tsx'; import { Ask, copy, count, Empty, fmtDay, LocalClock, openChat } from './ui.tsx'; import { Assist } from './Compose.tsx';
const SENDS = new Set(['first_dm', 'fu1', 'fu2', 'fu3', 'nudge', 'chase_proposal', 'rebook', 'reply']);
export const REPLY_TYPES = ['Positive', 'Neutral', 'Objection', 'Not interested', 'Auto-reply'] as const;

export function Today() {
  const d = useDesk(); const { s, queue, now } = d; const today = dayOf(now); const [sel, setSel] = useState<number | null>(null); const [filter, setFilter] = useState('all');
  const list = queue.filter(q => filter === 'all' || (filter === 'reply' ? q.action === 'reply' : filter === 'new' ? q.action === 'first_dm' : q.action !== 'reply' && q.action !== 'first_dm'));
  const cur = list.find(q => q.lead.id === sel) ?? list[0];
  const curId = cur?.lead.id; useEffect(() => { if (curId) setSel(curId); }, [curId]); // stay on this lead when the list reorders
  const cap = s.accounts.reduce((n, a) => n + effectiveCap(a, s.settings, today), 0);
  const todays = s.leads.filter(l => l.dm_at && dayOf(l.dm_at) === today).length;
  const streak = useMemo(() => { const days = new Set(s.leads.filter(l => l.dm_at).map(l => dayOf(l.dm_at!))); let n = 0, x = days.has(today) ? today : addDays(today, -1); while (days.has(x)) { n++; x = addDays(x, -1); } return n; }, [s.leads, today]);
  const n = { reply: queue.filter(q => q.action === 'reply').length, new: queue.filter(q => q.action === 'first_dm').length, due: 0 }; n.due = queue.length - n.reply - n.new;
  const paused = s.accounts.filter(a => a.paused_until && a.paused_until > today); const awake = s.leads.filter(l => !l.dm_at && !l.stop && goodHour(l, s.settings, now)).length;
  const pct = cap ? Math.min(1, todays / cap) : 0;
  if (!s.leads.length) return <main className="page"><Empty title="Bring in your lead list"><p>Import your spreadsheet and today's queue builds itself.</p><button className="btn primary" onClick={() => d.go('leads')}>Import leads</button></Empty></main>;
  return <main className="page today">
    <header className="daybar">
      <div className="ring" role="img" aria-label={`${todays} of ${cap} new DMs sent today`}><svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="27" /><circle className="on" cx="32" cy="32" r="27" pathLength="100" strokeDasharray={`${pct * 100} 100`} style={pct ? undefined : { opacity: 0 }} /></svg><b>{todays}</b></div>
      <div className="grow"><h1>{queue.length ? `${queue.length} to do` : 'All done for today'}</h1><p>{todays} of {cap} new DMs sent{streak > 1 ? `, ${streak} days in a row` : ''}. {awake} uncontacted leads are in sending hours now.</p></div>
      <div className="tabs" role="group" aria-label="Filter the queue">{([['all', 'All', queue.length], ['reply', 'Replies', n.reply], ['due', 'Follow-ups', n.due], ['new', 'New DMs', n.new]] as const).map(([k, t, c]) => <button key={k} aria-pressed={filter === k} onClick={() => { setFilter(k); setSel(null); }}>{t}<span>{c}</span></button>)}</div>
    </header>
    {paused.map(a => <div className="notice" key={a.id}>New DMs from @{a.handle} are paused until {fmtDay(a.paused_until)}. Replies and follow-ups still show. <button className="link" onClick={() => d.go('settings')}>Change</button></div>)}
    {cur ? <div className="split"><Focus key={cur.lead.id + cur.action} q={cur} next={() => setSel(list[list.indexOf(cur) + 1]?.lead.id ?? null)} nextItem={list[list.indexOf(cur) + 1]} pickNext={(k) => { const i = list.indexOf(cur) + k; if (list[i]) setSel(list[i].lead.id); }} />
      <aside className="upnext" aria-label="Queue"><h2>Up next</h2><ol>{list.slice(0, 60).map(q => <li key={q.lead.id}><button aria-current={q === cur} onClick={() => setSel(q.lead.id)}><span><b>{q.lead.name}</b><small>{q.lead.market}</small></span><em className={'tag ' + q.action}>{ACTION_LABEL[q.action]}</em></button></li>)}</ol></aside></div>
      : <Empty title={filter === 'all' ? 'Nothing left to do' : 'Nothing in this list'}><p>{filter !== 'all' ? 'Try another tab.' : todays >= cap && cap > 0 ? "You reached today's limit. Follow-ups will appear here when they fall due." : 'Import more leads or check back tomorrow.'}</p></Empty>}
  </main>;
}

function Focus({ q, next, nextItem, pickNext }: { q: QueueItem; next: () => void; nextItem?: QueueItem; pickNext: (k: number) => void }) {
  const d = useDesk(); const { s, act, now } = d; const l = q.lead; const sends = SENDS.has(q.action); const first = q.action === 'first_dm';
  const base = (v: string) => messageFor(l, q.action, v, s.templates, s.settings);
  const [ver, setVer] = useState(autoVersion(l)); const [text, setText] = useState(base(ver)); const [opened, setOpened] = useState(false); const [ask, setAsk] = useState<'call' | 'proposal' | 'snooze' | null>(null); const [flow, setFlow] = useState(localStorage.flow === '1');
  const box = useRef<HTMLTextAreaElement>(null); const busy = useRef(false); const acc = s.accounts.find(a => a.id === q.accountId); const edited = first && text !== base(ver);
  const inMsg = s.conversations.find(c => c.lead_id === l.id); const canSendHere = q.action === 'reply' && inMsg && inMsg.last_in_at && now.getTime() - Date.parse(inMsg.last_in_at) < 864e5 && acc?.connected;
  useEffect(() => { const t = box.current; if (t) { t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; } }, [text]);
  const start = async () => { if (!text.trim()) { d.say('Write a message first', true); return; } const p = copy(text); openChat(l); setOpened(true); if (!await p) d.say('Could not copy. Select the message and copy it yourself.', true); };
  const done = async () => {
    if (busy.current) return; busy.current = true;
    const a: Act = first ? { type: 'first_dm', version: edited || l.draft ? null : ver, text, account_id: q.accountId } : q.action === 'reply' || q.action === 'rebook' ? { type: 'answered', text } : { type: q.action as 'fu1', text };
    // open the next chat before awaiting, while the browser still treats this as your click
    const go = flow && nextItem && SENDS.has(nextItem.action) && nextItem.action !== 'reply'; if (go) { const v = autoVersion(nextItem.lead); void copy(messageFor(nextItem.lead, nextItem.action, v, s.templates, s.settings)); openChat(nextItem.lead); sessionStorage.opened = String(nextItem.lead.id); }
    if (await act(l.id, a, `Logged for ${l.name}`)) { if (q.action === 'rebook') await act(l.id, { type: 'snooze', date: addDays(dayOf(now), s.settings.days_nudge) }); next(); } busy.current = false;
  };
  useEffect(() => { if (sessionStorage.opened === String(l.id)) { setOpened(true); delete sessionStorage.opened; } }, [l.id]);
  // the Mac app's Cmd+J, usable from the Instagram window
  useEffect(() => { const h = () => { if (sends && !canSendHere) { opened ? done() : start(); } }; window.addEventListener('desk-next', h); return () => window.removeEventListener('desk-next', h); });
  const later = (n: number) => act(l.id, { type: 'snooze', date: addDays(dayOf(now), n) }, `${l.name} moved to ${n === 1 ? 'tomorrow' : fmtDay(addDays(dayOf(now), n))}`).then(next);
  const stop = (reason: 'Skip' | 'Do not contact') => act(l.id, { type: 'stop', reason }, reason === 'Skip' ? `${l.name} skipped` : `${l.name} will never be messaged`).then(next);
  const chooseVer = (v: string) => { setVer(v); setText(messageFor({ ...l, draft: null }, 'first_dm', v, s.templates, s.settings)); if (l.draft) act(l.id, { type: 'edit', patch: { draft: null } }); };
  useEffect(() => { const h = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || document.querySelector('dialog[open],.drawer') || (e.target as HTMLElement).closest('input,textarea,select,[contenteditable]')) return;
    if (e.key === 'Enter') { if ((e.target as HTMLElement).closest('button,a')) return; if (sends && !canSendHere) { e.preventDefault(); opened ? done() : start(); } }
    else if (e.key === 'e') { e.preventDefault(); box.current?.focus(); } else if (e.key === 's') later(1); else if (e.key === 'x') stop('Skip');
    else if (e.key === 'j' || e.key === 'ArrowDown') { e.preventDefault(); pickNext(1); } else if (e.key === 'k' || e.key === 'ArrowUp') { e.preventDefault(); pickNext(-1); }
    else if (first && '123'.includes(e.key)) { const v = 'ABC'[+e.key - 1]; if (v !== 'C' || l.engaged_at) chooseVer(v); }
  }; window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h); });
  const why = first ? null : q.action === 'reply' ? `Replied ${fmtDay(l.reply_at)}` : q.action === 'run_call' ? `Call ${fmtDay(l.call_at)}` : `Last message ${fmtDay(l.last_out_at)}${q.due && q.due < dayOf(now) ? `, due ${fmtDay(q.due)}` : ''}`;
  return <section className="focus" aria-label={`${ACTION_LABEL[q.action]} for ${l.name}`}>
    <header><div className="grow"><div className="row"><em className={'tag ' + q.action}>{ACTION_LABEL[q.action]}</em>{l.priority === 'First' && <em className="tag gold">Priority</em>}{why && <small>{why}</small>}</div>
      <h2><button onClick={() => d.open(l.id)}>{l.name}</button></h2>
      <p className="meta"><a href={l.profile_url} target="_blank" rel="noreferrer">@{l.handle}</a><span>{l.market}</span>{l.followers != null && <span>{count(l.followers)} followers</span>}{l.team && <span>{l.team}</span>}<LocalClock l={l} now={now} from={s.settings.hour_from} to={s.settings.hour_to} /></p></div></header>
    {l.why_fit && <p className="why">{l.why_fit}</p>}
    {q.action === 'reply' && <div className="theirs">{inMsg?.last_text && inMsg.last_in_at && (!inMsg.last_out_at || inMsg.last_in_at > inMsg.last_out_at) ? <blockquote>{inMsg.last_text}</blockquote> : null}
      <div className="chips" role="group" aria-label="What kind of reply was it?">{REPLY_TYPES.map(t => <button key={t} className="chip" aria-pressed={l.reply_type === t} onClick={() => act(l.id, { type: 'reply_type', reply_type: t }, `Marked ${t}`)}>{t}</button>)}</div></div>}
    {sends && <>
      {first && <div className="versions" role="group" aria-label="Message version">{['A', 'B', 'C'].map((v, i) => <button key={v} aria-pressed={ver === v} disabled={v === 'C' && !l.engaged_at} title={v === 'C' && !l.engaged_at ? 'This one says you liked their post. Mark "Liked a post" first.' : ''} onClick={() => chooseVer(v)}>{v === 'A' ? 'Researched' : v === 'B' ? 'Quick question' : 'Liked your post'} <kbd>{i + 1}</kbd></button>)}{(edited || l.draft) && <small>Edited, so not counted in the A/B/C comparison</small>}</div>}
      <div className="bubble"><textarea ref={box} aria-label="Message" value={text} rows={2} placeholder="Write your reply, or pick a saved one below" onChange={e => setText(e.target.value)} onBlur={() => { if (first && edited && text.trim() && text !== l.draft) act(l.id, { type: 'edit', patch: { draft: text } }); }} /></div>
      {canSendHere ? <div className="row"><button className="btn primary big" onClick={() => { d.go('inbox/' + inMsg!.id); }}>Answer in Inbox</button></div> : <div className="row go">
        <button className={'btn big ' + (opened ? '' : 'primary')} onClick={start}>{opened ? 'Open chat again' : 'Copy and open chat'}{!opened && <kbd>⏎</kbd>}</button>
        <button className={'btn big ' + (opened ? 'primary' : '')} onClick={done}>{opened ? 'Sent, next' : 'Already sent'}{opened && <kbd>⏎</kbd>}</button>
        <label className="check"><input type="checkbox" checked={flow} onChange={e => { setFlow(e.target.checked); localStorage.flow = e.target.checked ? '1' : '0'; }} />Open the next chat automatically</label></div>}
      <Assist lead={l} purpose={q.action === 'reply' ? 'reply' : first ? 'opener' : 'followup'} pick={t => { setText(t); box.current?.focus(); }} /></>}
    {q.action === 'run_call' && <div className="row go"><button className="btn primary big" onClick={() => act(l.id, { type: 'call_result', result: 'Held' }, 'Call logged')}>Call happened</button><button className="btn big" onClick={() => act(l.id, { type: 'call_result', result: 'No-show' }, 'No-show logged')}>No-show</button></div>}
    {q.action === 'send_proposal' && <div className="row go"><button className="btn primary big" onClick={() => setAsk('proposal')}>Proposal sent</button><button className="btn big" onClick={() => act(l.id, { type: 'lost' }, 'Marked lost')}>Not a fit</button></div>}
    {q.action === 'close' && <><p>Three follow-ups and no answer. Close this one out, or try again next month.</p><div className="row go"><button className="btn primary big" onClick={() => act(l.id, { type: 'lost' }, `${l.name} closed out`)}>Close out</button><button className="btn big" onClick={() => later(30)}>Try in 30 days</button></div></>}
    <footer className="row">
      {first && <><button className="btn small" aria-pressed={!!l.followed_at} onClick={() => act(l.id, { type: 'followed' })}>{l.followed_at ? 'Followed ✓' : 'Mark followed'}</button><button className="btn small" aria-pressed={!!l.engaged_at} onClick={() => act(l.id, { type: 'engaged' })}>{l.engaged_at ? 'Liked a post ✓' : 'Liked a post'}</button></>}
      {!first && l.dm_at && !l.reply_at && <button className="btn small" onClick={() => act(l.id, { type: 'replied', reply_type: null }, 'Reply logged')}>They replied</button>}
      {l.reply_at && !l.call_at && <button className="btn small" onClick={() => setAsk('call')}>Book call</button>}
      <span className="grow" /><button className="btn small ghost" onClick={() => later(1)}>Tomorrow <kbd>S</kbd></button><button className="btn small ghost" onClick={() => setAsk('snooze')}>Pick a date</button><button className="btn small ghost" onClick={() => stop('Skip')}>Not a fit <kbd>X</kbd></button><button className="btn small ghost danger" onClick={() => stop('Do not contact')}>Do not contact</button></footer>
    {first && s.accounts.length > 1 && <small className="from">Send from @{acc?.handle}</small>}
    {ask === 'call' && <Ask title={`Call with ${l.name}`} label="Date and time (your time)" type="datetime-local" ok="Book call" close={() => setAsk(null)} done={v => act(l.id, { type: 'call_booked', at: new Date(v).toISOString() }, 'Call booked')} />}
    {ask === 'proposal' && <Ask title="Proposal sent" label="Value in US$ (optional)" type="number" initial="799" ok="Log proposal" close={() => setAsk(null)} done={v => act(l.id, { type: 'proposal', value: v ? +v : null }, 'Proposal logged')} />}
    {ask === 'snooze' && <Ask title="Bring this back on" label="Date" type="date" initial={addDays(dayOf(now), 7)} ok="Set date" close={() => setAsk(null)} done={v => act(l.id, { type: 'snooze', date: v }, `${l.name} moved to ${fmtDay(v)}`).then(next)} />}
  </section>;
}
