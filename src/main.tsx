import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { registerSW } from 'virtual:pwa-register';
import qrcode from 'qrcode-generator';
import '@fontsource/mukta/latin-500.css'; import '@fontsource/mukta/latin-700.css'; import '@fontsource/mukta/devanagari-500.css'; import '@fontsource/mukta/devanagari-700.css';
import '@fontsource/baloo-2/latin-700.css'; import '@fontsource/baloo-2/devanagari-700.css';
import './style.css';
import { cleanPhone, due, inr, live, makeBackup, okPhone, parseVoice, readBackup, upiLink, type Data, type Entry, type Jama, type Kharcha, type Pay, type Staff } from './core';
import { SPEECH, type Key } from './i18n';
import { Ic, Pic, Wa } from './icons';
import { CheckPage, ClosePage, DrawerSheet, flags, keepIt, LinkSheet, sayYes, unlinkPhone, via } from './check';
import { check, chooseJoin, code, dropJoin, eraseAll, finishSignIn, foundShop, restoreFile, signOut } from './cloud';
import { DeskDone, DeskHome, DeskOff, DeskPick, DeskRec, DeskSettings, JoinShop, WhoSheet } from './desk';
import { back, checkPinReset, cloud, data, draft, emit, fdate, go, isLocked, label, leave, load, note, put, route, say, setDraft, setPin, setS, sheet, swap, t, toast, useApp } from './store';
import { canSpeak, chosen, cust, CustPage, draftTotal, hello, Hisaab, Home, itemsText, More, NewEntry, Offers, openNew, Rates, Safe, salon, SettingsPage, SignIn, StaffPage, StockPage, Udhaar, Welcome } from './screens';
import { Field, Lock, Pad, PinPad, Sheet, Top } from './ui';

// ── Writing an entry ──
function save(pay: Pay, custId?: string, who?: { cname: string; cphone: string }) {
  const total = draftTotal();
  const [id] = put(['entries', { ts: Date.now(), items: chosen(), total, pay, ...(draft.staff && { staff: draft.staff }), ...(custId && { cust: custId }), ...who, ...(cloud?.desk && pay === 'udhaar' && { wait: 1 as const }) }]);
  if (draft.staff !== data.settings.lastStaff) setS({ lastStaff: draft.staff });
  say(t(`said_${pay}`, { a: total })); navigator.vibrate?.(40);
  leave({ p: 'home', sheet: 'done', sa: { id } });
}
const pay = (p: Pay) => p === 'udhaar' ? sheet('pick', { mode: 'udhaar' }) : p === 'upi' && data.settings.upi ? sheet('qr') : save(p);
const entry = (id: string) => data.entries.find(e => e.id === id);
const billLink = (e: Entry) => { const c = cust(e.cust); return c?.phone ? hello(c, t('w_bill', { s: salon(), a: inr(e.total) })) : ''; };
const BillBtn = ({ e }: { e: Entry }) => { const l = billLink(e); return l ? <a class="btn wa" href={l} target="_blank" rel="noopener"><Wa />{t('sendBill')}</a> : <button class="btn wa" onClick={() => sheet('pick', { mode: 'bill', entry: e.id })}><Wa />{t('sendBill')}</button>; };

function Done({ id }: { id: string }) {
  const e = entry(id); if (!e) return null;
  return <Sheet title={t('saved')} tone={`done ${e.pay}`}><div class="yes"><span class="big"><Ic n="tick" s={64} /></span><strong>{inr(e.total)}</strong><b>{t(e.pay)}{cust(e.cust) ? ` · ${cust(e.cust)!.name}` : ''}</b></div>
    <BillBtn e={e} /><button class="btn sun" onClick={openNew}><Ic n="plus" />{t('newEntry')}</button>
    <button class="link" onClick={() => { put(['entries', { ...e, del: 1 }]); toast('struck'); back(); }}>{t('strike')}</button></Sheet>;
}

