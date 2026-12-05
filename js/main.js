import { html, render, useState, useEffect } from 'htm/preact';
import { initDB, useDB, settings, saveSettings, all, put, currentUserId, setCurrentUser, setDbName, setSessionUser, getSessionUser, readDatabase, importAll, isLocalOnly, isManager, applyRemote, getDbName } from './db.js';
import { cloudConfig } from './config.js';
import { setCloud } from './cloud.js';
import { startSync, hasSyncedBefore, SyncBadge } from './sync.js';
import { AuthScreen, ShopSetup, NewPassword, FirstSync, Loading } from './views/auth.js';
import { PublicApproval } from './views/public.js';
import { ScanInbox, startInboxWatcher, addToInbox } from './views/scans.js';
import { subscribe } from './db.js';

// Start the scan inbox, and pick up any report shared to BayBoard from another app
// (Android "Share → BayBoard"; the service worker parks the file in a cache).
async function afterBoot() {
  startInboxWatcher(subscribe);
  if (!('caches' in window)) return;
  try {
    const cache = await caches.open('bayboard-share');
    for (const req of await cache.keys()) {
      const res = await cache.match(req);
      const blob = await res.blob();
      const name = decodeURIComponent(new URL(req.url).searchParams.get('name') || 'shared-report.pdf');
      await addToInbox(new File([blob], name, { type: blob.type }), 'share');
      await cache.delete(req);
    }
  } catch (e) { console.warn('Share import failed', e); }
}
import { seedLaborGuide, seedDemo } from './seed.js';
import { Icon } from './ui.js';
import { applyTheme, Avatar, staffPerson } from './branding.js';
import { FluidSpecs } from './views/fluids.js';
import { Board } from './views/board.js';
import { OrdersList, NewOrder, OrderDetail, PrintOrder } from './views/orders.js';
import { CustomersList, CustomerDetail } from './views/customers.js';
import { InspectionsList, InspectionEdit, InspectionReport } from './views/inspections.js';
import { Leads } from './views/leads.js';
import { Warranties } from './views/warranties.js';
import { LaborGuide } from './views/labor.js';
import { Parts } from './views/parts.js';
import { Reports } from './views/reports.js';
import { Finances } from './views/finances.js';
import { installTips } from './tips.js';
import { Inventory, CarDetail } from './views/inventory.js';
import { Settings, MorePage } from './views/settings.js';

import { Home } from './views/home.js';
import { Calendar } from './views/calendar.js';
import { CustomerApproval } from './views/approval.js';

// Sidebar: three short groups. Pages that belong together share one menu item
// and switch with tabs at the top (old links like #/leads still work).
const NAV = [
  { path: 'home', label: 'Home', icon: 'home', mobile: true, group: 'Shop floor' },
  { path: 'board', label: 'Job board', short: 'Board', icon: 'board', mobile: true },
  { path: 'calendar', label: 'Calendar', icon: 'calendar', mobile: true },
  { path: 'orders', label: 'Repair orders', short: 'Orders', icon: 'wrench', mobile: true, group: 'Work' },
  { path: 'inspections', label: 'Inspections', icon: 'clipboard', tabs: [['inspections', 'Inspections'], ['scans', 'Scan inbox']] },
  { path: 'customers', label: 'Customers', icon: 'users', tabs: [['customers', 'Customers'], ['leads', 'Leads']] },
  { path: 'parts', label: 'Parts & specs', icon: 'box', group: 'Shop', tabs: [['parts', 'Parts sourcing'], ['labor', 'Labor guide'], ['fluids', 'Fluid specs']] },
  { path: 'inventory', label: 'Used cars', icon: 'car', manager: true },
  { path: 'finances', label: 'Finances', icon: 'dollar', manager: true, tabs: [['finances', 'Overview'], ['finances/invoices', 'Invoices'], ['finances/payments', 'Payments'], ['finances/tax', 'Sales tax'], ['reports', 'Shop reports'], ['finances/quickbooks', 'QuickBooks']] },
  { path: 'settings', label: 'Settings', icon: 'gear' },
];
const BOTTOM = ['home', 'board', 'orders', 'calendar'];
// Finances and Used cars are for managers only: hidden from techs' menus and pages.
const visibleNav = () => NAV.filter(n => !n.manager || isManager());
function ManagersOnly() {
  return html`<div class="empty"><${Icon} name="lock" size=${28} /><h2 style="margin:8px 0 4px">Managers only</h2><p class="muted" style="margin:0 0 12px">Finances and used car information are only shown to managers.</p><a class="btn" href="#/board">Go to the job board</a></div>`;
}
// Which menu item a route belongs to, and its tab key (e.g. "leads" -> Customers, "finances/tax").
const routeKey = route => route[0] === 'finances' ? route.slice(0, 2).join('/') : route[0];
const navFor = route => {
  const key = routeKey(route), top = route[0];
  return NAV.find(n => n.path === top || (n.tabs || []).some(t => t[0] === key))
    || (top === 'print' ? NAV.find(n => n.path === 'orders') : top === 'report' ? NAV.find(n => n.path === 'inspections') : top === 'warranties' ? NAV.find(n => n.path === 'customers') : null);
};
const onHub = route => route.length === 1 || route[0] === 'finances';

