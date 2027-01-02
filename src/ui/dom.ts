// Tiny DOM helpers shared by the views. Decisions live in the DOM-free modules next to this file.

type Child = Node | string | null | false | undefined;

/** Create an element. `onclick`-style keys add listeners; everything else is an attribute. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, unknown> = {},
  ...kids: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'class') el.className = v as string;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  el.append(...kids.filter((c): c is Node | string => c != null && c !== false));
  return el;
}

/** One set for the whole app: 24 x 24, drawn between 3 and 21, with the same line width at every size (styles.css). */
const ICONS = {
  back: 'M14.5 5l-7 7 7 7',
  next: 'M9.5 5l7 7-7 7',
  down: 'M6.5 9.5L12 15l5.5-5.5',
  list: 'M9 6h11M9 12h11M9 18h11M4 6h1M4 12h1M4 18h1',
  settings: 'M4 8h9.5M18.5 8H20M4 16h1.5M10.5 16H20M16 5.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM8 13.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5z',
  text: 'M3 18.5L7.75 5.5l4.75 13M4.6 14h6.3M21 11.5v7M21 15a2.9 3.5 0 1 1-5.8 0 2.9 3.5 0 0 1 5.8 0z',
  plus: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M18 6L6 18',
  more: 'M5 10.25a1.75 1.75 0 1 0 0 3.5 1.75 1.75 0 0 0 0-3.5zM12 10.25a1.75 1.75 0 1 0 0 3.5 1.75 1.75 0 0 0 0-3.5zM19 10.25a1.75 1.75 0 1 0 0 3.5 1.75 1.75 0 0 0 0-3.5z',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
  book: 'M12 7C9.6 5.3 7 4.7 3.5 5v13c3.5-.3 6.1.3 8.5 2 2.4-1.7 5-2.3 8.5-2V5C17 4.7 14.4 5.3 12 7zM12 7v13',
  folder: 'M3.5 19V5.5h6L12 8.5h8.5V19zM12 11v5M9.5 13.5h5',
  copy: 'M9 9h11v11H9zM15 9V4H4v11h5',
  bookmark: 'M6.5 4h11v16L12 15.5 6.5 20z',
  note: 'M4.5 4.5h15v10l-5 5h-10zM14.5 19.5v-5h5M8.5 9h7M8.5 13h3',
  pencil: 'M4 20l1-4.2L16.3 4.5a2.25 2.25 0 0 1 3.2 3.2L8.2 19z',
  download: 'M12 4v11M7 10.5l5 5 5-5M5 20h14',
  search: 'M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13zM15.3 15.3L20 20',
  tag: 'M4 4h8l8.5 8.5-8 8L4 12zM8 8h.5',
  check: 'M5 12.5L9.5 17 19 7.5',
  cloud: 'M7 18.5a4 4 0 0 1-.6-7.95A6 6 0 0 1 18 10.1a4.2 4.2 0 0 1-.6 8.4z',
  star: 'M12 3.5l2.65 5.37 5.93.86-4.29 4.18 1.01 5.91L12 17.03l-5.3 2.79 1.01-5.91-4.29-4.18 5.93-.86z',
} as const;

export function icon(name: keyof typeof ICONS): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'icon');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', ICONS[name]);
  svg.append(p);
  return svg;
}

export function iconButton(name: keyof typeof ICONS, label: string, onclick: () => void, cls = ''): HTMLButtonElement {
  return h('button', { class: `icon-btn ${cls}`.trim(), type: 'button', 'aria-label': label, title: label, onclick }, icon(name));
}

/** A native <dialog>: focus trap, Esc and ::backdrop for free. Clicking the backdrop closes it. */
export function sheet(cls: string, label: string): HTMLDialogElement {
  const d = h('dialog', { class: `sheet ${cls}`, 'aria-label': label });
  d.addEventListener('click', (e) => {
    if (e.target === d) d.close();
  });
  return d;
}

/** Hands a text file to the browser's download. */
export function download(filename: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  const a = h('a', { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

let toastHost: HTMLElement | undefined;

export function toast(message: string, kind: 'info' | 'error' = 'info'): void {
  toastHost ??= document.body.appendChild(h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' }));
  const t = h('div', { class: `toast ${kind}` }, message);
  toastHost.append(t);
  setTimeout(() => t.remove(), kind === 'error' ? 6000 : 3500);
}
