import { useEffect, useState } from 'preact/hooks';
import { addDays, dayKey, dayStart, drawer, due, dues, inr, lastVisit, live, monthStart, preset, PRICE, DAY, staffMonth, sum, topServices, totals, trialLeft, TRIAL_DAYS, waitingFor, waLink, okPhone, okUpi, type Customer, type Entry, type Jama, type Kharcha, type ListName } from './core';
import { anyStaff, CounterCard, flags, PhoneRow } from './check';
import { Google, Ic, Pic, Wa } from './icons';
import { LANGS, type Key } from './i18n';
import { cloud, data, draft, fdate, go, install, installEvt, isIos, label, loc, newDraft, put, route, say, setDraft, setS, sheet, standalone, swap, t, toast, waiting } from './store';
import { Empty, Field, Seg, Top } from './ui';

export const salon = () => data.settings.salon || 'SalonDesk';
export const cust = (id?: string): Customer | undefined => id ? data.customers.find(c => c.id === id) : undefined;
export const hello = (c: Customer, body: string) => waLink(c.phone, t('w_hello', { n: c.name }) + body);
export const openNew = () => { newDraft(); route.p === 'home' && !route.sheet ? go('new') : route.sheet ? swap({ p: 'new' }) : go('new'); };

/** A plain link to the server, which sends the person on to Google. It needs internet, so say so instead of opening a blank page. */
export const SignIn = ({ text }: { text: string }) => <a class="btn goog" href="/api/login" onClick={e => { if (!navigator.onLine) { e.preventDefault(); toast('waitNet', true); } }}><Google />{text}</a>;

// ── First time ──
export function Welcome() {
  const [step, set] = useState(cloud ? 1 : 0), [type, setType] = useState('gents'), [shop, setShop] = useState(''), [owner, setOwner] = useState(''), signed = !!cloud;
  // Back from Google's page with no khata yet: the language is already chosen, so carry on from there.
  useEffect(() => { if (signed) set(n => n || 1); }, [signed]);
  if (step === 0) return <main class="wel cover-bg"><div class="mark"><Pic n="cut" s={74} /><b>SalonDesk</b></div>
    <div class="langs">{LANGS.map(([k, n, hi]) => <button key={k} lang={k} onClick={() => { setS({ lang: k }); say(hi); set(1); }}><b>{n}</b><span>{hi}</span></button>)}</div></main>;
  if (step === 1) return <main class="wel cover-bg"><h1>{t('pickType')}</h1><div class="types">
    {([['gents', 'beard'], ['ladies', 'bridal'], ['unisex', 'cut']] as const).map(([k, p]) => <button key={k} onClick={() => { setType(k); set(2); }}><Pic n={p} s={72} /><b>{t(k)}</b><Ic n="fwd" /></button>)}</div>
    {!cloud && <SignIn text={t('haveKhata')} />}<button class="link lt" onClick={() => set(0)}>{t('back')}</button></main>;
  const go1 = (e: Event) => {
    e.preventDefault(); if (!shop.trim()) return toast('needName', true);
    put(...preset(type, Date.now()).map(s => ['services', s] as ['services', typeof s]));
    setS({ salon: shop.trim(), owner: owner.trim(), ready: true, started: data.settings.started || Date.now() });
    navigator.storage?.persist?.().catch(() => {});
  };
  return <main class="wel cover-bg"><form onSubmit={go1}><h1>{t('yourShop')}</h1>
    <Field label={t('salonName')} value={shop} onInput={(e: any) => setShop(e.target.value)} maxLength={40} autofocus enterkeyhint="next" />
    <Field label={t('ownerName')} value={owner} onInput={(e: any) => setOwner(e.target.value)} maxLength={30} autocomplete="given-name" />
    <button class="btn sun">{t('start')}</button><p>{t('trialLine')}</p></form><button class="link lt" onClick={() => set(1)}>{t('back')}</button></main>;
}

// ── Today's khata: the notebook page ──
type Row = { l: ListName; r: Entry | Jama | Kharcha };
const rowsFor = (from: number, to = Infinity): Row[] => ([
  ...data.entries.filter(x => !x.old).map(r => ({ l: 'entries' as const, r })), ...data.jama.map(r => ({ l: 'jama' as const, r })), ...data.kharcha.map(r => ({ l: 'kharcha' as const, r })),
] as Row[]).filter(x => x.r.ts >= from && x.r.ts < to).sort((a, b) => b.r.ts - a.r.ts);

