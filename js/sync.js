// Sync engine: keeps this device's copy and the shop's cloud database in step.
//  - Every local change goes into an outbox (saved on the device, so nothing is lost
//    if the iPad is offline or the app is closed) and is sent as soon as possible.
//  - Changes from other devices arrive live (realtime) and on every catch-up pull.
//  - A record with unsent local changes is never overwritten by an older server copy.
import * as db from './db.js';
import { html, useState, useEffect } from 'htm/preact';

let backend = null;
let shopId = null;
let flushTimer = null;
let flushing = false;
let pulling = false;
const pendingKeys = new Set();
const status = { state: 'idle', pending: 0, lastSync: null, error: '', online: navigator.onLine };
const statusListeners = new Set();

// The sync position belongs to this device's copy of the shop data.
const cursorKey = () => 'bayboard.sync.' + db.getDbName();
const filePath = id => `${shopId}/${id}`;

function setStatus(patch) {
  Object.assign(status, patch);
  for (const f of statusListeners) f({ ...status });
}
export const getStatus = () => ({ ...status });
export function useSyncStatus() {
  const [s, setS] = useState(getStatus());
  useEffect(() => { statusListeners.add(setS); return () => statusListeners.delete(setS); }, []);
  return s;
}

// Shows whether this device's changes have reached the cloud.
export function SyncBadge() {
  const st = useSyncStatus();
  if (!backend) return null;
  const [color, text] = !st.online ? ['#f59e0b', `Offline${st.pending ? ' – ' + st.pending + ' change(s) saved on this device' : ''}`]
    : st.state === 'error' ? ['#ef4444', 'Sync problem – retrying']
    : st.pending ? ['#60a5fa', 'Saving ' + st.pending + '…']
    : ['#22c55e', 'All changes synced'];
  return html`<span class="sync-badge" title=${st.error || ''}><span class="sync-dot" style=${'background:' + color}></span>${text}</span>`;
}

async function refreshPending() {
  const list = await db.outboxAll();
  pendingKeys.clear();
  for (const e of list) pendingKeys.add(e.id);
  setStatus({ pending: list.length });
}

async function enqueue(entry) {
  const e = { ...entry, ts: Date.now() + Math.random() };
  pendingKeys.add(e.id);
  await db.outboxPut(e);
  setStatus({ pending: pendingKeys.size });
  scheduleFlush();
}

function scheduleFlush(ms = 400) {
  clearTimeout(flushTimer);
  flushTimer = setTimeout(flush, ms);
}

const dataUrlToBlob = async d => (await fetch(d)).blob();
const blobToDataUrl = b => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(b); });

// Remove an outbox entry only if nothing newer was queued for it while we were sending.
async function settle(entry) {
  const cur = await db.outboxGet(entry.id);
  if (cur && cur.ts === entry.ts) {
    await db.outboxDelete(entry.id);
    pendingKeys.delete(entry.id);
  }
}

// RO numbers must be unique across devices: if the server refuses one, take the next free number.
function renumber(entry) {
  if (entry.collection !== 'ros' || entry.deleted) return false;
  const ro = db.get('ros', entry.docId);
  if (!ro) return false;
  db.update('ros', ro.id, { number: db.nextNumber('ro', 1001) });
  return true;
}

export async function flush() {
  if (!backend || flushing) return;
  if (!navigator.onLine) { setStatus({ state: 'offline', online: false }); return; }
  flushing = true;
  setStatus({ state: 'syncing' });
  try {
    const entries = (await db.outboxAll()).sort((a, b) => a.ts - b.ts);
    const records = entries.filter(e => e.kind === 'record');
    const photos = entries.filter(e => e.kind === 'photo');
    for (let i = 0; i < records.length; i += 200) {
      const batch = records.slice(i, i + 200);
      const rows = batch.map(e => ({ collection: e.collection, id: e.docId, data: e.data || {}, deleted: !!e.deleted }));
      try {
        await backend.push(shopId, rows);
        for (const e of batch) await settle(e);
      } catch (err) {
        // Find the bad row by sending one at a time.
        for (const e of batch) {
          try {
            await backend.push(shopId, [{ collection: e.collection, id: e.docId, data: e.data || {}, deleted: !!e.deleted }]);
            await settle(e);
          } catch (one) {
            if (one.code === '23505' && renumber(e)) continue;
            throw one;
          }
        }
      }
    }
    for (const e of photos) {
      const data = await db.getLocalPhoto(e.photoId);
      if (data) await backend.upload(filePath(e.photoId), await dataUrlToBlob(data));
      await settle(e);
    }
    await refreshPending();
    setStatus({ state: pendingKeys.size ? 'pending' : 'synced', error: '', online: true });
    if (pendingKeys.size) scheduleFlush(1500);
  } catch (err) {
    console.error('Sync push failed', err);
    setStatus({ state: 'error', error: err.message || String(err) });
    scheduleFlush(15000);
  } finally {
    flushing = false;
  }
}

