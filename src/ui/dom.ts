type Child = Node | string | null | false | undefined;
type Props = Record<string, unknown>;

/** Petit utilitaire pour créer des éléments sans framework. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, val] of Object.entries(props)) {
    if (val === null || val === undefined || val === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), val as EventListener);
    else if (k === 'class') el.className = String(val);
    else if (k === 'html') el.innerHTML = String(val);
    else el.setAttribute(k, val === true ? '' : String(val));
  }
  for (const c of kids) if (c) el.append(c);
  return el;
}

const P = (d: string, extra = ''): string => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}${extra}</svg>`;
export const icon = {
  back: P('<path d="M15 5l-7 7 7 7"/>'),
  restart: P('<path d="M4 12a8 8 0 1 0 2.6-5.9"/><path d="M4 4v4.5h4.5"/>'),
  top: P('<rect x="7.5" y="3" width="9" height="18" rx="3.5"/><path d="M8 9h8M8.5 16h7"/>'),
  iso: P('<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/>'),
  turn: P('<path d="M4 13a8 5 0 0 0 16 0"/><path d="M4 13a8 5 0 0 1 12-4.3"/><path d="M13 5.5l3.4 3-3 3.4"/>'),
  aids: P('<path d="M5 20C5 11 9 8 19 6"/><path d="M11 20c0-5 2-7 8-8" stroke-dasharray="1 4.2"/>'),
  sound: P('<path d="M5 9.5v5h3.5L13 18V6L8.5 9.5z"/><path d="M16.5 9a4 4 0 0 1 0 6"/>'),
  mute: P('<path d="M5 9.5v5h3.5L13 18V6L8.5 9.5z"/><path d="M17 10l4 4M21 10l-4 4"/>'),
  music: P('<circle cx="7" cy="17.5" r="2.7"/><circle cx="17" cy="15.5" r="2.7"/><path d="M9.700 17.500V6.500l10-2v11"/>'),
  musicOff: P('<circle cx="7" cy="17.5" r="2.7"/><circle cx="17" cy="15.5" r="2.7"/><path d="M9.700 17.500V6.500l10-2v11M3.500 3.500l17 17"/>'),
  seat: P('<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12.500" r="2.300"/><path d="M3.800 10.500h16.400M12 15v5.300"/>'),
  blink: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12l8.500-7.500v4.300H20a1 1 0 0 1 1 1v4.400a1 1 0 0 1-1 1h-8.500v4.300z" fill="currentColor" stroke="currentColor" stroke-width="1.600" stroke-linejoin="round"/></svg>',
  play: P('<path d="M8 5.5v13l11-6.5z" fill="currentColor"/>'),
  gear: P('<circle cx="12" cy="12" r="3.2"/><path d="M12 3v2.5M12 18.500V21M3 12h2.500M18.500 12H21M5.600 5.600l1.800 1.800M16.600 16.600l1.800 1.800M18.400 5.600l-1.800 1.800M7.400 16.600l-1.800 1.800"/>'),
  check: P('<path d="M5 12.500l4.500 4.500L19 7.500"/>'),
  cross: P('<path d="M6.500 6.500l11 11M17.500 6.500l-11 11"/>'),
  star: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.600c.5 0 .9.300 1.100.700l2.400 5 5.500.700c1 .100 1.400 1.300.700 2l-4 3.800 1 5.400c.2 1-.8 1.700-1.700 1.300L12 18.900l-5 2.600c-.9.400-1.900-.300-1.700-1.300l1-5.400-4-3.800c-.7-.7-.3-1.900.7-2l5.500-.7 2.400-5c.2-.4.600-.700 1.100-.700z" fill="currentColor"/></svg>',
};