export const itemsText = (e: Entry) => e.old ? t('oldDueShort') : e.items.map(i => label(i) + (i.n > 1 ? ` ×${i.n}` : '')).join(', ') || t('otherWork');
export function Line({ l, r, day }: Row & { day?: boolean }) {
  const when = day ? fdate(r.ts) : new Intl.DateTimeFormat(loc(), { hour: 'numeric', minute: '2-digit', hour12: true }).format(r.ts).replace(/\s?[ap]\.?m\.?/i, '');
  const e = l === 'entries' ? r as Entry : null, j = l === 'jama' ? r as Jama : null, k = l === 'kharcha' ? r as Kharcha : null;
  const who = e ? cust(e.cust)?.name || e.cname : j ? cust(j.cust)?.name : data.staff.find(s => s.id === k!.staff)?.name;
  const by = e?.staff && e.staff !== cloud?.desk?.staff && data.staff.find(s => s.id === e.staff)?.name, marks = e ? flags(e) : [];
  return <li class={r.del ? 'cutout' : ''}><button class="line" onClick={() => sheet('rec', { l, id: r.id })}><time>{when}</time>
    <span class="pics">{e ? (e.items.length ? e.items.slice(0, 2).map(i => <Pic key={i.sid} n={i.k || 'other'} s={34} />) : <Pic n={e.old ? 'bag' : 'other'} s={34} />) : <Pic n={j ? 'bag' : k!.k === 'other' ? 'bag' : k!.k} s={34} />}</span>
    <span class="what"><b>{e ? itemsText(e) : j ? t('repaid') : t(`k_${k!.k}` as Key)}</b>{(who || by) && <small>{[who, by].filter(Boolean).join(' · ')}</small>}{marks.map(m => <small key={m} class="flag">{m}</small>)}</span>
    <span class="sumup"><b class={k ? 'out' : ''}>{k ? '−' : ''}{inr(e ? e.total : j ? j.amt : k!.amt)}</b><i class={`stamp ${e ? e.pay : j ? j.pay : 'out'}`}>{t(e ? e.wait ? 'waitOk' : e.pay : j ? j.pay : 'spent')}</i></span></button></li>;
}

/** Tells the owner, without being asked, whether the khata is safe online. */
export const Safe = () => <p class={`safe ${waiting.size ? 'mut' : 'ok'}`}><Ic n={waiting.size ? 'cloud' : 'tick'} s={20} />{waiting.size ? t('pending', { n: waiting.size }) : t('allSafe')}</p>;

export function Home() {
  const now = Date.now(), x = totals(data, dayStart(now)), rows = rowsFor(dayStart(now)), s = data.settings, w = waitingFor(data), asks = w.udhaar.length + w.asks.length, late = w.days.find(([k]) => k < dayKey(now));
  return <><header class="cover cover-bg"><div class="who"><h1>{salon()}</h1><span>{fdate(now, { weekday: 'long', day: 'numeric', month: 'long' })}</span></div>
    <p>{t('received')}</p><strong class="huge">{inr(x.received)}</strong>
    <dl class="split"><div class="cash"><dt>{t('cash')}</dt><dd>{inr(x.cash)}</dd></div><div class="upi"><dt>{t('upi')}</dt><dd>{inr(x.upi)}</dd></div><div class="udhaar"><dt>{t('udhaar')}</dt><dd>{inr(x.udhaar)}</dd></div></dl></header>
    <main class="sheetpage">
      {!!s.pinReset && <div class="tip warn"><Ic n="lock" /><span>{t('resetOn')}</span><button onClick={() => setS({ pinReset: 0 })}>{t('stop')}</button></div>}
      {cloud?.lost && <button class="tip warn" onClick={() => go('backup')}><Ic n="cloud" /><span>{t('signAgain')}</span><Ic n="fwd" /></button>}
      {asks > 0 && <button class="tip warn" onClick={() => go('check')}><Ic n="udhaar" /><span>{t('waitN', { n: asks })}</span><Ic n="fwd" /></button>}
      {late && <button class="tip" onClick={() => go('close', late[0])}><Ic n="book" /><span>{t('closeLate', { d: fdate(late[1][0].ts) })}</span><Ic n="fwd" /></button>}
      {!s.ratesSeen ? <button class="tip" onClick={() => go('rates')}><Ic n="tag" /><span>{t('checkRates')}</span><Ic n="fwd" /></button>
        : !cloud && data.entries.length >= 3 ? <button class="tip" onClick={() => go('backup')}><Ic n="cloud" /><span>{t('signTitle')}</span><Ic n="fwd" /></button>
          : installEvt && rows.length > 0 ? <button class="tip" onClick={install}><Ic n="phone" /><span>{t('install')}</span><Ic n="fwd" /></button> : null}
      {rows.length ? <ol class="lines">{rows.map(r => <Line key={r.r.id} {...r} />)}</ol> : <Empty pic="chai"><b>{t('noEntry')}</b><p>{t('firstEntry')}</p></Empty>}
      {cloud && !cloud.lost && <Safe />}
    </main></>;
}

