import { unzipSync, strFromU8 } from 'fflate';
import { bandFor, tzFor } from '../shared/logic.ts';
import { all, one, run, tx } from './db.ts';

type Cell = { v: string; link?: string };
const unesc = (s: string) => s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
  .replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&apos;', "'").replaceAll('&amp;', '&');
const attr = (s: string, n: string) => { const m = new RegExp(`(?:^|\\s)${n}="([^"]*)"`).exec(s); return m ? unesc(m[1]) : undefined; };
const texts = (s: string) => [...s.replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m => unesc(m[1])).join('');

export function readXlsx(buf: Uint8Array): Map<string, Cell[][]> {
  let total = 0;
  const z = unzipSync(buf, { filter: f => { if (!/\.(xml|rels)$/.test(f.name)) return false; total += f.originalSize; if (total > 200e6) throw new Error('That spreadsheet is too large'); return true; } });
  const get = (p: string) => z[p] ? strFromU8(z[p]) : '';
  const rels = (p: string) => new Map([...get(p).matchAll(/<Relationship\s([^>]*?)\/?>/g)].map(m => [attr(m[1], 'Id')!, attr(m[1], 'Target')!]));
  const shared = [...get('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => texts(m[1]));
  const wbRels = rels('xl/_rels/workbook.xml.rels'); const out = new Map<string, Cell[][]>();
  for (const m of get('xl/workbook.xml').matchAll(/<sheet\s([^>]*?)\/?>/g)) {
    const t = wbRels.get(attr(m[1], 'r:id')!); if (!t) continue;
    const path = t.startsWith('/') ? t.slice(1) : 'xl/' + t; const xml = get(path);
    const links = rels(path.replace(/([^/]+)$/, '_rels/$1.rels')); const rows: Cell[][] = [];
    const pos = (ref: string) => { const r = /^([A-Z]+)(\d+)/.exec(ref)!; return [+r[2] - 1, [...r[1]].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1]; };
    for (const c of xml.matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      if (!c[2]) continue; const [r, col] = pos(attr(c[1], 'r')!); const ty = attr(c[1], 't'); const raw = /<v>([\s\S]*?)<\/v>/.exec(c[2])?.[1];
      (rows[r] ??= [])[col] = { v: ty === 's' ? shared[+raw!] ?? '' : ty === 'inlineStr' ? texts(c[2]) : ty === 'e' ? '' : unesc(raw ?? '') };
    }
    for (const h of xml.matchAll(/<hyperlink\s([^>]*?)\/?>/g)) { const [r, col] = pos(attr(h[1], 'ref')!); const cell = rows[r]?.[col]; if (cell) cell.link = links.get(attr(h[1], 'r:id') ?? ''); }
    out.set(attr(m[1], 'name')!, rows);
  }
  return out;
}
export function readCsv(s: string): Cell[][] {
  const rows: Cell[][] = [[]]; let cur = '', q = false; s = s.replace(/^\uFEFF/, '');
  const head = s.split('\n', 1)[0]; const sep = [',', ';', '\t'].sort((a, b) => head.split(b).length - head.split(a).length)[0];
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === sep || c === '\n') { rows.at(-1)!.push({ v: cur.replace(/\r$/, '') }); cur = ''; if (c === '\n') rows.push([]); }
    else cur += c;
  }
  rows.at(-1)!.push({ v: cur }); return rows;
}