/** One record from the notebook. It can be struck out, never secretly erased: the line stays visible. */
function RecSheet({ l, id }: { l: 'entries' | 'jama' | 'kharcha'; id: string }) {
  const r = (data[l] as (Entry | Jama | Kharcha)[]).find(x => x.id === id); if (!r) return null;
  const e = l === 'entries' ? r as Entry : null, amt = e ? e.total : (r as Jama).amt, c = cust((r as Entry).cust), st = data.staff.find(s => s.id === (r as Entry).staff);
  const flip = () => { const { del, ...rest } = r; put([l, del ? rest : { ...rest, del: 1 }] as any); toast(del ? 'saved' : 'struck'); back(); };
  return <Sheet title={fdate(r.ts, { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' })}><div class={`recd ${r.del ? 'cutout' : ''}`}><strong>{inr(amt)}</strong><p>{e ? itemsText(e) : l === 'jama' ? t('repaid') : t(`k_${(r as Kharcha).k}` as Key)}</p>{(c || st || e?.cname) && <p class="mut">{[c?.name || e?.cname, st?.name].filter(Boolean).join(' · ')}</p>}{e?.by && <p class="mut">{via(e)}</p>}{e && flags(e).map(f => <p key={f} class="flag">{f}</p>)}</div>
    {e && !e.del && e.wait && <button class="btn cash" onClick={() => { sayYes(e); back(); }}><Ic n="tick" />{t('yesOk')}</button>}
    {e && !e.del && e.ask && <button class="btn cash" onClick={() => { keepIt(e); back(); }}><Ic n="tick" />{t('keepIt')}</button>}
    {e && !e.del && !e.old && !e.wait && <BillBtn e={e} />}<button class="btn line" onClick={flip}><Ic n={r.del ? 'undo' : 'x'} />{t(r.del ? 'unstrike' : 'strike')}</button></Sheet>;
}

function Pick({ mode, entry: eid, cust: cid }: { mode: 'udhaar' | 'bill' | 'old' | 'phone'; entry?: string; cust?: string }) {
  const known = cust(cid), [name, setName] = useState(known?.name || ''), [phone, setPhone] = useState(''), [err, setErr] = useState<Key | ''>('');
  const list = live(data.customers).filter(c => (!name.trim() || c.name.toLowerCase().includes(name.trim().toLowerCase())) && (!phone || c.phone.includes(phone)) && (mode !== 'bill' || c.phone)).sort((a, b) => b.u - a.u).slice(0, 8);
  const use = (id: string) => {
    if (mode === 'udhaar') return save('udhaar', id);
    if (mode === 'old') return sheet('old', { cust: id });
    if (mode === 'bill') { const e = entry(eid!)!; put(['entries', { ...e, cust: id }]); window.open(billLink(entry(eid!)!), '_blank', 'noopener'); return back(); }
    const c = cust(id)!; window.open(hello(c, t('w_due', { s: salon(), a: inr(due(data, id)) })), '_blank', 'noopener'); back();
  };
  const submit = (e: Event) => {
    e.preventDefault(); const p = cleanPhone(phone), need = mode === 'bill' || mode === 'phone';
    if (!name.trim()) return setErr('needName'); if ((p || need) && !okPhone(p)) return setErr('badPhone');
    if (known) { put(['customers', { ...known, name: name.trim(), phone: p }]); return use(known.id); }
    const same = p && live(data.customers).find(c => c.phone === p);
    use(same ? same.id : put(['customers', { name: name.trim(), phone: p }])[0]);
  };
  const contacts = (navigator as any).contacts;
  const grab = async () => { try { const [c] = await contacts.select(['name', 'tel']); if (c) { setName(c.name?.[0] || name); setPhone(cleanPhone(c.tel?.[0] || '')); setErr(''); } } catch { /* they closed the list */ } };
  return <Sheet title={t(mode === 'udhaar' ? 'whichCust' : mode === 'old' ? 'oldDue' : 'billTo')}><form onSubmit={submit} class="stack">
    {contacts?.select && <button type="button" class="btn line" onClick={grab}><Ic n="people" />{t('fromContacts')}</button>}
    <Field label={t('name')} value={name} onInput={(e: any) => { setName(e.target.value); setErr(''); }} maxLength={40} aria-invalid={err === 'needName'} />
    <Field label={t('phone')} value={phone} onInput={(e: any) => { setPhone(cleanPhone(e.target.value)); setErr(''); }} type="tel" inputmode="numeric" aria-invalid={err === 'badPhone'} />
    {err && <p class="err" role="alert">{t(err)}</p>}<button class="btn sun">{t(mode === 'udhaar' ? 'save' : 'next')}</button></form>
    {!known && list.length > 0 && <><h3>{t('orPick')}</h3><ul class="people">{list.map(c => <li key={c.id}><button class="row" onClick={() => use(c.id)}><i class="ini">{[...c.name][0]}</i><span class="what"><b>{c.name}</b><small>{c.phone || ' '}</small></span>{due(data, c.id) > 0 && <b class="owe">{inr(due(data, c.id))}</b>}</button></li>)}</ul></>}</Sheet>;
}

function Qr() {
  const total = draftTotal(), q = qrcode(0, 'M'); q.addData(upiLink(data.settings.upi, salon(), total)); q.make();
  return <Sheet title={t('scanPay')}><div class="qr"><strong>{inr(total)}</strong><div role="img" aria-label="UPI QR" dangerouslySetInnerHTML={{ __html: q.createSvgTag({ cellSize: 4, margin: 8, scalable: true }) }} /><small>{data.settings.upi}</small></div><p class="mut mid">{t(cloud?.desk ? 'deskUpi' : 'checkMoney')}</p><button class="btn upi" onClick={() => save('upi')}><Ic n="tick" />{t('gotMoney')}</button></Sheet>;
}

function Voice() {
  const [heard, setHeard] = useState(''), over = useRef(false);
  useEffect(() => {
    if (!canSpeak || !navigator.onLine) { toast('micOff', true); return back(); }
    const W = window as any, r = new (W.SpeechRecognition || W.webkitSpeechRecognition)(); let text = '';
    r.lang = SPEECH[data.settings.lang]; r.interimResults = true; r.maxAlternatives = 1;
    const stop = (k?: Key) => { if (over.current) return; over.current = true; if (k) toast(k, true); back(); };
    r.onresult = (e: any) => { text = [...e.results].map((x: any) => x[0].transcript).join(' '); setHeard(text); };
    r.onerror = (e: any) => stop(/not-allowed|service|network|audio/.test(e.error) ? 'micOff' : 'notHeard');
    r.onend = () => {
      const p = parseVoice(text, live(data.services)); if (!p.items.length && !p.amount) return stop('notHeard');
      setDraft({ items: Object.fromEntries(p.items.map(i => [i.id, i.n])), total: p.amount ?? null, pay: p.pay }); stop();
    };
    try { speechSynthesis?.cancel(); r.start(); } catch { stop('micOff'); }
    return () => { over.current = true; r.abort(); };
  }, []);
  return <Sheet title={t('listening')} tone="voice"><span class="pulse"><Ic n="mic" s={56} /></span><p class="heard" aria-live="polite">{heard || t('sayLike')}</p></Sheet>;
}

const KINDS = ['blade', 'chai', 'light', 'rent', 'staff', 'other'] as const;
function KharchaSheet({ k: k0, staff: s0 }: { k?: string; staff?: string }) {
  const [k, setK] = useState(k0), [st, setSt] = useState(s0), staff = live(data.staff);
  if (!k) return <Sheet title={t('onWhat')}><div class="tiles">{KINDS.filter(x => x !== 'staff' || staff.length).map(x => <div key={x} class="tile"><button onClick={() => setK(x)}><Pic n={x === 'other' ? 'bag' : x} s={54} /><b>{t(`k_${x}`)}</b></button></div>)}</div></Sheet>;
  if (k === 'staff' && !st) return <Sheet title={t('k_staff')}><ul class="people">{staff.map(s => <li key={s.id}><button class="row" onClick={() => setSt(s.id)}><i class="ini">{[...s.name][0]}</i><span class="what"><b>{s.name}</b></span></button></li>)}</ul></Sheet>;
  return <Sheet title={t(`k_${k}` as Key) + (st ? ` · ${staff.find(s => s.id === st)?.name || ''}` : '')}><Pad foot={v => <button class="btn sun" disabled={!v} onClick={() => { put(['kharcha', { ts: Date.now(), k, amt: v, ...(st && { staff: st }) }]); toast('saved'); back(); }}>{t('save')}</button>} /></Sheet>;
}
function JamaSheet({ cust: c }: { cust: string }) {
  const owed = due(data, c), take = (v: number, p: 'cash' | 'upi') => { if (v > owed) return toast({ text: t('overDue', { a: inr(owed) }) }, true); put(['jama', { ts: Date.now(), cust: c, amt: v, pay: p }]); say(t(`said_${p}`, { a: v })); toast('saved'); back(); };
  return <Sheet title={t('howMuch')}><Pad start={owed} foot={v => <div class="duo">{(['cash', 'upi'] as const).map(p => <button key={p} class={`btn ${p}`} disabled={!v} onClick={() => take(v, p)}>{t(p)}</button>)}</div>} /></Sheet>;
}

function StaffForm({ id }: { id?: string }) {
  const s = data.staff.find(x => x.id === id), [name, set] = useState(s?.name || ''), [cut, setCut] = useState(s?.cut ?? 40), [pin, setCode] = useState(s?.pin || '');
  const save = (e: Event) => {
    e.preventDefault(); if (!name.trim()) return toast('needName', true); if (pin && pin.length < 4) return toast('pinShort', true);
    const { pin: _, ...was } = s || {} as Partial<Staff>; put(['staff', { ...was, name: name.trim(), cut, ...(pin && { pin }) }]); toast('saved'); back();
  };
  return <Sheet title={s ? s.name : t('addStaff')}><form class="stack" onSubmit={save}>
    <Field label={t('name')} value={name} onInput={(e: any) => set(e.target.value)} maxLength={30} /><div class="field"><span>{t('cut')}</span><span class="step wide"><button type="button" aria-label="−5" onClick={() => setCut(Math.max(0, cut - 5))}><Ic n="minus" /></button><b>{cut}%</b><button type="button" aria-label="+5" onClick={() => setCut(Math.min(100, cut + 5))}><Ic n="plus" /></button></span></div>
    <Field label={t('deskPin')} hint={t('deskPinWhy')} value={pin} onInput={(e: any) => setCode(e.target.value.replace(/\D/g, '').slice(0, 4))} inputmode="numeric" />
    <button class="btn sun">{t('save')}</button>{s && <button type="button" class="link red" onClick={() => sheet('drop', { l: 'staff', id: s.id })}>{t('remove')}</button>}</form></Sheet>;
}
function NameNumber({ kind }: { kind: 'svc' | 'stock' }) {
  const [name, set] = useState(''), [n, setN] = useState(''), svc = kind === 'svc';
  return <Sheet title={t(svc ? 'addSvc' : 'stock')}><form class="stack" onSubmit={e => {
    e.preventDefault(); if (!name.trim()) return toast('needName', true); if (svc && !+n) return toast({ text: t('price') + '?' }, true);
    put(svc ? ['services', { name: name.trim(), icon: 'other', price: +n, sort: Math.max(0, ...data.services.map(s => s.sort)) + 1 }] : ['stock', { name: name.trim(), qty: +n, low: 2 }]); toast('saved'); back();
  }}><Field label={t(svc ? 'svcName' : 'itemName')} value={name} onInput={(e: any) => set(e.target.value)} maxLength={30} /><Field label={t(svc ? 'price' : 'itemQty')} value={n} onInput={(e: any) => setN(e.target.value.replace(/\D/g, '').slice(0, 6))} inputmode="numeric" /><button class="btn sun">{t('save')}</button></form></Sheet>;
}
function PinSheet() { const [first, set] = useState(''); return <Sheet title={t('pin')}><PinPad key={first ? 1 : 0} title={t(first ? 'again' : 'setPin')} done={p => { if (!first) return set(p); if (p !== first) return false; setPin(p); toast('saved'); back(); }} /></Sheet>; }
const Ask = ({ title, text, yes, on }: { title: string; text: string; yes: Key; on: () => void }) => <Sheet title={title}>{text && <p class="ask">{text}</p>}<div class="duo"><button class="btn line" onClick={back}>{t('cancel')}</button><button class="btn red" onClick={on}>{t(yes)}</button></div></Sheet>;

// ── Backup ──
let incoming: Data | null = null;
async function pickFile(e: any) { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; incoming = readBackup(await f.text()); incoming ? sheet('restore') : toast('badFile', true); }
export const RestoreBtn = ({ cls }: { cls: string }) => <label class={cls}><input type="file" accept=".json,application/json" onChange={pickFile} />{t('restore')}</label>;
async function sendBackup() {
  const f = new File([makeBackup(data, Date.now())], `salondesk-${new Date().toLocaleDateString('en-CA')}.json`, { type: 'application/json' });
  try {
    if (matchMedia('(pointer:coarse)').matches && navigator.canShare?.({ files: [f] })) await navigator.share({ files: [f], title: f.name });
    else { const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
    setS({ backed: Date.now() }); toast('saved');
  } catch (x: any) { if (x?.name !== 'AbortError') toast('notSaved', true); }
}
const Backup = () => <><Top title={t('backup')} /><main class="sheetpage"><section class="card"><h2>{t('signTitle')}</h2>{cloud && !cloud.lost ? <><Safe /><p class="mail">{cloud.email}</p><button class="link" onClick={() => sheet('out')}>{t('signOut')}</button></> : <><p>{t(cloud ? 'signAgain' : 'signWhy')}</p>{cloud && <p class="mail">{cloud.email}</p>}<SignIn text={t('signIn')} /></>}<a class="link" href="/privacy" target="_blank" rel="noopener">{t('privacy')}</a></section>
  <section class="card"><h2>{t('fileTitle')}</h2><p>{t(cloud ? 'fileWhy' : 'backupWhy')}</p>{!!data.settings.backed && <p class="mut">{t('lastBackup', { d: fdate(data.settings.backed, { day: 'numeric', month: 'long' }) })}</p>}<button class="btn line" onClick={sendBackup}><Ic n="book" />{t('makeBackup')}</button></section><RestoreBtn cls="btn line" /></main></>;

/** This phone has entries and the Google account already has a khata: ask once, in plain words. */
function Join() {
  const [f] = useState(foundShop); useEffect(() => dropJoin, []); if (!f) return null;
  return <Sheet title={t('joinTitle')}><p class="ask">{t('joinAsk', { s: f.name, n: f.mine })}</p><button class="btn sun" onClick={() => chooseJoin(true)}><Ic n="plus" />{t('joinYes')}</button>
    <button class="btn line" onClick={() => chooseJoin(false)}>{t('joinNo')}</button><p class="mut mid">{t('joinLoss', { n: f.mine })}</p></Sheet>;
}

function Sheets() {
  const a = route.sa || {};
  if (cloud?.desk) switch (route.sheet) {
    case 'done': return <DeskDone key={a.id} id={a.id} />; case 'rec': return <DeskRec id={a.id} />; case 'pick': return <DeskPick save={save} />; case 'who': return <WhoSheet key={a.id} id={a.id} />; case 'desk': return <DeskSettings />;
    case 'out': return <Ask title={t('leaveShop')} text={t('sureLeave')} yes="ok" on={signOut} />; case 'qr': case 'voice': case 'total': break; default: return null;
  }
  switch (route.sheet) {
    case 'done': return <Done key={a.id} id={a.id} />; case 'rec': return <RecSheet {...a} />; case 'pick': return <Pick {...a} />; case 'qr': return <Qr />; case 'voice': return <Voice />;
    case 'total': return <Sheet title={t('total')}><Pad start={draftTotal()} foot={v => <button class="btn sun" disabled={!v} onClick={() => { setDraft({ total: v }); back(); }}>{t('ok')}</button>} /></Sheet>;
    case 'old': return <Sheet title={`${t('oldDueShort')} · ${cust(a.cust)?.name || ''}`}><Pad foot={v => <button class="btn sun" disabled={!v} onClick={() => { put(['entries', { ts: Date.now(), items: [], total: v, pay: 'udhaar', cust: a.cust, old: 1 }]); toast('saved'); back(); }}>{t('save')}</button>} /></Sheet>;
    case 'price': { const s = data.services.find(x => x.id === a.id); return s ? <Sheet title={label(s)}><Pad start={s.price} foot={v => <button class="btn sun" disabled={!v} onClick={() => { put(['services', { ...s, price: v }]); toast('saved'); back(); }}>{t('save')}</button>} /></Sheet> : null; }
    case 'jama': return <JamaSheet {...a} />; case 'kharcha': return <KharchaSheet {...a} />; case 'staff': return <StaffForm {...a} />; case 'svc': return <NameNumber kind="svc" />; case 'stock': return <NameNumber kind="stock" />; case 'pin': return <PinSheet />;
    case 'drawer': return <DrawerSheet key={a.what} {...a} />; case 'link': return <LinkSheet {...a} />; case 'unlink': return <Ask title={t('switchOff')} text={t('sureOff')} yes="ok" on={() => unlinkPhone(a.id)} />;
    case 'drop': { const x = (data as any)[a.l].find((r: any) => r.id === a.id); return x ? <Ask title={label(x)} text="" yes="remove" on={() => { put([a.l, { ...x, del: 1 }] as any); back(); }} /> : null; }
    case 'restore': return <Ask title={t('restore')} text={t(cloud && data.settings.ready ? 'sureFill' : 'sureRestore')} yes="ok" on={() => { if (incoming) restoreFile(incoming).then(ok => ok && toast('saved')); incoming = null; leave({ p: 'home' }); }} />;
    case 'out': return <Ask title={t('signOut')} text={t('sureOut')} yes="ok" on={signOut} />; case 'join': return <Join />;
    case 'erase': return <Ask title={t('erase')} text={t(cloud ? 'sureEraseAll' : 'sureErase')} yes="erase" on={eraseAll} />;
  }
  return null;
}

// ── App ──
const PAGES: Record<string, () => any> = { home: Home, new: () => <NewEntry pay={pay} />, udhaar: Udhaar, cust: CustPage, hisaab: Hisaab, more: More, staff: StaffPage, rates: Rates, stock: StockPage, offers: Offers, backup: Backup, settings: SettingsPage, check: CheckPage, close: ClosePage };
const TABS: [string, string, Key][] = [['home', 'book', 'khata'], ['udhaar', 'udhaar', 'udhaar'], ['new', 'plus', 'newEntry'], ['hisaab', 'chart', 'hisaab'], ['more', 'grid', 'more']];
const tab = (p: string) => p === 'new' ? openNew() : p === route.p ? scrollTo(0, 0) : p === 'home' ? back() : route.p === 'home' ? go(p) : leave({ p });
function App() {
  useApp(); const P = PAGES[route.p] || Home, tabs = TABS.some(x => x[0] === route.p && x[0] !== 'new');
  useEffect(() => { document.documentElement.lang = data.settings.lang; });
  const toastEl = <div class={`toast ${note ? 'on' : ''} ${note?.bad ? 'bad' : ''}`} role="status">{note?.text}</div>;
  if (code) return <><JoinShop code={code} />{toastEl}</>;
  if (cloud?.desk) return cloud.lost ? <><DeskOff />{toastEl}</> : <><div class="app" key={route.p}>{route.p === 'new' ? <NewEntry pay={pay} /> : <DeskHome />}</div><Sheets />{toastEl}</>;
  if (!data.settings.ready) return <><Welcome /><RestoreBtn cls="link lt fixed" /><Sheets />{toastEl}</>;
  return <><div class="app" key={route.p + (route.a || '')}>{isLocked(route.p) ? <Lock /> : <P />}</div>
    {tabs && <nav class="tabs" aria-label="SalonDesk">{TABS.map(([p, i, k]) => <button key={p} class={p === 'new' ? 'plus' : ''} aria-current={route.p === p ? 'page' : undefined} onClick={() => tab(p)}><span><Ic n={i} s={p === 'new' ? 34 : 26} /></span>{t(k)}</button>)}</nav>}
    {!isLocked(route.p) && <Sheets />}{toastEl}</>;
}

load().finally(() => {
  checkPinReset();
  // A half-written entry has lost its name after a restart, so a staff phone begins at its first page.
  if (cloud?.desk) swap({ p: 'home' });
  render(<App />, document.getElementById('app')!); finishSignIn().then(() => check());
});
// Past midnight, or back from another app: show the right day.
let day = new Date().toDateString();
const wake = () => { if (document.hidden) return; checkPinReset(); const d = new Date().toDateString(); if (d !== day) { day = d; emit(); } check(); };
setInterval(wake, 60000); document.addEventListener('visibilitychange', wake);
// A new version is put in place only while the app is in the background, never in the middle of an entry.
const update = registerSW({ onNeedRefresh() { const f = () => { if (document.hidden) update(true); }; document.addEventListener('visibilitychange', f); } });