// ── New entry: tap the work, tap how they paid. Two taps and it is written. ──
export const chosen = () => live(data.services).filter(s => draft.items[s.id]).map(s => ({ sid: s.id, k: s.k, name: s.name, price: s.price, n: draft.items[s.id] }));
export const draftTotal = () => draft.total ?? sum(chosen(), i => i.price * i.n);
export const canSpeak = 'SpeechRecognition' in window || 'webkitSpeechRecognition' in window;
export function NewEntry({ pay }: { pay: (p: 'cash' | 'upi' | 'udhaar') => void }) {
  const staff = live(data.staff), total = draftTotal();
  const bump = (id: string, by: number) => { const items = { ...draft.items, [id]: Math.max(0, (draft.items[id] || 0) + by) }; if (!items[id]) delete items[id]; setDraft({ items, total: null }); };
  // On the counter phone the name tapped a moment ago stays in sight.
  const desk = cloud?.desk, who = desk && !desk.staff && (data.staff.find(s => s.id === draft.staff)?.name || data.settings.owner || t('owner'));
  return <><Top title={who || t('whatDone')} /><main class="new">
    {canSpeak && <button class="speak" onClick={() => sheet('voice')}><span class="mic"><Ic n="mic" s={28} /></span><span><b>{t('speak')}</b><small>{t('sayLike')}</small></span></button>}
    {!desk && staff.length > 0 && <div class="by"><span>{t('whoDid')}</span><div class="chips">{[{ id: '', name: t('me') }, ...staff].map(s => <button key={s.id} aria-pressed={draft.staff === s.id} onClick={() => setDraft({ staff: s.id })}>{s.name}</button>)}</div></div>}
    <div class="tiles">{live(data.services).sort((a, b) => a.sort - b.sort).map(s => { const n = draft.items[s.id] || 0;
      return <div key={s.id} class={`tile ${n ? 'on' : ''}`}><button onClick={() => bump(s.id, 1)} aria-pressed={n > 0}><Pic n={s.icon} s={54} /><b>{label(s)}</b><span>{inr(s.price)}</span></button>
        {n > 0 && <><i class="cnt" aria-label={String(n)}>{n > 1 ? n : <Ic n="tick" s={18} />}</i><button class="less" onClick={() => bump(s.id, -1)} aria-label={`${t('remove')} ${label(s)}`}><Ic n="minus" s={20} /></button></>}</div>; })}
      <div class="tile alt"><button onClick={() => sheet('total')}><Pic n="other" s={54} /><b>{t('otherWork')}</b><span>₹ …</span></button></div></div>
  </main><div class="dock"><button class="tot" onClick={() => sheet('total')}><span>{t('total')}</span><b>{inr(total)}</b><Ic n="pen" s={22} /></button>
    <div class="pays">{(['cash', 'upi', 'udhaar'] as const).map(p => <button key={p} class={`pay ${p} ${draft.pay === p ? 'hint' : ''}`} aria-disabled={!total} onClick={() => total > 0 ? pay(p) : toast('pickWork', true)}><Ic n={p === 'cash' ? 'rupee' : p === 'upi' ? 'phone' : 'udhaar'} s={26} />{t(p)}</button>)}</div></div></>;
}

