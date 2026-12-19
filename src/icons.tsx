import type { ComponentChildren } from 'preact';
// Pictures do the work that reading would otherwise do, so each one shows the actual tool or thing.
const R = '#C8322B', Y = '#F5B82E', G = '#2E9E6B', B = '#4FA3D1', S = '#F0C39A', W = '#fff', I = '#1D2B53', P = '#E98AA8', O = '#E8823A';
const face = <path d="M13 22c0-8 4.500-13 11-13s11 5 11 13-4.500 15-11 15-11-7-11-15z" fill={S} />;
const PICS: Record<string, ComponentChildren> = {
  cut: <><path d="M31 5 18.500 29M17 5l12.500 24" stroke-width="4" /><circle cx="14" cy="35" r="6" fill={R} /><circle cx="34" cy="35" r="6" fill={R} /><circle cx="24" cy="18.500" r="1.200" fill={W} /></>,
  shave: <><path d="M5 12h27c4 0 6 3 6 7H9c-3 0-4-3-4-7z" fill="#DCE6EC" /><path d="m33 18 5-2 6 20c.6 2-.4 4-2.500 4.500S37 40 36.500 38z" fill={R} /><circle cx="36.500" cy="19.500" r="1.200" fill={Y} /><path d="M9 15.500h20" stroke={B} stroke-width="1.800" /></>,
  beard: <>{face}<path d="M12.500 18.500c-1.500-9 4-14 11.500-14s13 5 11.500 14c-1.500-4-3-6-4.500-7-4 1.500-10 1.500-14 0-1.500 1-3 3-4.500 7z" fill={I} /><path d="M12.800 22c-.8 14 3.700 21.500 11.200 21.500S36 36 35.200 22c-1.200 4.500-3 6.500-5.200 7-2-1.500-4-2-6-1-2-1-4-.5-6 1-2.200-.5-4-2.500-5.200-7z" fill={I} /><path d="M20 33.500h8c-1 3-7 3-8 0z" fill={P} stroke={P} /><path d="M19 20v.8M29 20v.8" stroke-width="3.200" /></>,
  kidcut: <><path d="M11 26c0-8 5-13 13-13s13 5 13 13-5 14-13 14-13-6-13-14z" fill={S} /><path d="M11 24c0-7 5-12 13-12s13 5 13 12c-4-1-6-4-7-6-3 4-11 6-19 6z" fill={I} /><path d="M24 12c-2-4 1-7 4-6" /><path d="M19 29v.5M29 29v.5" stroke-width="3.200" /><path d="M20.500 34c2 2 5 2 7 0" /></>,
  color: <><path d="M7 27h26c0 8-5 13-13 13S7 35 7 27z" fill={W} /><path d="M9 27c2-5 20-5 22 0z" fill={O} /><path d="m26 24 12-15" stroke-width="4.500" /><path d="m36 5 7 5.500-4 5-7-5.500z" fill={O} /></>,
  massage: <><path d="M13 20h15v18c0 2-1.500 3.500-3.500 3.500h-8C14.500 41.500 13 40 13 38z" fill={Y} /><path d="M16 12h9v8h-9z" fill={W} /><path d="M17 6h7v6h-7z" fill={G} /><path d="M37 19c4 5 4.500 7 4.500 8.500a4.500 4.500 0 0 1-9 0C32.500 26 33 24 37 19z" fill={Y} /><path d="M17 29h7" /></>,
  facial: <><path d="M9 20c0-9 6-15 15-15s15 6 15 15v7c0 5-2 8-4 10H13c-2-2-4-5-4-10z" fill={I} /><path d="M13 23c0-7 4-12 11-12s11 5 11 12-4 15-11 15-11-8-11-15z" fill="#A9DBBE" /><circle cx="19" cy="22" r="3.600" fill={G} /><circle cx="29" cy="22" r="3.600" fill={G} /><path d="M21 31.500c2 1.500 4 1.500 6 0" stroke={R} stroke-width="2.800" /><path d="M12.500 17c3-5 7-6.500 11.500-6.500s8.500 1.500 11.500 6.500" stroke={W} stroke-width="3.400" /></>,
  wash: <><path d="M9 19c0-7 6-12 13-12h4v8" /><path d="M16 22c0-5 4-7 10-7s10 2 10 7z" fill={B} /><path d="M19 28v3M26 28v3M33 28v3M16 35v3M22.500 35v3M29.500 35v3M36 35v3" stroke={B} stroke-width="3" /></>,
  thread: <><path d="M7 16c6-8 22-11 34-3-12-3-24-2-34 3z" fill={I} /><path d="M9 29c6-8 23-8 30 0-7 8-24 8-30 0z" fill={W} /><circle cx="24" cy="28.500" r="5" fill="#6B3E1E" /><path d="M36 5 12 22M42 19 14 8" stroke={R} stroke-width="1.800" /></>,
  wax: <><path d="M8 22h24v13c0 3-2 5-5 5H13c-3 0-5-2-5-5z" fill={W} /><path d="M8 22c3-3 5 2 8 0s5-2 8 0 5 2 8 0v6c-2 3-4 0-6 2s-3 4-5 1-5 1-7-2-4 1-6-2z" fill={Y} /><path d="m25 21 11-15" stroke-width="5" /><path d="m25 21 11-15" stroke={S} stroke-width="1.800" /></>,
  cleanup: <><path d="M15 15h18l-2.500 23h-13z" fill={P} /><path d="M18 7h12v8H18z" fill={W} /><path d="M20 25h8" stroke={W} stroke-width="3" /><path d="M41 18v7M37.500 21.500h7M7 27v6M4 30h6" stroke={Y} /></>,
  mehndi: <><path d="M15 43v-9L9 25c-1.500-2.500 1.500-4.500 3.500-2.500L16 26V11c0-3 4-3 4 0V7c0-3 4.500-3 4.500 0v2c0-3 4.500-3 4.500 0v4c0-2.800 4-2.800 4 0v18c0 4-2 6-2 12z" fill={S} /><circle cx="24" cy="29" r="4" stroke={R} /><path d="M24 22.500v-1M24 36.500v-1M18 13v3M22.200 11v4M26.800 12v4M31 16v3" stroke={R} /><circle cx="24" cy="29" r=".8" stroke={R} /></>,
  straight: <><path d="M8 42V17C8 9 14 5 21 5s12 4 12 12v25" fill={I} /><path d="M14 20c0-6 3-9 7-9s7 3 7 9-3 10-7 10-7-4-7-10z" fill={S} /><path d="M13 34v8M28.500 34v8" stroke="#7685B5" stroke-width="1.600" /><path d="M37 16h3l2 24h-7z" fill={R} /><path d="M38.500 21v6" stroke={W} /></>,
  bridal: <><path d="M8 42C6 22 10 5 24 5s18 17 16 37z" fill={R} /><path d="M15 23c0-7 3-12 9-12s9 5 9 12-4 13-9 13-9-6-9-13z" fill={S} /><path d="M15 21c0-6 3-11 9-11s9 5 9 11c-4-1-7-4-9-8-2 4-5 7-9 8z" fill={I} /><path d="M24 11v6" stroke={Y} /><circle cx="24" cy="18.500" r="1.500" fill={Y} stroke={Y} /><path d="M18.500 25c1 1 2.500 1 3.500 0M26 25c1 1 2.500 1 3.500 0" /><path d="M21.500 30.500c1.500 1.200 3.500 1.200 5 0" stroke={R} /><path d="M10 40c4-2 6-2 9 2M38 40c-4-2-6-2-9 2" stroke={Y} /></>,
  other: <><path d="M8 12h32v10H8z" fill={Y} /><path d="M11 22v15M16 22v15M21 22v15M26 22v15M31 22v15M37 22v15" /></>,
  // expenses
  blade: <><path d="M6 15h36v18H6z" fill="#DCE6EC" /><path d="M6 15h36M6 33h36" stroke={B} stroke-width="3.500" /><path d="M13 24h22" stroke-width="3" /><circle cx="17" cy="24" r="2.800" fill={W} /><circle cx="31" cy="24" r="2.800" fill={W} /></>,
  rent: <><path d="M10 21h28v20H10z" fill={W} /><path d="M6 22 24 7l18 15z" fill={R} /><path d="M20 29h8v12h-8z" fill={Y} /></>,
  light: <><path d="M24 5c8 0 13 5.500 13 12.500 0 6-4 8-6 14.500H17c-2-6.500-6-8.500-6-14.500C11 10.500 16 5 24 5z" fill={Y} /><path d="M18 37h12M20.500 42h7" stroke-width="3" /><path d="m21 19 3 4 3-4" /></>,
  chai: <><path d="M12 17h22l-3 23c-.2 1.500-1 2-2.500 2h-11c-1.500 0-2.300-.5-2.500-2z" fill={W} /><path d="M12.800 22h20.400L31 40c-.2 1.500-1 2-2.500 2h-11c-1.500 0-2.300-.5-2.500-2z" fill="#B8703A" /><path d="M18 12c-2-3 2-4 0-7M25 12c-2-3 2-4 0-7" stroke="#9AA7B5" /></>,
  staff: <><circle cx="24" cy="15" r="8" fill={S} /><path d="M9 42c0-9 6-15 15-15s15 6 15 15z" fill={B} /><path d="M16 14c0-6 3-9 8-9s8 3 8 9c-4 0-7-2-8-4-1 2-4 4-8 4z" fill={I} /></>,
  bag: <><path d="M17 14h14c6 6 10 12 10 18 0 7-6 10-17 10S7 39 7 32c0-6 4-12 10-18z" fill={Y} /><path d="M16 6h16l-3 8H19z" fill={O} /><path d="M19 23h10M19 28h10M22 23c6 0 6 8 0 8h-2l7 7" /></>,
};
export const Pic = ({ n, s = 44 }: { n: string; s?: number }) =>
  <svg class="pic" width={s} height={s} viewBox="0 0 48 48" fill="none" stroke={I} stroke-width="2.200" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{PICS[n] || PICS.other}</svg>;

