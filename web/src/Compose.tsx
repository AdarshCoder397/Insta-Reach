import { useState } from 'react';
import { render, type Lead } from '../../shared/logic.ts';
import { api, useDesk } from './store.tsx';
/** Saved replies and AI drafts; picking one fills the message box. Nothing here sends. */
export function Assist({ lead, conv = null, purpose, pick }: { lead: Lead | null; conv?: string | null; purpose: 'opener' | 'followup' | 'reply'; pick: (t: string) => void }) {
  const { s, say, go, act } = useDesk(); const [busy, setBusy] = useState(false); const [hint, setHint] = useState(''); const [out, setOut] = useState<{ options: { label: string; text: string }[]; reply_type: string } | null>(null);
  const run = async () => { setBusy(true); try { setOut(await api('/ai/draft', { lead_id: lead?.id ?? null, purpose, conversation_id: conv, hint })); } catch (e) { say((e as Error).message, true); } setBusy(false); };
  return <div className="assist">
    {purpose === 'reply' && <div className="chips">{s.snippets.map(x => <button key={x.id} className="chip" title={x.text} onClick={() => pick(lead ? render(x.text, lead, s.settings) : x.text.replaceAll('{booking}', s.settings.booking_url).replaceAll('{name}', 'there').replaceAll('{market}', 'your area'))}>{x.title}</button>)}</div>}
    {s.ai ? <div className="row"><input className="grow" aria-label="Direction for the draft" placeholder="Optional direction, e.g. mention their buyer guide" value={hint} onChange={e => setHint(e.target.value)} /><button className="btn" disabled={busy} onClick={run}>{busy ? 'Writing…' : 'Draft with Claude'}</button></div>
      : <button className="link" onClick={() => go('settings')}>Turn on AI drafts</button>}
    {out && <div className="options">{out.options.map((o, i) => <button key={i} onClick={() => pick(o.text)}><b>{o.label}</b>{o.text}</button>)}
      {lead && purpose === 'reply' && out.reply_type !== 'None' && lead.reply_type !== out.reply_type && <button className="link" onClick={() => act(lead.id, { type: 'reply_type', reply_type: out.reply_type }, `Marked ${out.reply_type}`)}>Looks {out.reply_type.toLowerCase()}. Mark it?</button>}</div>}
  </div>;
}