function SubTabs({ item, route }) {
  const key = routeKey(route);
  return html`<nav class="subtabs" aria-label=${item.label}>${item.tabs.map(([k, label]) => html`
    <a href=${'#/' + k} class=${'subtab' + (k === key ? ' active' : '')} aria-current=${k === key ? 'page' : null}>${label}</a>`)}</nav>`;
}

function useRoute() {
  const read = () => (location.hash.replace(/^#\/?/, '') || 'home').split('?')[0].split('/').filter(Boolean);
  const [route, setRoute] = useState(read());
  useEffect(() => {
    const f = () => { setRoute(read()); window.scrollTo(0, 0); };
    addEventListener('hashchange', f);
    return () => removeEventListener('hashchange', f);
  }, []);
  return route;
}

function Page({ route }) {
  const [a, b, c] = route;
  switch (a) {
    case 'home': return html`<${Home} />`;
    case 'scans': return html`<${ScanInbox} />`;
    case 'calendar': return html`<${Calendar} />`;
    case 'approve': return html`<${CustomerApproval} id=${b} />`;
    case 'board': return html`<${Board} />`;
    case 'orders': return b === 'new' ? html`<${NewOrder} />` : b ? html`<${OrderDetail} id=${b} />` : html`<${OrdersList} />`;
    case 'print': return html`<${PrintOrder} id=${b} />`;
    case 'customers': return b ? html`<${CustomerDetail} id=${b} />` : html`<${CustomersList} />`;
    case 'inspections': return b ? html`<${InspectionEdit} id=${b} />` : html`<${InspectionsList} />`;
    case 'report': return html`<${InspectionReport} id=${b} />`;
    case 'leads': return html`<${Leads} />`;
    case 'warranties': return html`<${Warranties} />`;
    case 'labor': return html`<${LaborGuide} />`;
    case 'fluids': return html`<${FluidSpecs} />`;
    case 'parts': return html`<${Parts} />`;
    case 'reports': return html`<${Reports} />`;
    case 'finances': return html`<${Finances} tab=${b || 'overview'} />`;
    case 'inventory': return b ? html`<${CarDetail} id=${b} />` : html`<${Inventory} />`;
    case 'settings': return html`<${Settings} />`;
    case 'more': return html`<${MorePage} nav=${visibleNav()} />`;
    default: return html`<div class="empty">Page not found. <a href="#/board">Go to the job board</a></div>`;
  }
}

// BayBoard is one page, so a tab left open never loads new files. Every GitHub update
// restamps index.html, so watch its date and offer a refresh when it changes.
function useNewVersion() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let first = null, stop = false;
    const check = async () => {
      if (stop || ready) return;
      try {
        const r = await fetch('index.html', { method: 'HEAD', cache: 'no-store' });
        const stamp = r.ok && (r.headers.get('last-modified') || r.headers.get('etag'));
        if (!stamp) return;
        if (first === null) first = stamp;
        else if (stamp !== first) setReady(true);
      } catch {}
    };
    check();
    const t = setInterval(check, 3 * 60 * 1000);
    const onShow = () => document.visibilityState === 'visible' && check();
    document.addEventListener('visibilitychange', onShow);
    addEventListener('focus', onShow);
    return () => { stop = true; clearInterval(t); document.removeEventListener('visibilitychange', onShow); removeEventListener('focus', onShow); };
  }, []);
  return ready;
}

function UpdateBar() {
  return html`<button class="update-bar" onClick=${() => location.reload()}>
    <${Icon} name="check" size=${18} /> BayBoard was updated. <strong>Tap to refresh</strong></button>`;
}