const ICO: Record<string, ComponentChildren> = {
  book: <><path d="M5 4h13a1 1 0 0 1 1 1v15H6.500A1.500 1.500 0 0 1 5 18.500z" /><path d="M9 4v16M12 9h4M12 13h4" /></>,
  udhaar: <><circle cx="9" cy="7.500" r="3.500" /><path d="M2.500 20c0-4.500 2.500-7 6.500-7 1.500 0 2.800.4 3.800 1" /><path d="M15 12h7M15 15h7M17 12c4 0 4 5.500 0 5.500h-1.500L20 22" /></>,
  chart: <path d="M4 20h16M6.500 16v-5M12 16V5M17.500 16V9" stroke-width="3" />,
  grid: <><rect x="4" y="4" width="6.500" height="6.500" rx="1.500" /><rect x="13.500" y="4" width="6.500" height="6.500" rx="1.500" /><rect x="4" y="13.500" width="6.500" height="6.500" rx="1.500" /><rect x="13.500" y="13.500" width="6.500" height="6.500" rx="1.500" /></>,
  plus: <path d="M12 4v16M4 12h16" stroke-width="3" />, minus: <path d="M5 12h14" stroke-width="3" />,
  back: <path d="M15 5l-7 7 7 7" stroke-width="2.800" />, fwd: <path d="M9 5l7 7-7 7" stroke-width="2.800" />, x: <path d="M6 6l12 12M18 6 6 18" stroke-width="2.600" />,
  mic: <><rect x="8.500" y="2.500" width="7" height="12" rx="3.500" fill="currentColor" /><path d="M5 11.500a7 7 0 0 0 14 0M12 18.500V22" /></>,
  tick: <path d="m4.500 12.500 5 5L19.500 7" stroke-width="3.200" />, pen: <path d="m4 20 1-4L16 5l3 3L8 19zM13.500 7.500l3 3" />,
  lock: <><rect x="5" y="10.500" width="14" height="10" rx="2" fill="currentColor" /><path d="M8 10.500V7.500a4 4 0 0 1 8 0v3" /></>,
  del: <path d="M8 6h12v12H8l-5-6zM11.500 9.500l5 5M16.500 9.500l-5 5" />, undo: <path d="M9 7 4 12l5 5M4.500 12H15a5 5 0 0 1 0 10h-2" transform="translate(0 -3)" />,
  tag: <><path d="M4 4h8l8.500 8.500-8 8L4 12z" /><circle cx="8" cy="8" r="1" /></>, box: <path d="M4 8l8-4 8 4v9l-8 4-8-4zM4 8l8 4 8-4M12 12v9" />,
  cloud: <path d="M12 12v8M9 15l3-3 3 3M7 17a4.500 4.500 0 0 1 0-9 6 6 0 0 1 11.500 1.500A3.800 3.800 0 0 1 18 17" />, gear: <><circle cx="12" cy="12" r="3" /><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.600 5.600l2.200 2.200M16.200 16.200l2.200 2.200M18.400 5.600l-2.200 2.200M7.800 16.200l-2.200 2.200" /></>,
  call: <path d="M5 3.500h3.500l2 5-2.300 1.600a12 12 0 0 0 5.700 5.700l1.600-2.300 5 2V19a2 2 0 0 1-2 2A16.500 16.500 0 0 1 3 5.500a2 2 0 0 1 2-2z" fill="currentColor" />,
  gift: <path d="M4 10h16v10H4zM3 7h18v3H3zM12 7v13M12 7C9 7 7 5.500 8 4s4 0 4 3c0-3 3-4.500 4-3s-1 3-4 3" />, phone: <path d="M7 2.500h10v19H7zM11 18.500h2" />, rupee: <path d="M7 4h10M7 8.500h10M7 4h3c6 0 6 9 0 9H7l8 8" />, people: <><circle cx="9" cy="8" r="3.500" /><path d="M2.500 20c0-4.500 2.500-7 6.500-7s6.500 2.500 6.500 7M16 5a3.500 3.500 0 0 1 0 6.500M18 13.500c2.300.8 3.500 3 3.500 6.500" /></>,
};
export const Ic = ({ n, s = 24 }: { n: string; s?: number }) =>
  <svg class="ic" width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.100" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{ICO[n]}</svg>;
export const Wa = ({ s = 24 }: { s?: number }) =>
  <svg class="ic" width={s} height={s} viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.600 15L2 22l5.200-1.400A10 10 0 1 0 12 2Zm0 18.200a8.200 8.200 0 0 1-4.200-1.200l-.3-.2-3 .8.8-2.900-.2-.3A8.200 8.200 0 1 1 12 20.200Zm4.500-6.100c-.2-.1-1.500-.7-1.700-.8s-.4-.1-.5.100l-.8 1c-.1.200-.3.200-.5.100a6.700 6.700 0 0 1-3.300-2.900c-.3-.4.200-.4.700-1.300.1-.2 0-.3 0-.4l-.8-1.800c-.2-.5-.4-.4-.5-.4h-.5c-.2 0-.4.1-.6.300a2.700 2.700 0 0 0-.9 2c0 1.200.9 2.400 1 2.500.1.200 1.700 2.600 4.200 3.700 1.600.7 2.200.7 3 .6.500-.1 1.500-.6 1.700-1.200s.2-1.100.1-1.200l-.6-.3Z" /></svg>;