function applyRows(rows) {
  const items = [];
  for (const r of rows) {
    if (pendingKeys.has('record:' + r.collection + ':' + r.id)) continue; // local edit not sent yet wins
    if (db.isLocalOnly(r.collection, r.id)) continue;
    items.push({ collection: r.collection, id: r.id, data: r.data, deleted: r.deleted });
  }
  return db.applyRemote(items);
}

export async function pull() {
  if (!backend || pulling || !navigator.onLine) return;
  pulling = true;
  try {
    const saved = localStorage.getItem(cursorKey()) || null;
    // Ask again for the last few minutes every time: a change another device was still saving
    // when we last checked can carry an earlier time than one we already have. Re-applying a
    // change we already have is harmless; missing one is not.
    let since = saved ? new Date(Date.parse(saved) - OVERLAP_MS).toISOString() : null;
    let newest = saved;
    for (;;) {
      const rows = await backend.pull(shopId, since, 500);
      await applyRows(rows);
      if (rows.length) since = rows[rows.length - 1].updated_at;
      if (since && (!newest || Date.parse(since) > Date.parse(newest))) newest = since;
      localStorage.setItem(cursorKey(), newest || '');
      if (rows.length < 500) break;
    }
    setStatus({ lastSync: new Date().toISOString(), state: pendingKeys.size ? 'pending' : 'synced', error: '' });
  } catch (err) {
    console.error('Sync pull failed', err);
    setStatus({ state: 'error', error: err.message || String(err) });
  } finally {
    pulling = false;
  }
}

export const hasSyncedBefore = () => localStorage.getItem('bayboard.sync.' + db.getDbName()) !== null;

// Start over and download everything again (fixes a device that missed something).
export async function resync() {
  localStorage.removeItem(cursorKey());
  await pull();
}
// Bump to make every device re-download everything once after an update.
const SYNC_GENERATION = '2';
const OVERLAP_MS = 5 * 60 * 1000;

export async function startSync(be, shop) {
  backend = be;
  shopId = shop;
  const genKey = 'bayboard.syncGen.' + db.getDbName();
  // Any new kind of record (a new section like Used cars) means older versions of the app
  // may have thrown those records away, so start over and download everything once.
  const gen = SYNC_GENERATION + ':' + db.COLLECTIONS.join(',');
  if (localStorage.getItem(genKey) !== gen) { localStorage.removeItem(cursorKey()); localStorage.setItem(genKey, gen); }
  db.setWriteHook((collection, row, deleted) => enqueue({
    id: 'record:' + collection + ':' + row.id, kind: 'record', collection, docId: row.id, data: deleted ? null : row, deleted,
  }));
  db.setPhotoHooks({
    onSave: id => enqueue({ id: 'photo:' + id, kind: 'photo', photoId: id }),
    fetch: async id => { const blob = await backend.download(filePath(id)); return blob ? blobToDataUrl(blob) : null; },
  });
  await refreshPending();
  await pull();
  backend.subscribe(shop, row => applyRows([row]).then(() => setStatus({ lastSync: new Date().toISOString() })));
  flush();
  addEventListener('online', () => { setStatus({ online: true }); pull(); flush(); });
  addEventListener('offline', () => setStatus({ online: false, state: 'offline' }));
  // iPads sleep and drop the live connection: catch up whenever the app comes back.
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { pull(); flush(); } });
  setInterval(() => { pull(); if (pendingKeys.size) flush(); }, 60000);
}
