// Data store: in-memory cache backed by IndexedDB on the device.
// Reads are synchronous from the cache. Writes update the cache instantly, save to
// IndexedDB, and (in cloud mode) are handed to the sync engine through a write hook,
// which queues them and sends them to the shop's cloud database. Changes coming from
// other devices arrive through applyRemote().
import { useState, useEffect } from 'htm/preact';

let DB_NAME = 'bayboard';
const VERSION = 6;
export const COLLECTIONS = ['customers', 'vehicles', 'ros', 'inspections', 'leads', 'warranties', 'laborOps', 'meta', 'appointments', 'scans', 'priceBook', 'scanInbox', 'fluidSpecs', 'inventory'];
const STORES = [...COLLECTIONS, 'photos', 'outbox'];

let idb;
const cache = {};
const listeners = new Set();
const photoCache = new Map();
let writeHook = null;      // (collection, row, deleted) => void
let photoHooks = null;     // { onSave(id), fetch(id) => dataUrl|null }
let sessionUser = null;    // signed-in cloud user { id, name, role }

// Device-only bookkeeping that never syncs.
export const isLocalOnly = (c, id) => c === 'meta' && (id === 'seeded' || id.startsWith('counter:'));

export const setDbName = n => { DB_NAME = n; };
export const getDbName = () => DB_NAME;
export const setWriteHook = f => { writeHook = f; };
export const setPhotoHooks = h => { photoHooks = h; };
export const setSessionUser = u => { sessionUser = u; notify(); };
export const getSessionUser = () => sessionUser;
export const isCloud = () => !!sessionUser;

function openDB(name = DB_NAME) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, VERSION);
    req.onupgradeneeded = () => {
      const d = req.result;
      for (const c of STORES) if (!d.objectStoreNames.contains(c)) d.createObjectStore(c, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function run(store, mode, fn, db = idb) {
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const req = fn(t.objectStore(store));
    t.oncomplete = () => resolve(req ? req.result : undefined);
    t.onerror = () => reject(t.error);
  });
}

export async function initDB() {
  idb = await openDB();
  for (const c of COLLECTIONS) {
    const rows = await run(c, 'readonly', s => s.getAll());
    cache[c] = new Map(rows.map(r => [r.id, r]));
  }
}

// Batch re-renders (a sync can apply hundreds of rows at once).
let notifyQueued = false;
function notify() {
  if (notifyQueued) return;
  notifyQueued = true;
  queueMicrotask(() => { notifyQueued = false; for (const f of listeners) f(); });
}

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export const all = c => [...cache[c].values()];
export const get = (c, id) => cache[c].get(id);
export const find = (c, pred) => all(c).filter(pred);

function emit(c, row, deleted) {
  if (writeHook && !isLocalOnly(c, row.id)) writeHook(c, row, deleted);
}

export function put(c, obj) {
  const now = new Date().toISOString();
  const row = { ...obj, id: obj.id || uid(), createdAt: obj.createdAt || now, updatedAt: now };
  cache[c].set(row.id, row);
  run(c, 'readwrite', s => s.put(row)).catch(e => console.error('save failed', e));
  emit(c, row, false);
  notify();
  return row;
}

export function update(c, id, patch) {
  const cur = get(c, id);
  if (!cur) return null;
  return put(c, { ...cur, ...(typeof patch === 'function' ? patch(cur) : patch) });
}

export function remove(c, id) {
  cache[c].delete(id);
  run(c, 'readwrite', s => s.delete(id)).catch(e => console.error('delete failed', e));
  emit(c, { id }, true);
  notify();
}

export function putMany(c, rows) {
  for (const r of rows) cache[c].set(r.id, r);
  run(c, 'readwrite', s => { let last; for (const r of rows) last = s.put(r); return last; });
  for (const r of rows) emit(c, r, false);
  notify();
}

// Apply changes that came from the cloud (no write hook: they're already saved there).
export async function applyRemote(items) {
  const byCol = {};
  for (const it of items) {
    if (!cache[it.collection]) continue;
    (byCol[it.collection] ||= []).push(it);
    if (it.deleted) cache[it.collection].delete(it.id);
    else cache[it.collection].set(it.id, it.data);
  }
  for (const [c, list] of Object.entries(byCol)) {
    await run(c, 'readwrite', s => { let last; for (const it of list) last = it.deleted ? s.delete(it.id) : s.put(it.data); return last; });
  }
  if (items.length) notify();
}