// ── Udhaar ──
export function Udhaar() {
  const list = dues(data);
  return <><header class="cover slim cover-bg"><p>{t('totalDue')}</p><strong class="huge">{inr(sum(list, x => x.amt))}</strong></header><main class="sheetpage">
    {list.length ? <ul class="people">{list.map(({ c, amt }) => <li key={c.id}><button class="row" onClick={() => go('cust', c.id)}><i class="ini">{[...c.name][0]}</i><span class="what"><b>{c.name}</b><small>{c.phone || ' '}</small></span><b class="owe">{inr(amt)}</b><Ic n="fwd" /></button></li>)}</ul>
      : <Empty pic="bag"><b>{t('noDue')}</b></Empty>}
    <button class="btn line" onClick={() => sheet('pick', { mode: 'old' })}><Ic n="book" />{t('oldDue')}</button></main></>;
}
export function CustPage() {
  const c = cust(route.a); if (!c) return <Top title={t('customers')} />;
  const owed = due(data, c.id);
  const rows: Row[] = [...data.entries.filter(e => e.cust === c.id).map(r => ({ l: 'entries' as const, r })), ...data.jama.filter(j => j.cust === c.id).map(r => ({ l: 'jama' as const, r }))].sort((a, b) => b.r.ts - a.r.ts);
  return <><Top title={c.name} right={c.phone ? <a class="ib" href={`tel:+91${c.phone}`} aria-label={t('phone')}><Ic n="call" /></a> : undefined} /><main class="sheetpage">
    <div class="owebox"><span>{t('totalDue')}</span><strong class={owed > 0 ? 'owe' : 'ok'}>{owed > 0 ? inr(owed) : t('cleared')}</strong>
      {owed > 0 && <div class="duo"><button class="btn cash" onClick={() => sheet('jama', { cust: c.id })}><Ic n="rupee" />{t('gotBack')}</button>
        {c.phone ? <a class="btn wa" target="_blank" rel="noopener" href={hello(c, t('w_due', { s: salon(), a: inr(owed) }))}><Wa />{t('remind')}</a> : <button class="btn wa" onClick={() => sheet('pick', { mode: 'phone', cust: c.id })}><Wa />{t('remind')}</button>}</div>}</div>
    <ol class="lines">{rows.map(r => <Line key={r.r.id} {...r} day />)}</ol></main></>;
}

