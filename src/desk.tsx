// What a staff phone shows. It never holds sales, dues or phone numbers, because the server does not send them.
import { useEffect, useState } from 'preact/hooks';
import { cleanPhone, dayStart, inr, live, okPhone, sum, type Entry, type Lang, type Pay } from './core';
import { dropCode, joinShop, print } from './cloud';
import { Ic, Pic } from './icons';
import { LANGS, type Key } from './i18n';
import { back, cloud, data, fdate, go, install, installEvt, newDraft, put, replaceAll, route, setS, sheet, swap, t, toast, waiting } from './store';
import { itemsText, Line, openNew, Safe, salon } from './screens';
import { Empty, Field, PinPad, Sheet } from './ui';

export const ownerName = () => data.settings.owner || t('owner');
const counter = () => !cloud?.desk?.staff;
const today = () => { const from = dayStart(Date.now()); return data.entries.filter(e => e.ts >= from).sort((a, b) => b.ts - a.ts); };

/** Opened from the owner's QR. Choosing a language is the only step. */
export function JoinShop({ code }: { code: string }) {
  const [busy, set] = useState(false), [bad, setBad] = useState<Key | ''>('');
  const mine = data.settings.ready && !cloud?.desk, unsent = !!cloud?.desk && waiting.size > 0;
  const start = async (lang: Lang) => { if (busy) return; set(true); setS({ lang }); const r = await joinShop(code, lang); set(false); if (r) setBad(r); else dropCode(); };
  if (!busy && (mine || unsent || bad === 'codeOld')) return <main class="wel cover-bg"><h1>{t(mine ? 'hasKhata' : unsent ? 'waitNet' : 'codeOld')}</h1><button class="btn sun" onClick={dropCode}>{t('ok')}</button></main>;
  return <main class="wel cover-bg"><div class="mark"><Pic n="cut" s={74} /><b>SalonDesk</b></div>
    <h1 class="mid" aria-live="polite">{bad ? t(bad) : <>दुकान का फ़ोन जोड़ें<br /><small>Connect this phone to the salon</small></>}</h1>
    <div class="langs" aria-busy={busy}>{LANGS.map(([k, n, hi]) => <button key={k} lang={k} disabled={busy} onClick={() => start(k)}><b>{n}</b><span>{hi}</span></button>)}</div></main>;
}

export function DeskHome() {
  const list = today(), gear = <button class="ib" onClick={() => sheet('desk')} aria-label={t('settings')}><Ic n="gear" /></button>;
  const foot = <><Safe />{installEvt && <button class="tip" onClick={install}><Ic n="phone" /><span>{t('install')}</span><Ic n="fwd" /></button>}</>;
  if (counter()) {
    const pick = (id: string, lock?: string) => { if (lock) return sheet('who', { id }); newDraft(id); go('new'); };
    return <><header class="cover slim cover-bg"><div class="who"><h1>{salon()}</h1>{gear}</div></header><main class="sheetpage"><section><h2 class="whoask">{t('whoDid')}</h2>
      <div class="names">{live(data.staff).map(s => <button key={s.id} onClick={() => pick(s.id, s.lock)}><i class="ini">{[...s.name][0]}</i><b>{s.name}</b>{s.lock && <Ic n="lock" s={18} />}</button>)}
        <button onClick={() => pick('')}><i class="ini own">{[...ownerName()][0]}</i><b>{ownerName()}</b></button></div></section>
      {list.length > 0 && <section><h2>{t('lastFew')}</h2><ol class="lines">{list.slice(0, 5).map(r => <Line key={r.id} l="entries" r={r} />)}</ol></section>}{foot}</main></>;
  }
  const me = data.staff.find(s => s.id === cloud!.desk!.staff), done = list.filter(e => !e.del);
  return <><header class="cover cover-bg"><div class="who"><h1>{me?.name || salon()}</h1>{gear}</div><p>{t('myWork')}</p><strong class="huge">{inr(sum(done, e => e.total))}</strong>
    <p>{t('nEntries', { n: done.length })} · {fdate(Date.now(), { weekday: 'long', day: 'numeric', month: 'long' })}</p></header>
    <main class="sheetpage">{list.length ? <ol class="lines">{list.map(r => <Line key={r.id} l="entries" r={r} />)}</ol> : <Empty pic="chai"><b>{t('noEntry')}</b></Empty>}{foot}</main>
    <div class="dock"><button class="btn sun" onClick={openNew}><Ic n="plus" />{t('newEntry')}</button></div></>;
}

/** The counter phone asks for this person's PIN, so nobody else writes in their name. */
export function WhoSheet({ id }: { id: string }) {
  const s = data.staff.find(x => x.id === id), [wrong, set] = useState(0), [hold, setHold] = useState(false); if (!s) return null;
  const check = async (p: string) => {
    if (await print(`${cloud!.desk!.id}:${s.id}:${p}`) === s.lock) { newDraft(id); return swap({ p: 'new' }); }
    toast('badPin', true); set(wrong + 1); if (wrong >= 4) { setHold(true); setTimeout(() => { set(0); setHold(false); }, 30000); }
  };
  return <Sheet title={s.name}>{hold ? <p class="ask mid">{t('pinWait')}</p> : <PinPad title={t('enterPin')} done={p => { check(p); }} />}</Sheet>;
}

