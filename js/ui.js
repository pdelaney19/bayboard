import { html, render, useState, useEffect, useRef } from 'htm/preact';
import { getPhoto, savePhoto } from './db.js';
import { resizeImage } from './util.js';
export { html };

const ICONS = {
  home: 'M3 10.5L12 3l9 7.5V21h-6v-6H9v6H3z',
  pencil: 'M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z',
  chevron: 'M6 9l6 6 6-6',
  flag: 'M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1zM4 22v-7',
  inbox: 'M22 12h-6l-2 3h-4l-2-3H2M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z',
  calendar: 'M8 2v4M16 2v4M3 9h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z',
  board: 'M3 3h7v9H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 16h7v5H3z',
  wrench: 'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z',
  users: 'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
  clipboard: 'M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2M9 2h6v4H9zM9 12l2 2 4-4',
  lead: 'M22 12h-4l-3 9L9 3l-3 9H2',
  shield: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10zM9 12l2 2 4-4',
  clock: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2',
  box: 'M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16zM3.3 7L12 12l8.7-5M12 22V12',
  chart: 'M18 20V10M12 20V4M6 20v-6',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z',
  menu: 'M3 6h18M3 12h18M3 18h18',
  plus: 'M12 5v14M5 12h14',
  x: 'M18 6L6 18M6 6l12 12',
  palette: 'M12 22a10 10 0 1 1 10-10c0 2.8-2.2 3.5-4 3.5h-1.8a1.7 1.7 0 0 0-1.3 2.8c.6.7.3 1.7-.6 2.2-.7.4-1.5.5-2.3.5zM7.5 12.5h.01M9.5 7.5h.01M14.5 7.5h.01M17 11h.01',
  drop: 'M12 2.7l5.7 5.7a8 8 0 1 1-11.3 0z',
  dollar: 'M12 1v22M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6',
  download: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3',
  camera: 'M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.35-4.35',
  phone: 'M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.18 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.1 9.9a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.9.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z',
  car: 'M5 17h14M5 17a2 2 0 1 0 4 0M15 17a2 2 0 1 0 4 0M3 17v-5l2-5h14l2 5v5M3 12h18',
  print: 'M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v8H6z',
  trash: 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6',
  external: 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14L21 3',
  play: 'M5 3l14 9-14 9V3z',
  stop: 'M6 6h12v12H6z',
  back: 'M15 18l-6-6 6-6',
  scan: 'M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 8v8M10 8v8M14 8v8M17 8v8',
  message: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z',
  lock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4',
  check: 'M20 6L9 17l-5-5',
};

export const Icon = ({ name, size = 20 }) => html`
  <svg class="icon" width=${size} height=${size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d=${ICONS[name] || ''} /></svg>`;

export const Badge = ({ color = 'slate', children }) => html`<span class=${'badge badge-' + color}>${children}</span>`;

// Draws its children at the end of <body>, so a dialog opened from inside a card
// (or a container-query box) always covers the whole screen.
function Portal({ children }) {
  const host = useRef(null);
  if (!host.current) host.current = document.createElement('div');
  useEffect(() => {
    document.body.appendChild(host.current);
    return () => { render(null, host.current); host.current.remove(); };
  }, []);
  useEffect(() => { render(children, host.current); });
  return null;
}

let openModals = 0;
export function Modal({ title, onClose, children, footer, wide }) {
  useEffect(() => {
    const f = e => { if (e.key === 'Escape') onClose(); };
    addEventListener('keydown', f);
    openModals++;
    document.body.classList.add('modal-open');
    return () => { removeEventListener('keydown', f); if (--openModals <= 0) { openModals = 0; document.body.classList.remove('modal-open'); } };
  }, []);
  return html`<${Portal}>
    <div class="modal-backdrop" onClick=${e => { if (e.target === e.currentTarget) onClose(); }}>
      <div class=${'modal' + (wide ? ' modal-wide' : '')} role="dialog" aria-label=${title}>
        <div class="modal-head"><h2>${title}</h2><button class="icon-btn" onClick=${onClose} aria-label="Close"><${Icon} name="x" /></button></div>
        <div class="modal-body">${children}</div>
        ${footer && html`<div class="modal-foot">${footer}</div>`}
      </div>
    </div><//>`;
}