// ── Hisaab ──
export function Hisaab() {
  const [seg, setSeg] = useState<'d1' | 'd7' | 'd30'>('d1'), [off, setOff] = useState(0), now = Date.now(), d0 = dayStart(now);
  const to = seg === 'd1' ? addDays(d0, 1 - off) : seg === 'd7' ? addDays(d0, 1 - 7 * off) : monthStart(now, 1 - off), from = seg === 'd1' ? addDays(to, -1) : seg === 'd7' ? addDays(to, -7) : monthStart(now, -off);
  const x = totals(data, from, to), top = topServices(data, from, to).slice(0, 5), most = top[0]?.n || 1;
  const name = seg === 'd1' ? fdate(from, { weekday: 'short', day: 'numeric', month: 'short' }) : seg === 'd7' ? `${fdate(from)} – ${fdate(addDays(to, -1))}` : fdate(from, { month: 'long', year: 'numeric' });
  const end = seg === 'd30' ? Math.min(to, addDays(d0, 1)) : to, days = [6, 5, 4, 3, 2, 1, 0].map(i => { const a = addDays(end, -1 - i); return { a, v: totals(data, a, addDays(a, 1)).sales }; }), max = Math.max(1, ...days.map(d => d.v));
  const shut = seg === 'd1' ? drawer(data, from).done : undefined, gap = shut?.cash === undefined ? 0 : shut.cash - shut.should;
  const spent = rowsFor(from, to).filter(r => r.l === 'kharcha');
  const msg = `*${salon()}*\n${name}\n\n${t('gotIn')}: ${inr(x.received)}\n  ${t('cash')}: ${inr(x.cash)}\n  ${t('upi')}: ${inr(x.upi)}\n${t('udhaar')}: ${inr(x.udhaar)}\n${t('spent')}: ${inr(x.spent)}\n*${t('left')}: ${inr(x.left)}*`;
  return <><header class="cover slim cover-bg"><Seg label={t('hisaab')} v={seg} on={v => { setSeg(v); setOff(0); }} opts={[['d1', t('d1')], ['d7', t('d7')], ['d30', t('d30')]]} />
    <div class="pager"><button class="ib" onClick={() => setOff(off + 1)} aria-label="‹"><Ic n="back" /></button><b>{name}</b><button class="ib" disabled={!off} onClick={() => setOff(off - 1)} aria-label="›"><Ic n="fwd" /></button></div>
    <p>{t('left')}</p><strong class="huge">{inr(x.left)}</strong></header>
    <main class="sheetpage"><dl class="sums"><div><dt>{t('gotIn')}</dt><dd>{inr(x.received)}</dd></div><div class="sub"><dt>{t('cash')}</dt><dd>{inr(x.cash)}</dd></div><div class="sub"><dt>{t('upi')}</dt><dd>{inr(x.upi)}</dd></div>
      <div><dt>{t('spent')}</dt><dd class="out">−{inr(x.spent)}</dd></div><div class="fin"><dt>{t('left')}</dt><dd>{inr(x.left)}</dd></div><div class="aside"><dt>{t('udhaar')}</dt><dd class="owe">{inr(x.udhaar)}</dd></div><div class="aside"><dt>{t('customers')}</dt><dd>{x.count}</dd></div></dl>
      <div class="duo"><button class="btn line" onClick={() => sheet('kharcha')}><Ic n="plus" />{t('addSpent')}</button><a class="btn wa" target="_blank" rel="noopener" href={waLink('', msg)}><Wa />{t('send')}</a></div>
      {seg === 'd1' && anyStaff() && <><button class="btn line" onClick={() => go('close', dayKey(from))}><Ic n="rupee" />{t('closeDay')}</button>
        {shut && <p class={`safe ${gap < 0 ? 'owe' : 'ok'}`}><Ic n={gap ? 'rupee' : 'tick'} s={20} />{shut.cash === undefined ? t('dayClosed') : gap ? t(gap < 0 ? 'cashShort' : 'cashExtra', { a: inr(Math.abs(gap)) }) : t('cashOk')}</p>}</>}
      {seg !== 'd1' || x.count ? <section><h2>{t('last7')}</h2><div class="bars" role="img" aria-label={days.map(d => `${fdate(d.a)} ${inr(d.v)}`).join(', ')}>{days.map(d => <div key={d.a} class={d.a === from && seg === 'd1' ? 'on' : ''}><small>{!d.v ? '' : d.v >= 1e5 ? `₹${(d.v / 1e5).toFixed(1)}L` : inr(d.v)}</small><i style={{ height: `${d.v / max * 100}%` }} /><span>{fdate(d.a, { weekday: 'short' })}</span></div>)}</div></section> : null}
      {top.length > 0 && <section><h2>{t('topSvc')}</h2><ul class="tops">{top.map(({ item, n }) => <li key={item.sid}><Pic n={item.k || 'other'} s={36} /><span><b>{label(item)}</b><i style={{ width: `${n / most * 100}%` }} /></span><b>{n}</b></li>)}</ul></section>}
      {spent.length > 0 && <section><h2>{t('spent')}</h2><ol class="lines">{spent.map(r => <Line key={r.r.id} {...r} day={seg !== 'd1'} />)}</ol></section>}</main></>;
}

// ── More ──
export function More() {
  const s = data.settings, low = live(data.stock).filter(i => i.qty <= i.low).length;
  const rows: [string, string, Key, string?][] = [['offers', 'gift', 'offers'], ['stock', 'box', 'stock', low ? String(low) : ''], ['staff', 'people', 'staff'], ['rates', 'tag', 'rates'], ['backup', 'cloud', 'backup'], ['settings', 'gear', 'settings']];
  return <><header class="cover slim cover-bg"><div class="who"><h1>{salon()}</h1>{s.owner && <span>{s.owner}</span>}</div></header><main class="sheetpage">
    <section class="plan"><div><b>{t('daysLeft', { n: trialLeft(s.started, Date.now()) })}</b><span>{t('after', { p: inr(PRICE) })}</span></div><i style={{ width: `${trialLeft(s.started, Date.now()) / TRIAL_DAYS * 100}%` }} /><small>{t('planSafe')}</small></section>
    <ul class="menu">{rows.map(([p, i, k, n]) => <li key={p}><button class="row" onClick={() => go(p)}><Ic n={i} s={28} /><b>{t(k)}</b>{n && <i class="dot">{n}</i>}{['staff', 'rates', 'backup', 'settings'].includes(p) && s.pin && <Ic n="lock" s={18} />}<Ic n="fwd" /></button></li>)}</ul>
    <section><h2>{t('lang')}</h2><div class="chips big">{LANGS.map(([k, n, hi]) => <button key={k} lang={k} aria-pressed={s.lang === k} onClick={() => { setS({ lang: k }); say(hi); }}>{n}</button>)}</div></section>
    {!standalone() && (installEvt ? <button class="btn sun" onClick={install}><Ic n="phone" />{t('install')}</button> : isIos() ? <p class="mut">{t('iosInstall')}</p> : null)}</main></>;
}