function App() {
  useDB();
  const newVersion = useNewVersion();
  const route = useRoute();
  const s = settings();
  const me = currentUserId();
  const top = route[0];
  const current = navFor(route);
  const themeKey = JSON.stringify(s.theme || {});
  useEffect(() => applyTheme(s), [themeKey]);
  const mePerson = staffPerson(me) || (getSessionUser() && { name: getSessionUser().name });
  const printMode = top === 'print' || top === 'report';
  const kiosk = top === 'approve'; // customer is holding the iPad: hide shop navigation
  return html`
    <div class=${'shell' + (printMode ? ' print-mode' : '') + (kiosk ? ' kiosk' : '')}>
      <aside class="sidebar">
        ${s.logo ? html`<div class="brand has-logo"><img class="brand-logo" src=${s.logo} alt=${s.shopName} /><small>${s.shopName} · BayBoard</small></div>`
          : html`<div class="brand"><img src="icon.svg" alt="" width="30" height="30" /><div><strong>BayBoard</strong><small>${s.shopName}</small></div></div>`}
        <nav>${visibleNav().map(n => html`
          ${n.group && html`<div class="nav-group">${n.group}</div>`}
          ${n.path === 'settings' && html`<div class="nav-spacer"></div>`}
          <a href=${'#/' + n.path} class=${'nav-link' + (current === n ? ' active' : '')}>
            <${Icon} name=${n.icon} /><span>${n.label}</span></a>`)}
        </nav>
        ${getSessionUser() ? html`<div class="whoami"><${SyncBadge} /><span>Signed in as</span><div class="whoami-me"><${Avatar} person=${mePerson} size=${30} /><strong style="color:#fff">${getSessionUser().name}</strong></div></div>`
          : html`<label class="whoami"><span>Using this device</span>
          <select value=${me} onChange=${e => setCurrentUser(e.target.value)}>
            ${s.staff.map(p => html`<option value=${p.id}>${p.name} (${p.role})</option>`)}
          </select>
        </label>`}
      </aside>
      <main class="main">
        ${newVersion && !kiosk && html`<${UpdateBar} />`}
        ${current && !current.mobile && onHub(route) && html`<a class="more-back" href="#/more"><${Icon} name="back" size=${18} /> More</a>`}
        ${current?.tabs && onHub(route) && !(current.manager && !isManager()) && html`<${SubTabs} item=${current} route=${route} />`}
        ${current?.manager && !isManager() ? html`<${ManagersOnly} />` : html`<${Page} route=${route} key=${route.join('/')} />`}</main>
      <nav class="bottom-nav">
        ${BOTTOM.map(p => NAV.find(n => n.path === p)).map(n => html`
          <a href=${'#/' + n.path} class=${current === n ? 'active' : ''}><${Icon} name=${n.icon} /><span>${n.short || n.label}</span></a>`)}
        <a href="#/more" class=${!current || !current.mobile ? 'active' : ''}><${Icon} name="menu" /><span>More</span></a>
      </nav>
    </div>`;
}

// The database only sends lot-car records to managers. A tech's device also drops any it got
// earlier; if that person is later made a manager, their next sync starts over to fetch them.
async function guardLotData(role) {
  const flag = 'bayboard.lotPurged.' + getDbName();
  try {
    if (role !== 'manager') {
      const cars = all('inventory');
      if (cars.length) await applyRemote(cars.map(c => ({ collection: 'inventory', id: c.id, deleted: true })));
      localStorage.setItem(flag, '1');
    } else if (localStorage.getItem(flag)) {
      localStorage.removeItem('bayboard.sync.' + getDbName());
      localStorage.removeItem(flag);
    }
  } catch {}
}

const root = document.getElementById('app');
const mount = vnode => render(vnode, root);

// One cloud connection for the whole app (a second one fights the first over the saved login).
let backendPromise = null;
function makeBackend(cfg) {
  backendPromise ||= cfg.url === 'fake'
    ? import('./backend-fake.js').then(m => m.createFakeBackend())
    : import('./backend-supabase.js').then(m => m.createSupabaseBackend(cfg.url, cfg.key));
  return backendPromise;
}
let authListening = false;

// Single-device mode (no cloud configured): data stays on this device, with demo data.
async function bootLocal() {
  await initDB();
  seedLaborGuide();
  if (!all('customers').length && !all('meta').some(m => m.id === 'seeded')) {
    seedDemo();
    put('meta', { id: 'seeded', value: true });
  }
  mount(html`<${App} />`);
  afterBoot();
}