const ALIAS: Record<string, string[]> = {
  handle: ['instagram', 'handle', 'username', 'instagram handle', 'instagram username', 'ig', 'ig handle', 'instagram url', 'profile', 'profile url', 'account'],
  name: ['name or team', 'name', 'full name', 'contact', 'contact name'], priority: ['priority'], batch: ['batch', 'list'], market: ['market', 'city', 'location', 'area'],
  followers: ['followers', 'follower count'], angle: ['dm angle', 'angle'], why_fit: ['why they fit', 'research', 'bio'], first_dm: ['suggested first dm', 'first dm', 'opener', 'message'],
  team: ['team', 'brokerage', 'company'], website: ['website', 'site', 'url'], source_url: ['source'], handle_source: ['handle source'], notes: ['notes'],
  followed_at: ['followed'], engaged_at: ['liked / commented'], dm_at: ['first dm sent'], version: ['version'], seen: ['seen?'], reply_at: ['reply date'], reply_type: ['reply type'],
  fu1_at: ['follow-up 1'], fu2_at: ['follow-up 2'], fu3_at: ['follow-up 3'], call_at: ['call date'], call_result: ['call result'], proposal_at: ['proposal sent'],
  outcome: ['outcome'], outcome_at: ['outcome date'], deal_value: ['deal value ($)', 'deal value'], stop: ['stop', 'do not contact'], override_date: ['next date override'],
};
const ACTIVITY = ['followed_at', 'engaged_at', 'dm_at', 'version', 'seen', 'reply_at', 'reply_type', 'fu1_at', 'fu2_at', 'fu3_at', 'call_at', 'call_result', 'proposal_at', 'outcome', 'outcome_at', 'deal_value', 'override_date'];
const RESEARCH = ['name', 'priority', 'batch', 'market', 'followers', 'angle', 'why_fit', 'first_dm', 'team', 'website', 'source_url', 'handle_source'];
const RESERVED = new Set(['p', 'reel', 'reels', 'stories', 'explore', 'accounts', 'direct', 'tv']);
export function cleanHandle(v: string): string | null {
  const u = /(?:instagram\.com|ig\.me\/m)\/([^/?#\s]+)/i.exec(v)?.[1] ?? v.trim().replace(/^@/, '');
  return /^[a-z0-9._]{1,30}$/i.test(u) && !RESERVED.has(u.toLowerCase()) ? u.toLowerCase() : null;
}
const date = (v: string) => { if (!v) return null; if (/^\d{4,6}(\.\d+)?$/.test(v)) { const d = new Date(Math.round((+v - 25569) * 864e5)); return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 12).toISOString(); } const d = new Date(/^\d{4}-\d\d-\d\d$/.test(v) ? v + 'T12:00' : v); return isNaN(+d) ? null : d.toISOString(); };
const num = (v: string) => { const m = /^([\d.]+)\s*([km])?$/i.exec(v.replace(/[,$\s]/g, '')); return m ? Math.round(+m[1] * (m[2] ? (m[2].toLowerCase() === 'k' ? 1e3 : 1e6) : 1)) : null; };
const http = (v?: string) => v && /^https?:\/\//i.test(v) ? v : '';

export function importFile(name: string, buf: Uint8Array) {
  const sheets = /\.csv$|\.tsv$|\.txt$/i.test(name) ? [readCsv(new TextDecoder().decode(buf))] : [...readXlsx(buf).values()];
  let best: { rows: Cell[][]; at: number; map: Map<string, number> } | null = null;
  for (const rows of sheets) for (let r = 0; r < Math.min(rows.length, 15); r++) {
    const map = new Map<string, number>(); const row = rows[r] ?? [];
    for (const [f, names] of Object.entries(ALIAS)) for (const n of names) { const i = Array.from(row).findIndex(c => c?.v.trim().toLowerCase() === n); if (i >= 0) { map.set(f, i); break; } }
    if (map.has('handle') && (!best || map.size > best.map.size)) best = { rows, at: r, map };
  }
  if (!best) throw new Error('No Instagram username column found. Name one column "Instagram" or "Username".');
  const res = { added: 0, updated: 0, skipped: 0, reasons: [] as string[] }; const { rows, at, map } = best; const seen = new Set<string>();
  tx(() => {
    for (let r = at + 1; r < rows.length; r++) {
      const cell = (f: string) => map.has(f) ? rows[r]?.[map.get(f)!] : undefined; const val = (f: string) => cell(f)?.v.trim() ?? '';
      if (!val('handle')) continue;
      const handle = cleanHandle(val('handle')) ?? cleanHandle(cell('handle')!.link ?? '');
      if (!handle || seen.has(handle)) { res.skipped++; if (res.reasons.length < 5) res.reasons.push(`Row ${r + 1}: ${handle ? 'duplicate @' + handle : 'not a username'}`); continue; }
      seen.add(handle);
      const o: Record<string, string | number | null> = {};
      for (const f of RESEARCH) if (map.has(f) && val(f)) o[f] = f === 'followers' ? num(val(f)) : f === 'website' || f === 'source_url' ? http(cell(f)!.link) || http(val(f)) : val(f);
      if (o.market) o.tz = tzFor(o.market as string);
      if ('followers' in o) o.band = bandFor(o.followers as number | null);
      const stopped = /^(do not contact|yes|true)$/i.test(val('stop')) ? 'Do not contact' : val('stop') === 'Skip' ? 'Skip' : null;
      const old = one<{ id: number; stop: string | null }>('SELECT id,stop FROM leads WHERE handle=?', handle);
      if (old) { // research refreshes, your activity never does; an opt-out can only be added
        if (stopped === 'Do not contact') o.stop = stopped;
        const k = Object.keys(o); if (k.length) run(`UPDATE leads SET ${k.map(x => x + '=?')} WHERE id=?`, ...k.map(x => o[x]), old.id); res.updated++; continue;
      }
      for (const f of ACTIVITY) if (val(f)) o[f] = f === 'seen' ? +/yes/i.test(val(f)) : f === 'deal_value' ? num(val(f)) : f.endsWith('_at') || f === 'override_date' ? date(val(f)) : val(f);
      o.last_out_at = [o.dm_at, o.fu1_at, o.fu2_at, o.fu3_at].filter(Boolean).sort().at(-1) as string ?? null;
      o.needs_reply = +(!!o.reply_at && !/Not interested|Auto-reply/.test(String(o.reply_type)) && !o.call_at && !o.outcome && !o.proposal_at);
      Object.assign(o, { handle, name: o.name || handle, notes: val('notes'), stop: stopped, profile_url: `https://www.instagram.com/${handle}/` });
      if (o.dm_at) o.account_id = one<{ id: number }>('SELECT id FROM accounts ORDER BY id LIMIT 1')?.id ?? null;
      const k = Object.keys(o); run(`INSERT INTO leads(${k}) VALUES(${k.map(() => '?')})`, ...k.map(x => o[x])); res.added++;
    }
  });
  return { ...res, total: all('SELECT id FROM leads').length };
}