// ---- Outbox: changes waiting to be sent to the cloud ----
export const outboxAll = () => run('outbox', 'readonly', s => s.getAll());
export const outboxPut = entry => run('outbox', 'readwrite', s => s.put(entry));
export const outboxGet = id => run('outbox', 'readonly', s => s.get(id));
export const outboxDelete = id => run('outbox', 'readwrite', s => s.delete(id));

// ---- Photos, signatures and scan files (stored separately so lists stay fast) ----
export async function savePhoto(dataUrl) {
  const id = uid();
  photoCache.set(id, dataUrl);
  await run('photos', 'readwrite', s => s.put({ id, dataUrl, createdAt: new Date().toISOString() }));
  if (photoHooks) photoHooks.onSave(id);
  return id;
}
export async function getLocalPhoto(id) {
  if (photoCache.has(id)) return photoCache.get(id);
  const row = await run('photos', 'readonly', s => s.get(id));
  if (row) photoCache.set(id, row.dataUrl);
  return row ? row.dataUrl : null;
}
export async function getPhoto(id) {
  const local = await getLocalPhoto(id);
  if (local || !photoHooks) return local;
  // Taken on another device: download once, then keep a copy here.
  const remote = await photoHooks.fetch(id).catch(() => null);
  if (remote) {
    photoCache.set(id, remote);
    await run('photos', 'readwrite', s => s.put({ id, dataUrl: remote, createdAt: new Date().toISOString() }));
  }
  return remote;
}
export function deletePhoto(id) {
  photoCache.delete(id);
  run('photos', 'readwrite', s => s.delete(id));
}

// ---- Settings + counters ----
export const DEFAULT_SETTINGS = {
  id: 'settings',
  shopName: 'My Auto Repair',
  phone: '', email: '', address: '',
  laborRate: 145,
  taxRate: 7,
  taxLabor: false,
  partsMarkup: 50,
  shopSuppliesPct: 5,
  shopSuppliesMax: 35,
  warrantyMonths: 24,
  warrantyMiles: 24000,
  // Warranty choices offered on each job. The first one is the default.
  warrantyPlans: [
    { id: 'std', name: 'Standard', months: 24, miles: 24000 },
    { id: 'premium', name: 'Premium parts', months: 36, miles: 36000 },
    { id: 'economy', name: 'Economy parts', months: 12, miles: 12000 },
    { id: 'used', name: 'Used / rebuilt part', months: 3, miles: 3000 },
    { id: 'labor90', name: 'Labor only (90 days)', months: 3, miles: 0, coverage: 'Labor only' },
    { id: 'none', name: 'No warranty (customer-supplied part)', months: 0, miles: 0 },
  ],
  bays: 4,
  bayInfo: {}, // { '2': { down: true, note: 'Lift hydraulic leak', since: iso } }
  staff: [
    { id: 'mgr', name: 'Manager', role: 'manager' },
    { id: 't1', name: 'Tech 1', role: 'tech' },
    { id: 't2', name: 'Tech 2', role: 'tech' },
    { id: 't3', name: 'Tech 3', role: 'tech' },
  ],
  suppliers: [
    { id: 'partstech', name: 'PartsTech', enabled: true, account: '', url: 'https://app.partstech.com/', search: '' },
    { id: 'oreilly', name: "O'Reilly (First Call)", enabled: true, account: '', url: 'https://www.firstcallonline.com/', search: 'https://www.oreillyauto.com/search?q={q}' },
    { id: 'autozone', name: 'AutoZone Pro', enabled: true, account: '', url: 'https://www.autozonepro.com/', search: 'https://www.autozone.com/searchresult?searchText={q}' },
    { id: 'napa', name: 'NAPA (PROLink)', enabled: true, account: '', url: 'https://www.napaprolink.com/', search: 'https://www.napaonline.com/en/search?text={q}' },
    { id: 'advance', name: 'Advance Pro / Carquest', enabled: true, account: '', url: 'https://www.advancepro.com/', search: 'https://shop.advanceautoparts.com/web/SearchResults?searchTerm={q}' },
    { id: 'worldpac', name: 'Worldpac speedDIAL', enabled: true, account: '', url: 'https://speeddial.worldpac.com/', search: '' },
    { id: 'rockauto', name: 'RockAuto', enabled: true, account: '', url: 'https://www.rockauto.com/', search: 'https://www.rockauto.com/en/partsearch/?partnum={q}' },
    { id: 'dealer', name: 'Dealer parts dept.', enabled: true, account: '', url: '', search: '' },
  ],
};

