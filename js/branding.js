// Shop look: color themes, shop logo, and a picture (or initials) for each person.
import { html } from 'htm/preact';
import { settings } from './db.js';

// brand = sidebar / bottom bar, primary = buttons and links, accent = highlights.
export const THEMES = [
  { id: 'classic', name: 'Classic Blue', brand: '#0f172a', primary: '#2563eb', accent: '#f59e0b' },
  { id: 'red', name: 'Race Red', brand: '#1c1917', primary: '#dc2626', accent: '#facc15' },
  { id: 'orange', name: 'Garage Orange', brand: '#18181b', primary: '#ea580c', accent: '#fb923c' },
  { id: 'yellow', name: 'Shop Yellow', brand: '#0a0a0a', primary: '#a16207', accent: '#facc15' },
  { id: 'green', name: 'Forest Green', brand: '#052e16', primary: '#15803d', accent: '#a3e635' },
  { id: 'teal', name: 'Teal', brand: '#042f2e', primary: '#0f766e', accent: '#5eead4' },
  { id: 'ocean', name: 'Ocean', brand: '#0c4a6e', primary: '#0284c7', accent: '#7dd3fc' },
  { id: 'purple', name: 'Royal Purple', brand: '#1e1b4b', primary: '#7c3aed', accent: '#f472b6' },
  { id: 'steel', name: 'Steel Gray', brand: '#334155', primary: '#475569', accent: '#f59e0b' },
  { id: 'chevy', name: 'Gold & Black', brand: '#111111', primary: '#b45309', accent: '#fbbf24' },
];

const hex = c => /^#[0-9a-f]{6}$/i.test(c || '') ? c : null;
const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
const toHex = a => '#' + a.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const mix = (a, b, t) => toHex(rgb(a).map((v, i) => v + (rgb(b)[i] - v) * t)); // t = share of b
const lum = c => { const [r, g, b] = rgb(c).map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };

// The colors in use: a preset, or the shop's own picks.
export function themeColors(s = settings()) {
  const t = s.theme || {};
  const base = THEMES.find(x => x.id === t.preset) || THEMES[0];
  if (t.preset !== 'custom') return base;
  return { ...base, brand: hex(t.brand) || base.brand, primary: hex(t.primary) || base.primary, accent: hex(t.accent) || base.accent };
}

// Apply the theme to the whole app through CSS variables.
export function applyTheme(s = settings()) {
  const c = themeColors(s);
  // Buttons must stay readable: darken a light button color until white text has enough contrast.
  let primary = c.primary;
  for (let i = 0; i < 10 && contrast(primary, '#ffffff') < 3.2; i++) primary = mix(primary, '#000000', .12);
  const root = document.documentElement.style;
  root.setProperty('--brand', c.brand);
  root.setProperty('--primary', primary);
  root.setProperty('--accent', c.accent);
  root.setProperty('--primary-dark', mix(primary, '#000000', .18));
  root.setProperty('--primary-soft', mix(primary, '#ffffff', .91));
  root.setProperty('--primary-line', mix(primary, '#ffffff', .7));
  root.setProperty('--accent-soft', mix(c.accent, c.brand, .8));
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', c.brand);
}

// ---- Pictures ----
// Shrink a picked photo in the browser so it syncs quickly (a phone photo is several MB).
export function shrinkImage(file, { max = 160, square = false, type = 'image/jpeg', quality = 0.85 } = {}) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\//.test(file.type)) return reject(new Error('Pick a picture file (JPG or PNG).'));
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      let sx = 0, sy = 0, sw = img.naturalWidth, sh = img.naturalHeight;
      if (square) { const side = Math.min(sw, sh); sx = (sw - side) / 2; sy = (sh - side) / 2; sw = sh = side; }
      const scale = Math.min(1, max / Math.max(sw, sh));
      const w = Math.max(1, Math.round(sw * scale)), h = Math.max(1, Math.round(sh * scale));
      const cv = document.createElement('canvas');
      cv.width = w; cv.height = h;
      const ctx = cv.getContext('2d');
      if (type === 'image/jpeg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); }
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
      URL.revokeObjectURL(url);
      resolve(cv.toDataURL(type, quality));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("That picture couldn't be opened.")); };
    img.src = url;
  });
}

const AVATAR_COLORS = ['#2563eb', '#dc2626', '#16a34a', '#d97706', '#7c3aed', '#0891b2', '#db2777', '#475569'];
export const initials = name => (name || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';
export const avatarColor = p => hex(p?.color) || AVATAR_COLORS[[...(p?.id || p?.name || '')].reduce((a, ch) => a + ch.charCodeAt(0), 0) % AVATAR_COLORS.length];

// A person's picture, or their initials on a colored circle.
export function Avatar({ person, size = 32 }) {
  const style = `width:${size}px;height:${size}px;font-size:${Math.round(size * .4)}px;` + (person?.avatar ? '' : `background:${avatarColor(person)}`);
  return person?.avatar
    ? html`<img class="avatar" src=${person.avatar} alt="" style=${style} />`
    : html`<span class="avatar" style=${style} aria-hidden="true">${initials(person?.name)}</span>`;
}
export const staffPerson = id => settings().staff.find(p => p.id === id);