export function StaffPage() {
  const list = live(data.staff), now = Date.now();
  return <><Top title={t('staff')} /><main class="sheetpage">{list.length ? list.map(s => { const m = staffMonth(data, s, now);
    return <section key={s.id} class="card"><div class="hd"><i class="ini">{[...s.name][0]}</i><b>{s.name}</b><button class="link" onClick={() => sheet('staff', { id: s.id })}>{s.cut}% <Ic n="pen" s={18} /></button></div>
      <dl class="sums"><div class="sub"><dt>{t('work')}</dt><dd>{inr(m.work)}</dd></div>{m.open > 0 && <div class="sub"><dt>{t('unsure')}</dt><dd><button class="price" onClick={() => go('check')}>{inr(m.open)}<Ic n="fwd" s={18} /></button></dd></div>}<div class="sub"><dt>{t('earned')}</dt><dd>{inr(m.earned)}</dd></div><div class="sub"><dt>{t('paidOut')}</dt><dd>{inr(m.paid)}</dd></div><div class="fin"><dt>{t('give')}</dt><dd>{inr(m.left)}</dd></div></dl>
      <button class="btn line" onClick={() => sheet('kharcha', { k: 'staff', staff: s.id })}><Ic n="rupee" />{t('payStaff')}</button><PhoneRow staff={s.id} /></section>; }) : <Empty pic="staff"><p>{t('noStaff')}</p></Empty>}
    <button class="btn sun" onClick={() => sheet('staff')}><Ic n="plus" />{t('addStaff')}</button><CounterCard /></main></>;
}
export function Rates() {
  if (!data.settings.ratesSeen) queueMicrotask(() => setS({ ratesSeen: true }));
  return <><Top title={t('rates')} /><main class="sheetpage"><p class="mut">{t('ratesHint')}</p><ul class="people">{live(data.services).sort((a, b) => a.sort - b.sort).map(s => <li key={s.id} class="row"><Pic n={s.icon} s={44} /><span class="what"><b>{label(s)}</b></span>
    <button class="price" onClick={() => sheet('price', { id: s.id })}>{inr(s.price)}<Ic n="pen" s={18} /></button><button class="ib soft" aria-label={`${t('remove')} ${label(s)}`} onClick={() => sheet('drop', { l: 'services', id: s.id })}><Ic n="x" s={20} /></button></li>)}</ul>
    <button class="btn sun" onClick={() => sheet('svc')}><Ic n="plus" />{t('addSvc')}</button></main></>;
}
export function StockPage() {
  const list = live(data.stock), low = list.filter(i => i.qty <= i.low), step = (id: string, n: number) => { const i = data.stock.find(x => x.id === id)!; put(['stock', { ...i, qty: Math.max(0, i.qty + n) }]); };
  return <><Top title={t('stock')} /><main class="sheetpage">{list.length ? <ul class="people">{list.map(i => <li key={i.id} class="row"><span class="what"><b>{i.name}</b>{i.qty <= i.low && <small class="lowtag">{t('low')}</small>}</span>
    <span class="step"><button onClick={() => step(i.id, -1)} aria-label={`${i.name} −1`}><Ic n="minus" /></button><b>{i.qty}</b><button onClick={() => step(i.id, 1)} aria-label={`${i.name} +1`}><Ic n="plus" /></button></span>
    <button class="ib soft" aria-label={`${t('remove')} ${i.name}`} onClick={() => sheet('drop', { l: 'stock', id: i.id })}><Ic n="x" s={20} /></button></li>)}</ul> : <Empty pic="blade"><p>{t('noStock')}</p></Empty>}
    <button class="btn sun" onClick={() => sheet('stock')}><Ic n="plus" />{t('add')}</button>
    {low.length > 0 && <a class="btn wa" target="_blank" rel="noopener" href={waLink('', `*${salon()}*\n${low.map(i => `• ${i.name}`).join('\n')}`)}><Wa />{t('order')}</a>}</main></>;
}