export function settings() {
  const s = get('meta', 'settings');
  return s ? { ...DEFAULT_SETTINGS, ...s } : DEFAULT_SETTINGS;
}
export function saveSettings(patch) {
  return put('meta', { ...settings(), ...patch, id: 'settings' });
}
// Next RO number: never reuses a number any device has already used.
export function nextNumber(key, start) {
  const row = get('meta', 'counter:' + key);
  const maxUsed = key === 'ro' ? Math.max(0, ...all('ros').map(r => Number(r.number) || 0)) : 0;
  const n = Math.max(row ? row.value : start - 1, maxUsed) + 1;
  put('meta', { id: 'counter:' + key, value: n });
  return n;
}

// Who is using this device. In cloud mode it's the signed-in login; in local mode
// each phone/iPad picks a person from the staff list.
// Managers see the money (Finances, Used cars). Cloud: the login's role in the shop.
// One device without logins: the role of whoever is picked as using this device.
export function isManager() {
  if (sessionUser) return sessionUser.role === 'manager';
  const me = (settings().staff || []).find(p => p.id === currentUserId());
  return !me || me.role === 'manager';
}

export function currentUserId() {
  if (sessionUser) return sessionUser.id;
  try { return localStorage.getItem('bayboard.user') || 'mgr'; } catch { return 'mgr'; }
}
export function setCurrentUser(id) {
  try { localStorage.setItem('bayboard.user', id); } catch {}
  notify();
}

// ---- Backup / moving data ----
export async function exportAll() {
  const out = { app: 'bayboard', version: 1, exportedAt: new Date().toISOString(), data: {} };
  for (const c of COLLECTIONS) out.data[c] = all(c);
  out.data.photos = await run('photos', 'readonly', s => s.getAll());
  return out;
}

// Read another device database (e.g. the pre-cloud local data) without opening it as main.
export async function readDatabase(name) {
  const dbs = indexedDB.databases ? await indexedDB.databases() : [{ name }];
  if (!dbs.some(d => d.name === name)) return null;
  const other = await openDB(name);
  const out = { app: 'bayboard', version: 1, data: {} };
  for (const c of [...COLLECTIONS, 'photos']) out.data[c] = await run(c, 'readonly', s => s.getAll(), other);
  other.close();
  return out;
}

// Replace everything on this device with a backup. In cloud mode the write hook also
// sends every record (and photo) up to the shop's cloud database.
export async function importAll(json) {
  if (!json || json.app !== 'bayboard') throw new Error('Not a BayBoard backup file');
  for (const c of [...COLLECTIONS, 'photos']) {
    await run(c, 'readwrite', s => s.clear());
    const rows = json.data[c] || [];
    if (rows.length) await run(c, 'readwrite', s => { for (const r of rows) s.put(r); });
    if (c !== 'photos') {
      cache[c] = new Map(rows.map(r => [r.id, r]));
      for (const r of rows) emit(c, r, false);
    } else if (photoHooks) for (const r of rows) photoHooks.onSave(r.id);
  }
  photoCache.clear();
  notify();
}
export async function wipeAll() {
  for (const c of [...COLLECTIONS, 'photos']) {
    await run(c, 'readwrite', s => s.clear());
    if (c !== 'photos') cache[c] = new Map();
  }
  photoCache.clear();
  notify();
}

// Re-render a component whenever data changes.
export function useDB() {
  const [, setTick] = useState(0);
  useEffect(() => {
    const f = () => setTick(t => t + 1);
    listeners.add(f);
    return () => listeners.delete(f);
  }, []);
}
export const subscribe = f => { listeners.add(f); return () => listeners.delete(f); };