const WrongBtn = ({ e }: { e: Entry }) => e.del ? null : e.ask ? <p class="mut mid">{t('asked')}</p>
  : <button class="link" onClick={() => { put(['entries', { ...e, ask: 1 }]); toast('asked'); back(); }}>{t('wrongEntry')}</button>;

export function DeskDone({ id }: { id: string }) {
  const e = data.entries.find(x => x.id === id);
  // The counter goes back to the names by itself, ready for the next person.
  useEffect(() => { if (!counter()) return; const x = setTimeout(() => { if (route.sheet === 'done') back(); }, 5000); return () => clearTimeout(x); }, []);
  if (!e) return null;
  return <Sheet title={t('saved')} tone={`done ${e.pay}`}><div class="yes"><span class="big"><Ic n="tick" s={64} /></span><strong>{inr(e.total)}</strong><b>{t(e.pay)}</b></div>{e.wait && <p class="ask mid">{t('waitNote')}</p>}
    <button class="btn sun" onClick={counter() ? back : openNew}>{counter() ? t('ok') : <><Ic n="plus" />{t('newEntry')}</>}</button><WrongBtn e={e} /></Sheet>;
}
export function DeskRec({ id }: { id: string }) {
  const e = data.entries.find(x => x.id === id); if (!e) return null;
  const who = data.staff.find(s => s.id === e.staff)?.name, c = data.customers.find(c => c.id === e.cust)?.name || e.cname;
  return <Sheet title={fdate(e.ts, { hour: 'numeric', minute: '2-digit', hour12: true })}><div class={`recd ${e.del ? 'cutout' : ''}`}><strong>{inr(e.total)}</strong><p>{itemsText(e)} · {t(e.pay)}</p><p class="mut">{[c, who].filter(Boolean).join(' · ')}</p></div>
    {e.wait && !e.del && <p class="ask">{t('waitNote')}</p>}<WrongBtn e={e} /></Sheet>;
}

/** Whose udhaar. Names only: the numbers stay with the owner. */
export function DeskPick({ save }: { save: (p: Pay, cust?: string, who?: { cname: string; cphone: string }) => void }) {
  const [name, setName] = useState(''), [phone, setPhone] = useState(''), [err, setErr] = useState<Key | ''>(''), q = name.trim().toLowerCase();
  const list = live(data.customers).filter(c => !q || c.name.toLowerCase().includes(q)).sort((a, b) => b.u - a.u).slice(0, 8);
  const submit = (e: Event) => { e.preventDefault(); const p = cleanPhone(phone); if (!q) return setErr('needName'); if (p && !okPhone(p)) return setErr('badPhone'); save('udhaar', undefined, { cname: name.trim(), cphone: p }); };
  return <Sheet title={t('whichCust')}><p class="mut">{t('waitNote')}</p><form onSubmit={submit} class="stack">
    <Field label={t('name')} value={name} onInput={(e: any) => { setName(e.target.value); setErr(''); }} maxLength={40} aria-invalid={err === 'needName'} />
    <Field label={t('phone')} value={phone} onInput={(e: any) => { setPhone(cleanPhone(e.target.value)); setErr(''); }} type="tel" inputmode="numeric" aria-invalid={err === 'badPhone'} />
    {err && <p class="err" role="alert">{t(err)}</p>}<button class="btn sun">{t('save')}</button></form>
    {list.length > 0 && <><h3>{t('orPick')}</h3><ul class="people">{list.map(c => <li key={c.id}><button class="row" onClick={() => save('udhaar', c.id)}><i class="ini">{[...c.name][0]}</i><span class="what"><b>{c.name}</b>{c.tail && <small>•••• {c.tail}</small>}</span></button></li>)}</ul></>}</Sheet>;
}

export const DeskSettings = () => <Sheet title={t('settings')}><div class="chips big">{LANGS.map(([k, n]) => <button key={k} lang={k} aria-pressed={data.settings.lang === k} onClick={() => setS({ lang: k })}>{n}</button>)}</div>
  <button class="row tog" role="switch" aria-checked={data.settings.voice} onClick={() => setS({ voice: !data.settings.voice })}><Ic n="mic" s={26} /><b>{t('voice')}</b><i /></button>
  <a class="link" href="/privacy" target="_blank" rel="noopener">{t('privacy')}</a><button class="link red" onClick={() => sheet('out')}>{t('leaveShop')}</button></Sheet>;

/** The owner switched this phone off. Anything that never reached them is shown once, so it can be told by mouth. */
export function DeskOff() {
  const left = data.entries.filter(e => waiting.has('0:' + e.id));
  return <main class="wel cover-bg"><h1>{t('deskOff')}</h1>{left.length > 0 && <><p>{t('offLeft', { n: left.length })}</p>
    <ul class="left">{left.map(e => <li key={e.id}>{fdate(e.ts, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })} · {itemsText(e)} · <b>{inr(e.total)}</b> {t(e.pay)}</li>)}</ul></>}
    <button class="btn sun" onClick={() => replaceAll(null)}>{t('ok')}</button></main>;
}