// Link each login to an entry in the shop's staff list (matching by name first, so
// techs who already had jobs assigned keep their history).
function linkStaff(user, m) {
  let staff = settings().staff;
  let entry = staff.find(p => p.userId === user.id);
  if (!entry) {
    entry = staff.find(p => !p.userId && p.name.trim().toLowerCase() === (m.name || '').trim().toLowerCase());
    if (entry) { entry = { ...entry, userId: user.id, role: m.role }; staff = staff.map(p => p.id === entry.id ? entry : p); }
    else { entry = { id: user.id, userId: user.id, name: m.name || user.email, role: m.role }; staff = [...staff, entry]; }
    saveSettings({ staff });
  }
  return entry;
}

async function bootCloud(cfg) {
  const backend = await makeBackend(cfg);
  if (!authListening) {
    authListening = true;
    backend.onAuthChange(event => {
      if (event === 'PASSWORD_RECOVERY') mount(html`<${NewPassword} backend=${backend} onDone=${() => { location.hash = '/home'; location.reload(); }} />`);
      if (event === 'SIGNED_OUT') location.reload();
    });
  }
  const user = await backend.getUser();
  if (!user) return mount(html`<${AuthScreen} backend=${backend} onDone=${() => bootCloud(cfg)} />`);
  if (location.hash.startsWith('#/new-password')) return mount(html`<${NewPassword} backend=${backend} onDone=${() => { location.hash = '/home'; location.reload(); }} />`);
  mount(html`<${Loading} text="Connecting to your shop…" />`);
  const m = await backend.membership();
  if (!m) return mount(html`<${ShopSetup} backend=${backend} user=${user} onDone=${() => bootCloud(cfg)} />`);

  // Each shop gets its own copy on the device. (The test cloud also separates browser tabs.)
  let dev = '';
  if (backend.kind === 'fake') {
    dev = sessionStorage.getItem('bayboard.fake.device') || Math.random().toString(36).slice(2, 8);
    sessionStorage.setItem('bayboard.fake.device', dev);
  }
  setDbName('bayboard-' + m.shopId + (dev ? '-' + dev : ''));
  await initDB();

  let firstChoice = null, oldData = null;
  if (!hasSyncedBefore() && !all('customers').length) {
    const remote = await backend.count(m.shopId);
    if (remote === 0) {
      oldData = await readDatabase('bayboard');
      const n = oldData?.data.customers.length || 0;
      const summary = n ? `${n} customers, ${oldData.data.ros.length} repair orders, ${oldData.data.leads.length} leads` : '';
      firstChoice = m.role === 'manager' ? await new Promise(res => mount(html`<${FirstSync} localSummary=${summary} onChoose=${res} />`)) : 'fresh';
      mount(html`<${Loading} text=${firstChoice === 'upload' ? 'Uploading your data…' : 'Setting up your shop…'} />`);
    } else mount(html`<${Loading} text="Downloading your shop's data…" />`);
  }

  setCloud({ backend, membership: m, user });
  await startSync(backend, m.shopId);

  if (firstChoice === 'upload') {
    oldData.data.meta = oldData.data.meta.filter(r => !isLocalOnly('meta', r.id));
    await importAll(oldData);
  } else if (firstChoice === 'fresh') {
    seedLaborGuide();
    saveSettings({ shopName: m.shopName, staff: [] });
  }
  const staff = linkStaff(user, m);
  setSessionUser({ id: staff.id, userId: user.id, email: user.email, name: staff.name, role: m.role });
  await guardLotData(m.role);
  mount(html`<${App} />`);
  afterBoot();
}

(async () => {
  try {
    const top = (location.hash.replace(/^#\/?/, '').split('/')[0]) || '';
    const cfg = cloudConfig();
    if (top === 'e') {
      // A customer opening an estimate link: no login, no shop navigation.
      const token = location.hash.split('/')[2] || '';
      if (!cfg) return mount(html`<div class="boot">This link needs the shop's cloud connection.</div>`);
      return mount(html`<${PublicApproval} backend=${await makeBackend(cfg)} token=${token} />`);
    }
    if (cfg) await bootCloud(cfg); else await bootLocal();
  } catch (e) {
    console.error(e);
    root.innerHTML = '<div class="boot">Could not start: ' + e.message + '</div>';
  }
})();

// Behave like an app on iPhone/iPad: no pinch-zoom of the whole screen and no
// double-tap zoom. (Photos still open full size when tapped.)
installTips();
['gesturestart', 'gesturechange'].forEach(t => document.addEventListener(t, e => e.preventDefault(), { passive: false }));
document.addEventListener('touchmove', e => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
if (matchMedia('(display-mode: standalone)').matches || navigator.standalone) document.documentElement.classList.add('standalone');

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