export const Field = ({ label, children, hint, span }) => html`
  <label class=${'field' + (span ? ' span-' + span : '')}><span class="field-label">${label}</span>${children}${hint && html`<span class="hint">${hint}</span>`}</label>`;

// Text input bound to an object key.
export function Input({ obj, k, set, type = 'text', ...rest }) {
  return html`<input type=${type} value=${obj[k] ?? ''} onInput=${e => set({ ...obj, [k]: e.target.value })} ...${rest} />`;
}

export const Empty = ({ children }) => html`<div class="empty">${children}</div>`;

export const PageHead = ({ title, sub, back, children }) => html`
  <div class="page-head">
    <div class="page-title">
      ${back && html`<a class="back" href=${back} aria-label="Back"><${Icon} name="back" /></a>`}
      <div><h1>${title}</h1>${sub && html`<div class="sub">${sub}</div>`}</div>
    </div>
    <div class="page-actions">${children}</div>
  </div>`;

export function Photo({ id, onRemove, onOpen }) {
  const [src, setSrc] = useState(null);
  useEffect(() => { let live = true; getPhoto(id).then(s => live && setSrc(s)); return () => { live = false; }; }, [id]);
  return html`<div class="thumb">
    ${src ? html`<img src=${src} alt="Inspection photo" onClick=${() => onOpen ? onOpen(src) : window.open().document.write('<img style="max-width:100%" src="' + src + '">')} />` : html`<div class="thumb-loading"></div>`}
    ${onRemove && html`<button class="thumb-x" onClick=${onRemove} aria-label="Remove photo"><${Icon} name="x" size=${14} /></button>`}
  </div>`;
}

// Opens the iPhone/iPad camera (or photo library) and stores resized photos.
export function PhotoButton({ onAdd, label = 'Photo' }) {
  const ref = useRef();
  const [busy, setBusy] = useState(false);
  async function onChange(e) {
    const files = [...e.target.files];
    e.target.value = '';
    if (!files.length) return;
    setBusy(true);
    try {
      const ids = [];
      for (const f of files) {
        if (!f.type.startsWith('image/')) continue;
        ids.push(await savePhoto(await resizeImage(f)));
      }
      onAdd(ids);
    } catch (err) { alert('Could not save photo: ' + err.message); }
    setBusy(false);
  }
  return html`<span>
    <input ref=${ref} type="file" accept="image/*" multiple capture="environment" hidden onChange=${onChange} />
    <button type="button" class="btn btn-sm" onClick=${() => ref.current.click()} disabled=${busy}><${Icon} name="camera" size=${16} /> ${busy ? 'Saving…' : label}</button>
  </span>`;
}

export function SearchBox({ value, onInput, placeholder = 'Search…', autoFocus }) {
  return html`<div class="search"><${Icon} name="search" size=${18} /><input type="search" value=${value} placeholder=${placeholder} onInput=${e => onInput(e.target.value)} autoFocus=${autoFocus} /></div>`;
}

// A button that opens a short list of actions.
export function Menu({ label, items, primary }) {
  const [open, setOpen] = useState(false);
  const list = items.filter(Boolean);
  return html`<div class="menu-wrap">
    <button class=${'btn' + (primary ? ' btn-primary' : '')} aria-expanded=${open} onClick=${() => setOpen(!open)}>${label} <${Icon} name="chevron" size=${16} /></button>
    ${open && html`<div class="menu-backdrop" onClick=${() => setOpen(false)}></div>
      <div class=${'menu' + (primary ? ' menu-left' : '')} role="menu">${list.map(it => it.href
        ? html`<a class="menu-item" role="menuitem" href=${it.href} onClick=${() => setOpen(false)}>${it.label}</a>`
        : html`<button class=${'menu-item' + (it.danger ? ' danger' : '')} role="menuitem" onClick=${() => { setOpen(false); it.onClick(); }}>${it.label}</button>`)}</div>`}
  </div>`;
}

export function Tabs({ tabs, value, onChange }) {
  return html`<div class="tabs" role="tablist">${tabs.map(t => html`
    <button role="tab" aria-selected=${value === t.id} class=${'tab' + (value === t.id ? ' active' : '')} onClick=${() => onChange(t.id)}>${t.label}${t.count != null && html` <span class="tab-count">${t.count}</span>`}</button>`)}</div>`;
}