const FEST = ['holi', 'eid', 'rakhi', 'diwali', 'chhath', 'lagan', 'miss'] as const;
const festMsg = (f: typeof FEST[number]) => f === 'lagan' || f === 'miss' ? t(`w_${f}`, { s: salon() }) : t('w_fest', { s: salon(), f: t(`f_${f}`) });
export function Offers() {
  const [f, setF] = useState<typeof FEST[number]>('miss'), [msg, setMsg] = useState(() => festMsg('miss')), [who, setWho] = useState<'all' | 'away'>('all'), [sent, setSent] = useState<string[]>([]);
  const all = live(data.customers).filter(c => okPhone(c.phone)).map(c => ({ c, last: lastVisit(data, c.id) })), list = (who === 'all' ? all : all.filter(x => x.last && Date.now() - x.last > 30 * DAY)).sort((a, b) => b.last - a.last);
  return <><Top title={t('offers')} /><main class="sheetpage"><h2>{t('pickFest')}</h2><div class="chips">{FEST.map(k => <button key={k} aria-pressed={f === k} onClick={() => { setF(k); setMsg(festMsg(k)); setSent([]); }}>{t(`f_${k}`)}</button>)}</div>
    <label class="field"><span>{t('yourMsg')}</span><textarea rows={4} value={msg} onInput={(e: any) => setMsg(e.target.value)} /></label>
    <h2>{t('toWhom')}</h2><Seg label={t('toWhom')} v={who} on={setWho} opts={[['all', `${t('allCust')} (${all.length})`], ['away', t('notCame')]]} />
    {list.length ? <ul class="people">{list.map(({ c, last }) => <li key={c.id} class="row"><i class="ini">{[...c.name][0]}</i><span class="what"><b>{c.name}</b><small>{last ? fdate(last) : c.phone}</small></span>
      <a class={`btn sm ${sent.includes(c.id) ? 'line' : 'wa'}`} target="_blank" rel="noopener" href={hello(c, msg)} onClick={() => setSent([...sent, c.id])}>{sent.includes(c.id) ? <><Ic n="tick" s={20} />{t('sent')}</> : <><Wa s={20} />{t('send')}</>}</a></li>)}</ul> : <Empty pic="staff"><p>{t('noCust')}</p></Empty>}</main></>;
}

export function SettingsPage() {
  const s = data.settings, [shop, setShop] = useState(s.salon), [owner, setOwner] = useState(s.owner), [upi, setUpi] = useState(s.upi);
  const save = (e: Event) => {
    e.preventDefault(); const u = upi.trim();
    if (!shop.trim()) return toast('needName', true); if (u && !okUpi(u)) return toast('badUpi', true);
    setS({ salon: shop.trim(), owner: owner.trim(), upi: u }); toast('saved');
  };
  return <><Top title={t('settings')} /><main class="sheetpage"><form onSubmit={save} class="card"><Field label={t('salonName')} value={shop} onInput={(e: any) => setShop(e.target.value)} maxLength={40} /><Field label={t('ownerName')} value={owner} onInput={(e: any) => setOwner(e.target.value)} maxLength={30} />
    <Field label={t('upiId')} hint={t('upiWhy')} value={upi} onInput={(e: any) => setUpi(e.target.value)} placeholder="raju@ybl" inputmode="email" autocapitalize="none" spellcheck={false} /><button class="btn sun">{t('save')}</button></form>
    <button class="row tog" role="switch" aria-checked={s.voice} onClick={() => setS({ voice: !s.voice })}><Ic n="mic" s={26} /><b>{t('voice')}</b><i /></button>
    <section class="card"><h2>{t('pin')}</h2><p class="mut">{t('pinWhy')}</p>{s.pin ? <button class="btn line" onClick={() => { setS({ pin: '', pinReset: 0 }); toast('saved'); }}>{t('rmPin')}</button> : <button class="btn line" onClick={() => sheet('pin')}><Ic n="lock" s={20} />{t('setPin')}</button>}</section>
    <button class="link red" onClick={() => sheet('erase')}>{t('erase')}</button></main></>;
}
