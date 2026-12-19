// For the owner: staff phones, entries that need a yes, and the cash check at the end of the day.
import { useEffect, useState } from 'preact/hooks';
import qrcode from 'qrcode-generator';
import { agree, checked, dayKey, dayOf, dayWork, drawer, inr, live, odd, sum, waitingFor, waLink, type Entry } from './core';
import { invite, loadPhones, phones, unlink } from './cloud';
import { Ic, Wa } from './icons';
import type { Key } from './i18n';
import { back, cloud, data, emit, fdate, go, put, route, sheet, t, toast } from './store';
import { itemsText, Line, salon } from './screens';
import { ownerName } from './desk';
import { Empty, Pad, Sheet, Top } from './ui';

const staffName = (id?: string) => id ? data.staff.find(s => s.id === id)?.name || '?' : ownerName();
const time = (ts: number) => fdate(ts, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
/** Which phone wrote it, in words. */
export const via = (e: Entry) => !e.by ? '' : e.by[0] === 'c' ? t('viaCounter') : t('viaPhone', { n: staffName(e.staff) });
/** What the owner should look at twice. */
export const flags = (e: Entry) => { const o = odd(e); return [o.list !== undefined && t('listWas', { a: inr(o.list) }), o.late && t('cameLate'), e.ask && !e.del && t('askTag')].filter(Boolean) as string[]; };
export const anyStaff = () => live(data.staff).length > 0 || data.entries.some(e => e.by);

// ── Yes or no ──
export const sayYes = (e: Entry) => { const a = agree(data, e); a.customer ? put(['customers', a.customer], ['entries', a.entry]) : put(['entries', a.entry]); toast('saved'); };
export const strikeOut = (e: Entry) => { put(['entries', { ...e, del: 1 }]); toast('struck'); };
export const keepIt = (e: Entry) => { const { ask, ...rest } = e; put(['entries', rest]); toast('saved'); };

function Req({ e, yes, on }: { e: Entry; yes: Key; on: () => void }) {
  const c = data.customers.find(c => c.id === e.cust), owes = e.pay === 'udhaar';
  return <li class="card"><div class="hd"><span class="what"><b>{owes ? c?.name || e.cname : itemsText(e)}</b><small>{owes ? itemsText(e) : t(e.pay)} · {staffName(e.staff)}</small><small>{time(e.ts)}</small>
    {e.wait && !c && <small>{[t('newCust'), e.cphone].filter(Boolean).join(' · ')}</small>}{flags({ ...e, ask: undefined }).map(f => <small key={f} class="flag">{f}</small>)}</span><b class={`amt2 ${e.pay}`}>{inr(e.total)}</b></div>
    <div class="duo"><button class="btn line" onClick={() => strikeOut(e)}>{t('strike')}</button><button class="btn cash" onClick={on}>{t(yes)}</button></div></li>;
}
export function CheckPage() {
  const w = waitingFor(data);
  return <><Top title={t('check')} /><main class="sheetpage">
    {w.udhaar.length > 0 && <section><h2>{t('udhaarAsk')}</h2><ul class="reqs">{w.udhaar.map(e => <Req key={e.id} e={e} yes="yesOk" on={() => sayYes(e)} />)}</ul></section>}
    {w.asks.length > 0 && <section><h2>{t('removeAsk')}</h2><ul class="reqs">{w.asks.map(e => <Req key={e.id} e={e} yes="keepIt" on={() => keepIt(e)} />)}</ul></section>}
    {w.days.length > 0 && <section><h2>{t('closeDay')}</h2><ul class="people">{w.days.map(([k, list]) => <li key={k}><button class="row" onClick={() => go('close', k)}><Ic n="book" s={28} /><span class="what"><b>{fdate(dayOf(k), { weekday: 'long', day: 'numeric', month: 'long' })}</b><small>{t('nEntries', { n: list.length })}</small></span><b class="amt2">{inr(sum(list, e => e.total))}</b><Ic n="fwd" /></button></li>)}</ul></section>}
    {!w.udhaar.length && !w.asks.length && !w.days.length && <Empty pic="chai"><b>{t('nothingWaits')}</b></Empty>}</main></>;
}

// ── Closing the day ──
/** Typed on the page but not saved yet. Kept outside the page, because the number pad opens over it. */
let form: { key: string; start?: number; out?: number; cash?: number } = { key: '' };
const formOf = (key: string) => form.key === key ? form : form = { key };

export function ClosePage() {
  const key = route.a || dayKey(Date.now()), f = formOf(key), from = dayOf(key), x = drawer(data, from, f.start, f.out), cash = f.cash ?? x.done?.cash, diff = cash === undefined ? 0 : cash - x.should;
  const people = dayWork(data, from), fresh = people.flatMap(p => p.list).filter(e => !checked(e)), w = waitingFor(data), asks = [...w.udhaar, ...w.asks].filter(e => dayKey(e.ts) === key).length;
  const typed = f.start !== undefined || f.out !== undefined || f.cash !== undefined;
  const close = () => {
    put(...fresh.map((e): ['entries', Entry] => ['entries', { ...e, ok: 1 }]), ['closes', { id: key, start: x.start, out: x.out, should: x.should, ...(cash !== undefined && { cash }) }]);
    toast('dayClosed'); form = { key: '' }; back();
  };
  const row = (k: Key, v: number, what?: 'start' | 'out', cls = 'sub') => <div class={cls}><dt>{t(k)}</dt><dd>{what ? <button class="price" onClick={() => sheet('drawer', { day: key, what })}>{inr(v)}<Ic n="pen" s={18} /></button> : inr(v)}</dd></div>;
  return <><Top title={fdate(from, { weekday: 'short', day: 'numeric', month: 'long' })} /><main class="sheetpage">
    {asks > 0 && <button class="tip warn" onClick={() => go('check')}><Ic n="udhaar" /><span>{t('waitN', { n: asks })}</span><Ic n="fwd" /></button>}
    <section class="reqs"><h2>{t('dayWork')}</h2>{people.map(p => <details key={p.staff} class="card" open={p.list.some(e => !checked(e) && flags(e).length > 0)}>
      <summary class="hd"><i class="ini">{[...staffName(p.staff)][0]}</i><span class="what"><b>{staffName(p.staff)}</b><small>{t('nEntries', { n: p.list.length })}</small></span><b class="amt2">{inr(p.total)}</b><Ic n="fwd" s={22} /></summary>
      <ol class="lines">{p.list.map(r => <Line key={r.id} l="entries" r={r} />)}</ol></details>)}
      {!people.length && <p class="mut">{t('noWork')}</p>}</section>
    <section class="card"><h2>{t('drawer')}</h2><dl class="sums">{row('startCash', x.start, 'start')}{row('cashIn', x.cash)}{row('outCash', x.out, 'out')}{row('shouldBe', x.should, undefined, 'fin')}</dl>
      {cash !== undefined && <div class={`match ${!diff ? '' : diff < 0 ? 'short' : 'over'}`} role="status"><span>{t('counted', { a: inr(cash) })}</span><b>{!diff ? <><Ic n="tick" s={22} />{t('cashOk')}</> : t(diff < 0 ? 'cashShort' : 'cashExtra', { a: inr(Math.abs(diff)) })}</b></div>}
      <button class="btn line" onClick={() => sheet('drawer', { day: key, what: 'cash' })}><Ic n="rupee" />{t('countIt')}</button>{x.upi > 0 && <p class="mut">{t('upiCheck', { a: inr(x.upi) })}</p>}</section>
    {x.done && !fresh.length && !typed ? <p class="safe ok"><Ic n="tick" s={20} />{t('dayClosed')}</p> : <button class="btn sun" onClick={close}><Ic n="tick" />{t('closeOk')}</button>}</main></>;
}
export function DrawerSheet({ what, day }: { what: 'start' | 'out' | 'cash'; day: string }) {
  const f = formOf(day), x = drawer(data, dayOf(day), f.start, f.out);
  return <Sheet title={t(what === 'start' ? 'startCash' : what === 'out' ? 'outCash' : 'countIt')}><Pad start={what === 'cash' ? f.cash ?? x.done?.cash ?? 0 : x[what]}
    foot={v => <button class="btn sun" onClick={() => { form = { ...f, [what]: v }; emit(); back(); }}>{t('ok')}</button>} /></Sheet>;
}

// ── Staff phones ──
export function PhoneRow({ staff }: { staff: string }) {
  const mine = phones?.filter(p => p.staff === staff) || [];
  const add = () => { if (cloud && !cloud.lost) return sheet('link', { staff }); toast('needOnline', true); go('backup'); };
  return <>{mine.map(p => <div key={p.id} class="linked"><Ic n="phone" /><span class="what"><b>{t('connected')}</b><small>{t('lastSeen', { d: time(p.seen) })}</small></span><button class="link red" onClick={() => sheet('unlink', { id: p.id })}>{t('switchOff')}</button></div>)}
    {(!mine.length || !staff) && <button class="btn line" onClick={add}><Ic n="phone" />{t(staff ? 'connect' : 'connectCounter')}</button>}</>;
}
export function CounterCard() {
  useEffect(() => { loadPhones(); }, []);
  return <section class="card"><h2>{t('counter')}</h2><p class="mut">{t('counterWhy')}</p><PhoneRow staff="" /></section>;
}
export const unlinkPhone = async (id: string) => { const ok = await unlink(id); toast(ok ? 'saved' : 'waitNet', !ok); back(); };

/** Shows the QR and waits until the other phone has used it. */
export function LinkSheet({ staff }: { staff: string }) {
  const [url, set] = useState(''), [bad, setBad] = useState<Key | ''>(''), [done, setDone] = useState(false), name = staff ? staffName(staff) : t('counter');
  useEffect(() => {
    let on = true, timer = 0, n = 0;
    invite(staff).then(i => {
      if (!on) return; set(`${location.origin}/#j=${i.code}`);
      const look = async () => { await loadPhones(); if (!on) return; if (phones?.some(p => p.id === i.id)) return setDone(true); if (++n < 200) timer = window.setTimeout(look, 3000); };
      timer = window.setTimeout(look, 3000);
    }, e => { if (on) setBad(e === 'many' ? 'manyPhones' : 'waitNet'); });
    return () => { on = false; clearTimeout(timer); };
  }, []);
  if (done) return <Sheet title={name}><div class="yes cash"><span class="big"><Ic n="tick" s={64} /></span><b>{t('linked')}</b></div><button class="btn sun" onClick={back}>{t('ok')}</button></Sheet>;
  if (bad) return <Sheet title={name}><p class="ask">{t(bad)}</p><button class="btn line" onClick={back}>{t('ok')}</button></Sheet>;
  let svg = ''; if (url) { const q = qrcode(0, 'M'); q.addData(url); q.make(); svg = q.createSvgTag({ cellSize: 4, margin: 8, scalable: true }); }
  return <Sheet title={name}><p class="ask mid">{staff ? t('scanStaff', { n: name }) : t('scanCounter')}</p><div class="qr"><div role="img" aria-label="QR" dangerouslySetInnerHTML={{ __html: svg }} /></div><p class="mut mid">{t('scanOnce')}</p>
    {url && <a class="btn wa" target="_blank" rel="noopener" href={waLink('', t('w_link', { s: salon(), l: url }))}><Wa />{t('sendLink')}</a>}</Sheet>;
}
