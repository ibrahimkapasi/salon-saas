import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { inr } from './core';
import { Ic, Pic } from './icons';
import { back, data, setS, t, toast, unlock } from './store';

export const Top = ({ title, right }: { title: string; right?: ComponentChildren }) =>
  <header class="top"><button class="ib" onClick={back} aria-label={t('back')}><Ic n="back" s={28} /></button><h1>{title}</h1>{right}</header>;

export function Sheet({ title, children, tone }: { title: string; children: ComponentChildren; tone?: string }) {
  const el = useRef<HTMLElement>(null);
  useEffect(() => {
    const was = document.activeElement as HTMLElement | null; el.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && back();
    addEventListener('keydown', esc); document.body.classList.add('held');
    return () => { removeEventListener('keydown', esc); document.body.classList.remove('held'); was?.focus?.(); };
  }, []);
  return <div class="scrim" onClick={e => e.target === e.currentTarget && back()}>
    <section ref={el} class={`sheet ${tone || ''}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
      <div class="sh"><h2>{title}</h2><button class="ib" onClick={back} aria-label={t('close')}><Ic n="x" s={26} /></button></div>{children}
    </section></div>;
}

export const Keys = ({ on, zero = '00' }: { on: (k: string) => void; zero?: string }) =>
  <div class="keys">{['1', '2', '3', '4', '5', '6', '7', '8', '9', zero, '0', 'del'].map((k, i) => k
    ? <button key={i} type="button" onClick={() => on(k)} aria-label={k === 'del' ? t('remove') : k}>{k === 'del' ? <Ic n="del" s={30} /> : k}</button> : <i key={i} />)}</div>;

// People count money in notes, so the amount can be tapped in with notes in their real colours.
const NOTES = [10, 20, 50, 100, 200, 500];
export function Pad({ start = 0, foot }: { start?: number; foot: (v: number) => ComponentChildren }) {
  const [v, set] = useState(start), [fresh, setFresh] = useState(true);
  const cap = (n: number) => Math.min(n, 999999);
  const key = (k: string) => {
    if (k === 'del') set(fresh ? 0 : Math.floor(v / 10)); else set(cap(+((fresh ? '' : v || '') + k)));
    setFresh(false);
  };
  // A note adds to notes already tapped. The first tap starts a new amount.
  const [byNote, setByNote] = useState(false);
  return <div class="pad">
    <output class="amt" aria-live="polite">{inr(v)}</output>
    <div class="notes">{NOTES.map(n => <button key={n} type="button" class={`note n${n}`} onClick={() => { set(cap(byNote ? v + n : n)); setByNote(true); setFresh(true); }}><span>₹</span>{n}</button>)}</div>
    <Keys on={k => { setByNote(false); key(k); }} />
    <div class="foot">{foot(v)}</div>
  </div>;
}

export const Field = ({ label, hint, ...p }: { label: string; hint?: string;[k: string]: any }) =>
  <label class="field"><span>{label}</span><input autocomplete="off" {...p} />{hint && <small>{hint}</small>}</label>;

export const Seg = <V extends string | number>({ opts, v, on, label }: { opts: [V, string][]; v: V; on: (v: V) => void; label: string }) =>
  <div class="seg" role="group" aria-label={label}>{opts.map(([k, n]) => <button key={k} type="button" aria-pressed={k === v} onClick={() => on(k)}>{n}</button>)}</div>;

export const Empty = ({ pic, children }: { pic: string; children: ComponentChildren }) => <div class="empty"><Pic n={pic} s={84} />{children}</div>;

export function PinPad({ title, done }: { title: string; done: (p: string) => boolean | void }) {
  const [p, set] = useState(''), [bad, setBad] = useState(false);
  const key = (k: string) => {
    const n = k === 'del' ? p.slice(0, -1) : (p + k).slice(0, 4); setBad(false); set(n);
    if (n.length === 4) { if (done(n) === false) { setBad(true); toast('badPin', true); } set(''); }
  };
  return <div class={`pin ${bad ? 'bad' : ''}`}><p>{title}</p><div class="dots" role="img" aria-label={`${p.length}/4`}>{[0, 1, 2, 3].map(i => <i key={i} class={i < p.length ? 'on' : ''} />)}</div><Keys on={key} zero="" /></div>;
}

export const Lock = () => <main class="lock"><Top title={t('pin')} /><span class="lk"><Ic n="lock" s={44} /></span>
  <PinPad title={t('enterPin')} done={unlock} />
  {data.settings.pinReset ? <p class="mut">{t('resetOn')}</p> : <button class="link" onClick={() => { setS({ pinReset: Date.now() + 864e5 }); toast('resetOn'); }}>{t('forgot')}</button>}</main>;
