import { html, useState } from 'htm/preact';
import { useDB, all, get, put, update, remove, putMany, settings, saveSettings, uid, currentUserId } from '../db.js';
import { ScanModal } from '../scanner.js';
import { Icon, PageHead, Modal, Field, Empty, Badge, SearchBox } from '../ui.js';
import { money, num, partPrice, supplierSearchUrl, vehicleLabel, customerName, fmtDate, fmtDateTime, OPEN_STATUSES } from '../util.js';

const AVAIL = ['In stock – local', 'Same day', 'Next day', '2+ days', 'Special order'];

export function setPartStatus(roId, jobId, partId, patch) {
  update('ros', roId, cur => ({ jobs: cur.jobs.map(j => j.id !== jobId ? j : { ...j, parts: j.parts.map(p => p.id === partId ? { ...p, ...patch } : p) }) }));
}

// Every ordered part with an expected arrival, for the calendar and home page.
export function partsArrivals() {
  const out = [];
  for (const r of all('ros')) {
    if (!OPEN_STATUSES.includes(r.status)) continue;
    for (const j of r.jobs || []) for (const p of j.parts || []) if (p.status === 'ordered') out.push({ r, j, p });
  }
  return out.sort((a, b) => (a.p.eta || 'z').localeCompare(b.p.eta || 'z'));
}

const normPn = s => (s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

// ---- Calling / texting the store rep ----
export const findSupplier = name => settings().suppliers.find(x => x.name === name);
const digits = p => (p || '').replace(/[^\d+]/g, '');
export function StoreCall({ name, part, vehicle, compact }) {
  const sup = findSupplier(name);
  if (!sup) return null;
  const repNum = digits(sup.repPhone), storeNum = digits(sup.phone);
  if (!repNum && !storeNum) return compact ? null : html`<a class="small" href="#/parts">Add ${name}'s phone</a>`;
  const first = (sup.rep || '').split(' ')[0];
  const what = part ? [part.qty > 1 ? part.qty + 'x' : '', part.brand, part.name, part.partNumber && '#' + part.partNumber].filter(Boolean).join(' ') : '';
  const veh = vehicle ? [vehicle.year, vehicle.make, vehicle.model, vehicle.engine].filter(Boolean).join(' ') + (vehicle.vin ? ' VIN ' + vehicle.vin : '') : '';
  const body = [`Hi${first ? ' ' + first : ''}, it's ${settings().shopName}${sup.account ? ' (acct ' + sup.account + ')' : ''}.`, what && 'Need: ' + what, veh && 'For: ' + veh, 'Price and how soon?'].filter(Boolean).join('\n');
  return html`<span class="store-call">
    ${repNum && html`<a class="btn btn-sm" href=${'tel:' + repNum}><${Icon} name="phone" size=${14} /> Call ${first || 'rep'}</a>
      <a class="btn btn-sm" href=${'sms:' + repNum + '?&body=' + encodeURIComponent(body)}><${Icon} name="message" size=${14} /> Text</a>`}
    ${storeNum && html`<a class="btn btn-sm" href=${'tel:' + storeNum}><${Icon} name="phone" size=${14} /> ${repNum ? 'Store' : 'Call ' + name.split(' ')[0]}</a>`}
  </span>`;
}

// ---- Checking in a delivered part ----
const sameish = (a, b) => { a = normPn(a); b = normPn(b); return !!a && !!b && (a === b || (Math.min(a.length, b.length) >= 5 && (a.includes(b) || b.includes(a)))); };

export function ReceivePartModal({ item, initialPn = '', onClose }) {
  const { r, j, p } = item;
  const [got, setGot] = useState(initialPn);
  const [qtyOk, setQtyOk] = useState(true);
  const [anyway, setAnyway] = useState(false);
  const [scan, setScan] = useState(false);
  const v = get('vehicles', r.vehicleId);
  const ordered = p.partNumber || '';
  const match = ordered && got && sameish(got, ordered);
  const upcOnly = got && /^\d{11,14}$/.test(normPn(got)) && !/^\d+$/.test(normPn(ordered));
  const mismatch = !!ordered && !!got && !match;
  const canConfirm = qtyOk && (!ordered ? true : match || anyway);
  const receive = () => {
    setPartStatus(r.id, j.id, p.id, {
      status: 'received', receivedAt: new Date().toISOString(), receivedBy: currentUserId(),
      receivedPn: got || ordered, verified: !!match, mismatch: mismatch && anyway, problem: '',
      ...(!ordered && got ? { partNumber: got } : {}),
    });
    onClose();
  };
  const wrongPart = () => {
    setPartStatus(r.id, j.id, p.id, { problem: 'Wrong part delivered' + (got ? ' (' + got + ')' : '') + ' – ' + new Date().toLocaleString() });
    onClose();
  };
  return html`<${Modal} title="Check in part" onClose=${onClose} footer=${html`
    <button class="btn btn-danger" onClick=${wrongPart}>Wrong part</button><span class="spacer"></span>
    <button class="btn btn-green" disabled=${!canConfirm} onClick=${receive}><${Icon} name="check" size=${16} /> Confirm received</button>`}>
    <div class="receive-ordered">
      <div class="small muted">Ordered from ${p.supplier || 'store'} for RO #${r.number} · ${vehicleLabel(v)} · ${j.name}</div>
      <div class="receive-part">${[p.brand, p.name].filter(Boolean).join(' ') || 'Part'}${num(p.qty) > 1 ? html` <span class="muted">× ${p.qty}</span>` : ''}</div>
      <div>Part # <strong class="receive-pn">${ordered || '(none recorded)'}</strong></div>
    </div>
    <div class="field" style="margin-top:12px">
      <span class="field-label">Part # on the box</span>
      <button class="btn btn-primary btn-block" onClick=${() => setScan(true)}><${Icon} name="scan" /> Scan the box</button>
      <input value=${got} placeholder="or type the number on the label" style="text-transform:uppercase" onInput=${e => { setGot(e.target.value); setAnyway(false); }} />
    </div>
    ${match && html`<div class="alert alert-green" style="margin-top:10px">✓ Matches what was ordered.</div>`}
    ${upcOnly && html`<div class="alert" style="margin-top:10px">That looks like the store's UPC barcode, not the part number. Type the part # printed on the label.</div>`}
    ${mismatch && !upcOnly && html`<div class="alert alert-red" style="margin-top:10px"><strong>Doesn't match.</strong> Ordered ${ordered}, box says ${got}.
      <label class="row small" style="margin-top:6px"><input type="checkbox" checked=${anyway} onChange=${e => setAnyway(e.target.checked)} /> It's the right part (interchange / superseded number). Accept it.</label></div>`}
    ${num(p.qty) > 1 && html`<label class="row" style="margin-top:10px"><input type="checkbox" checked=${qtyOk} onChange=${e => setQtyOk(e.target.checked)} /> All ${p.qty} are here</label>`}
    ${!ordered && html`<p class="small muted">No part number was recorded when this was ordered. What you enter is saved on the RO.</p>`}
    ${scan && html`<${ScanModal} kind="part" title="Scan the part box" onClose=${() => setScan(false)} onResult=${t => { setScan(false); setGot(t); setAnyway(false); }} />`}
  <//>`;
}

// A delivery shows up: scan each box and it finds the RO the part was ordered for.
function DeliveryModal({ onClose }) {
  const [pn, setPn] = useState('');
  const [scan, setScan] = useState(false);
  const [pick, setPick] = useState(null);
  const ordered = partsArrivals();
  const hits = pn.trim() ? ordered.filter(x => sameish(x.p.partNumber, pn) || (x.p.name && pn.length > 3 && x.p.name.toLowerCase().includes(pn.toLowerCase()))) : [];
  return html`<${Modal} title="Check in a delivery" onClose=${onClose}>
    <p class="small muted" style="margin-top:0">Scan or type the part # on each box. BayBoard finds which repair order it's for.</p>
    <button class="btn btn-primary btn-block btn-lg" onClick=${() => setScan(true)}><${Icon} name="scan" /> Scan a box</button>
    <input style="margin-top:8px;text-transform:uppercase" value=${pn} placeholder="or type the part #" onInput=${e => setPn(e.target.value)} />
    ${pn.trim() && (hits.length ? html`<div class="list" style="box-shadow:none;border:1px solid var(--line);margin-top:10px">${hits.map(x => html`
      <button class="list-item" onClick=${() => setPick(x)}>
        <div class="list-main"><div class="list-title">${[x.p.brand, x.p.name].filter(Boolean).join(' ')} <span class="muted small">#${x.p.partNumber}</span></div>
          <div class="list-sub">RO #${x.r.number} · ${vehicleLabel(get('vehicles', x.r.vehicleId))} · ${x.p.supplier}</div></div>
        <span class="btn btn-sm btn-green">Check in</span></button>`)}</div>`
      : html`<div class="alert" style="margin-top:10px">No open order is waiting on ${pn}. Check the label, or it may be for a job not marked "Ordered" yet.</div>`)}
    ${!pn.trim() && html`<p class="small muted">${ordered.length} part(s) on order right now.</p>`}
    ${scan && html`<${ScanModal} kind="part" title="Scan the part box" onClose=${() => setScan(false)} onResult=${t => { setScan(false); setPn(t); }} />`}
    ${pick && html`<${ReceivePartModal} item=${pick} initialPn=${pn} onClose=${() => { setPick(null); setPn(''); }} />`}
  <//>`;
}

// ---- Account price book ----
// Your commercial-account cost for each part at each store. Filled by importing the
// store's price list / order history (CSV) and automatically from every quote you enter.

export function rememberPrice(p) {
  if (!p || !p.supplier || !p.partNumber || !num(p.cost)) return;
  const existing = all('priceBook').find(x => x.supplier === p.supplier && normPn(x.partNumber) === normPn(p.partNumber));
  const row = { supplier: p.supplier, partNumber: p.partNumber, brand: p.brand || '', name: p.name || '', cost: num(p.cost), source: 'quote' };
  if (existing) { if (num(existing.cost) !== row.cost || !existing.name) update('priceBook', existing.id, { ...row, name: row.name || existing.name }); }
  else put('priceBook', row);
}

export function priceMatches(q, limit = 30) {
  const words = (q || '').toLowerCase().split(/\s+/).filter(w => w.length > 1);
  const pn = normPn(q);
  if (!words.length) return [];
  return all('priceBook')
    .map(x => {
      const hay = [x.partNumber, x.brand, x.name, x.supplier].join(' ').toLowerCase();
      let score = pn.length >= 3 && normPn(x.partNumber) === pn ? 100 : 0;
      for (const w of words) if (hay.includes(w)) score += 1;
      return { x, score };
    })
    .filter(r => r.score >= Math.min(2, words.length) || r.score >= 100)
    .sort((a, b) => b.score - a.score || a.x.cost - b.x.cost)
    .slice(0, limit).map(r => r.x);
}

// ---- Automatic part lookup ----
// For a part line, find the best known part number + your cost at each store, from:
//   1. your account price book (imported price lists + every past quote), matched by part #
//   2. the parts you used last time on the same job for the same make/model
//   3. the price book, matched by part description
// Returns one option per store, cheapest first.
const sameVehicle = (a, b) => a && b && (a.make || '').toLowerCase() === (b.make || '').toLowerCase() && (a.model || '').toLowerCase() === (b.model || '').toLowerCase();
const sameJob = (a, b) => (a.laborOpId && a.laborOpId === b.laborOpId) || (a.name || '').toLowerCase() === (b.name || '').toLowerCase();

function partHistory(job, vehicle, excludeRoId) {
  const out = [];
  for (const r of all('ros')) {
    if (r.id === excludeRoId) continue;
    const v = get('vehicles', r.vehicleId);
    if (!sameVehicle(v, vehicle)) continue;
    for (const j of r.jobs || []) if (sameJob(j, job) && j.approval !== 'declined') for (const p of j.parts || []) if (p.partNumber && p.supplier) out.push({ ...p, when: r.updatedAt || r.createdAt });
  }
  return out.sort((a, b) => (b.when || '').localeCompare(a.when || ''));
}

const bookCost = (supplier, pn) => all('priceBook').find(x => x.supplier === supplier && normPn(x.partNumber) === normPn(pn));

export function supplierOptions(part, job, vehicle, roId) {
  const best = new Map();
  const offer = (o, rank) => {
    const cur = best.get(o.supplier);
    if (!cur || rank < cur.rank || (rank === cur.rank && o.cost < cur.cost)) best.set(o.supplier, { ...o, rank });
  };
  if (part.partNumber) for (const x of all('priceBook')) if (normPn(x.partNumber) === normPn(part.partNumber)) offer({ supplier: x.supplier, partNumber: x.partNumber, brand: x.brand, name: x.name, cost: num(x.cost), source: 'Price on file' }, 1);
  const words = (part.name || '').toLowerCase();
  for (const h of partHistory(job, vehicle, roId)) {
    if (words && h.name && !h.name.toLowerCase().split(/\s+/).some(w => w.length > 3 && words.includes(w))) continue;
    const fresh = bookCost(h.supplier, h.partNumber);
    offer({ supplier: h.supplier, partNumber: h.partNumber, brand: h.brand, name: h.name, cost: num(fresh ? fresh.cost : h.cost), source: 'Used last time on a ' + vehicle.make + ' ' + vehicle.model }, 2);
  }
  for (const x of priceMatches(part.name || job.name, 40)) offer({ supplier: x.supplier, partNumber: x.partNumber, brand: x.brand, name: x.name, cost: num(x.cost), source: 'Price on file' }, 3);
  return [...best.values()].sort((a, b) => a.cost - b.cost);
}

// When a job is added: bring in the parts used last time for this job on this make/model,
// with today's prices from the price book.
export function partsFromLastTime(job, vehicle, roId) {
  if (!vehicle) return [];
  const hist = partHistory(job, vehicle, roId);
  if (!hist.length) return [];
  const latest = hist[0].when;
  return hist.filter(h => h.when === latest).map(h => {
    const fresh = bookCost(h.supplier, h.partNumber);
    const cost = num(fresh ? fresh.cost : h.cost);
    return { id: uid(), name: h.name, partNumber: h.partNumber, brand: h.brand, supplier: h.supplier, cost, price: partPrice(cost), qty: h.qty || 1, status: 'quoted', autoFrom: 'last time' };
  });
}

// Find columns in a store's CSV export by their header names.
function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',' || ch === '\t') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(c => c.trim()));
}
const COLS = {
  partNumber: /part\s*(#|no|num)|^part$|item\s*(#|no|num)?|sku|catalog|^p\/?n$/i,
  name: /desc|name|product|title/i,
  brand: /brand|line|mfr|manufacturer|make/i,
  cost: /your|net|cost|price|each|unit|account/i,
  list: /list|retail|msrp/i,
};
function guessColumns(header) {
  const map = {};
  for (const [k, re] of Object.entries(COLS)) {
    const idx = header.findIndex((h, i) => re.test(h) && !Object.values(map).includes(i) && !(k === 'cost' && COLS.list.test(h)));
    if (idx >= 0) map[k] = idx;
  }
  return map;
}

function PriceImportModal({ onClose }) {
  const sups = settings().suppliers;
  const [supplier, setSupplier] = useState(sups[0]?.name || '');
  const [rows, setRows] = useState(null);
  const [map, setMap] = useState({});
  const [msg, setMsg] = useState('');
  async function onFile(e) {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    const r = parseCsv(await f.text());
    if (r.length < 2) return setMsg('That file has no rows.');
    setRows(r); setMap(guessColumns(r[0])); setMsg('');
  }
  const header = rows?.[0] || [];
  const body = rows ? rows.slice(1) : [];
  const usable = body.filter(r => r[map.partNumber] && num(String(r[map.cost] || '').replace(/[$,]/g, '')));
  const doImport = () => {
    const existing = new Map(all('priceBook').filter(x => x.supplier === supplier).map(x => [normPn(x.partNumber), x]));
    const now = new Date().toISOString();
    const out = usable.map(r => {
      const pn = r[map.partNumber].trim();
      const prev = existing.get(normPn(pn));
      return {
        id: prev?.id || uid(), createdAt: prev?.createdAt || now, updatedAt: now, supplier, partNumber: pn,
        name: map.name != null ? r[map.name].trim() : prev?.name || '', brand: map.brand != null ? r[map.brand].trim() : prev?.brand || '',
        cost: num(String(r[map.cost]).replace(/[$,]/g, '')), list: map.list != null ? num(String(r[map.list]).replace(/[$,]/g, '')) : '', source: 'import',
      };
    });
    putMany('priceBook', out);
    alert(out.length + ' prices imported for ' + supplier + '.');
    onClose();
  };
  const colSelect = k => html`<select value=${map[k] ?? ''} onChange=${e => setMap({ ...map, [k]: e.target.value === '' ? undefined : Number(e.target.value) })}>
    <option value="">— none —</option>${header.map((h, i) => html`<option value=${i}>${h || 'Column ' + (i + 1)}</option>`)}</select>`;
  return html`<${Modal} title="Import account prices" wide onClose=${onClose} footer=${rows && html`<button class="btn" onClick=${onClose}>Cancel</button><button class="btn btn-primary" disabled=${!usable.length} onClick=${doImport}>Import ${usable.length} prices</button>`}>
    <div class="stack">
      <p style="margin:0" class="small">Export a price list, order history or invoice list as CSV/Excel-CSV from the store's commercial site (First Call, AutoZone Pro, PROLink, Advance Pro, speedDIAL) or ask your rep for your account price file. Re-import any time to refresh prices.</p>
      <div class="grid grid-2">
        <${Field} label="Which store is this from?"><select value=${supplier} onChange=${e => setSupplier(e.target.value)}>${sups.map(s => html`<option value=${s.name}>${s.name}</option>`)}</select><//>
        <${Field} label="CSV file"><input type="file" accept=".csv,.txt,text/csv" onChange=${onFile} /><//>
      </div>
      ${msg && html`<div class="note">${msg}</div>`}
      ${rows && html`
        <div class="grid grid-3">
          <${Field} label="Part number column">${colSelect('partNumber')}<//>
          <${Field} label="Your cost column">${colSelect('cost')}<//>
          <${Field} label="Description column">${colSelect('name')}<//>
          <${Field} label="Brand / line column">${colSelect('brand')}<//>
          <${Field} label="List price column">${colSelect('list')}<//>
        </div>
        <div class="small muted">Preview (first 5 of ${body.length} rows, ${usable.length} usable):</div>
        <div class="table-wrap"><table><thead><tr><th>Part #</th><th>Description</th><th>Brand</th><th class="right">Your cost</th></tr></thead>
          <tbody>${usable.slice(0, 5).map(r => html`<tr><td>${r[map.partNumber]}</td><td>${map.name != null ? r[map.name] : ''}</td><td>${map.brand != null ? r[map.brand] : ''}</td><td class="right">${money(String(r[map.cost]).replace(/[$,]/g, ''))}</td></tr>`)}</tbody></table></div>`}
    </div>
  <//>`;
}

function PriceBookCard() {
  const [q, setQ] = useState('');
  const [importing, setImporting] = useState(false);
  const book = all('priceBook');
  const rows = q.trim() ? priceMatches(q, 50) : [];
  const bySupplier = {};
  for (const x of book) bySupplier[x.supplier] = (bySupplier[x.supplier] || 0) + 1;
  return html`<div class="card">
    <div class="card-head"><h2>Account price book</h2><button class="btn btn-sm" onClick=${() => setImporting(true)}><${Icon} name="plus" size=${16} /> Import store prices (CSV)</button></div>
    <p class="small muted" style="margin-top:0">${book.length} prices on file${Object.keys(bySupplier).length ? ': ' + Object.entries(bySupplier).map(([k, n]) => k + ' ' + n).join(' · ') : ''}. Every quote you enter is saved here too, so prices fill in automatically next time.</p>
    <${SearchBox} value=${q} onInput=${setQ} placeholder="Part number or description (e.g. D1089, brake pads)" />
    ${rows.length > 0 && html`<div class="table-wrap" style="margin-top:8px"><table>
      <thead><tr><th>Store</th><th>Part</th><th class="right">Your cost</th><th class="right">Sell</th><th>Updated</th><th></th></tr></thead>
      <tbody>${rows.map(x => html`<tr><td>${x.supplier}</td><td>${x.brand} ${x.name}<div class="small muted">${x.partNumber}</div></td>
        <td class="right">${money(x.cost)}</td><td class="right">${money(partPrice(x.cost))}</td><td class="small">${fmtDate(x.updatedAt)}</td>
        <td><button class="icon-btn" onClick=${() => confirm('Remove this price?') && remove('priceBook', x.id)}><${Icon} name="trash" size=${16} /></button></td></tr>`)}</tbody></table></div>`}
    ${q.trim() && !rows.length && html`<p class="muted small">No prices on file match.</p>`}
    ${importing && html`<${PriceImportModal} onClose=${() => setImporting(false)} />`}
  </div>`;
}

export function SupplierButtons({ query }) {
  const sups = settings().suppliers.filter(s => s.enabled);
  return html`<div class="row">${sups.map(s => {
    const url = supplierSearchUrl(s, query);
    return url ? html`<a class="btn btn-sm" href=${url} target="_blank" rel="noopener">${s.name} <${Icon} name="external" size=${14} /></a>`
      : html`<span class="btn btn-sm" style="opacity:.6" title="No website set in Parts sourcing">${s.name}</span>`;
  })}</div>`;
}

// Compare quotes from several stores for one job, then add the winner to the job.
export function SourcePartsModal({ job, vehicle, onClose, onSave }) {
  const sups = settings().suppliers.filter(s => s.enabled);
  const [query, setQuery] = useState([vehicle?.year, vehicle?.make, vehicle?.model, job.name.replace(/\(.*?\)/g, '')].filter(Boolean).join(' ').trim());
  const [quotes, setQuotes] = useState(job.quotes || []);
  const blank = { supplier: sups[0]?.name || '', name: job.name, partNumber: '', brand: '', cost: '', qty: 1, availability: AVAIL[0] };
  const [q, setQ] = useState(blank);
  const addQuote = () => {
    if (!q.supplier || q.cost === '') return alert('Enter at least the store and your cost');
    setQuotes([...quotes, { ...q, id: uid(), cost: num(q.cost), qty: num(q.qty) || 1 }]);
    rememberPrice(q);
    setQ({ ...blank, name: q.name });
  };
  const [pq, setPq] = useState(job.name.replace(/\(.*?\)|–.*$/g, '').trim());
  const onFile = priceMatches(pq, 12);
  const fromBook = x => setQuotes([...quotes, { id: uid(), supplier: x.supplier, name: x.name, partNumber: x.partNumber, brand: x.brand, cost: num(x.cost), qty: 1, availability: 'Check stock' }]);
  // Typing a part number fills in your account cost for that store, if known.
  const setPn = pn => {
    const hit = all('priceBook').find(x => x.supplier === q.supplier && normPn(x.partNumber) === normPn(pn));
    setQ({ ...q, partNumber: pn, ...(hit ? { cost: hit.cost, brand: q.brand || hit.brand } : {}) });
  };
  const cheapest = quotes.length ? Math.min(...quotes.map(x => x.cost)) : null;
  const useQuote = x => {
    const part = { id: uid(), name: x.name, partNumber: x.partNumber, brand: x.brand, supplier: x.supplier, cost: x.cost, price: partPrice(x.cost), qty: x.qty, availability: x.availability, status: 'quoted' };
    onSave({ quotes, parts: [...(job.parts || []), part] });
    onClose();
  };
  return html`<${Modal} title=${'Source parts · ' + job.name} wide onClose=${() => { onSave({ quotes }); onClose(); }}>
    <div class="stack">
      <div>
        <div class="field-label">Your account prices on file</div>
        <div class="row" style="margin:6px 0;flex-wrap:nowrap"><input value=${pq} placeholder="Part name or number" onInput=${e => setPq(e.target.value)} /></div>
        ${onFile.length ? html`<div class="table-wrap"><table>
          <thead><tr><th>Store</th><th>Part</th><th class="right">Your cost</th><th>Updated</th><th></th></tr></thead>
          <tbody>${onFile.map(x => html`<tr><td>${x.supplier}</td><td>${x.brand} ${x.name}<div class="small muted">${x.partNumber}</div></td>
            <td class="right">${money(x.cost)}</td><td class="small">${fmtDate(x.updatedAt)}</td>
            <td class="right"><button class="btn btn-sm" onClick=${() => fromBook(x)}>Compare</button></td></tr>`)}</tbody></table></div>`
          : html`<p class="small muted" style="margin:0">No saved prices match. Import your store price files on the Parts page, or enter a quote below and it will be remembered.</p>`}
      </div>
      <div>
        <div class="field-label">1. Look it up at your stores</div>
        <div class="row" style="margin:6px 0;flex-wrap:nowrap"><input value=${query} onInput=${e => setQuery(e.target.value)} /></div>
        <${SupplierButtons} query=${query} />
        <div class="hint" style="margin-top:4px">Opens each store's site in a new tab, signed in with your shop account. Live price lookups inside BayBoard need a PartsTech or supplier API account.</div>
        ${sups.some(x => x.repPhone || x.phone) && html`<div class="rep-list" style="margin-top:10px">${sups.filter(x => x.repPhone || x.phone).map(x => html`
          <div class="rep-row"><div class="list-main"><strong class="small">${x.name}</strong>${x.rep ? html`<div class="small muted">${x.rep}</div>` : ''}</div>
          <${StoreCall} name=${x.name} compact part=${{ name: job.name, qty: 1 }} vehicle=${vehicle} /></div>`)}</div>`}
      </div>
      <div>
        <div class="field-label">2. Enter the quotes you got</div>
        <div class="grid grid-4" style="margin-top:6px">
          <${Field} label="Store"><select value=${q.supplier} onChange=${e => setQ({ ...q, supplier: e.target.value })}>${sups.map(s => html`<option value=${s.name}>${s.name}</option>`)}</select><//>
          <${Field} label="Part" span="2"><input value=${q.name} onInput=${e => setQ({ ...q, name: e.target.value })} /><//>
          <${Field} label="Brand"><input value=${q.brand} onInput=${e => setQ({ ...q, brand: e.target.value })} /><//>
          <${Field} label="Part #"><input value=${q.partNumber} onInput=${e => setPn(e.target.value)} /><//>
          <${Field} label="Your cost (each)"><input type="number" step="0.01" inputMode="decimal" value=${q.cost} onInput=${e => setQ({ ...q, cost: e.target.value })} /><//>
          <${Field} label="Qty"><input type="number" value=${q.qty} onInput=${e => setQ({ ...q, qty: e.target.value })} /><//>
          <${Field} label="Availability"><select value=${q.availability} onChange=${e => setQ({ ...q, availability: e.target.value })}>${AVAIL.map(a => html`<option value=${a}>${a}</option>`)}</select><//>
        </div>
        <button class="btn btn-sm" style="margin-top:8px" onClick=${addQuote}><${Icon} name="plus" size=${16} /> Add quote</button>
      </div>
      <div>
        <div class="field-label">3. Pick one to add to the job</div>
        ${quotes.length ? html`<div class="table-wrap"><table>
          <thead><tr><th>Store</th><th>Part</th><th>Avail.</th><th class="right">Cost</th><th class="right">Sell</th><th></th></tr></thead>
          <tbody>${quotes.map(x => html`<tr>
            <td>${x.supplier}</td>
            <td>${x.brand} ${x.name}<div class="small muted">${x.partNumber}${x.qty > 1 ? ' × ' + x.qty : ''}</div></td>
            <td class="small">${x.availability}</td>
            <td class="right">${money(x.cost)} ${x.cost === cheapest && quotes.length > 1 ? html`<${Badge} color="green">Lowest<//>` : ''}</td>
            <td class="right">${money(partPrice(x.cost))}</td>
            <td class="right nowrap"><button class="btn btn-sm btn-primary" onClick=${() => useQuote(x)}>Use</button>
              <button class="icon-btn" onClick=${() => setQuotes(quotes.filter(y => y.id !== x.id))}><${Icon} name="trash" size=${16} /></button></td>
          </tr>`)}</tbody></table></div>` : html`<p class="muted small">No quotes yet.</p>`}
        <div class="hint">Sell price uses your ${settings().partsMarkup}% parts markup (change it in Settings).</div>
      </div>
    </div>
  <//>`;
}

function SupplierForm({ sup, onClose }) {
  const [s, setS] = useState(sup || { id: uid(), name: '', enabled: true, account: '', url: '', search: '', phone: '', rep: '' });
  const save = () => {
    if (!s.name) return alert('Name required');
    const list = settings().suppliers;
    saveSettings({ suppliers: list.some(x => x.id === s.id) ? list.map(x => x.id === s.id ? s : x) : [...list, s] });
    onClose();
  };
  const del = () => { if (confirm('Remove ' + s.name + '?')) { saveSettings({ suppliers: settings().suppliers.filter(x => x.id !== s.id) }); onClose(); } };
  return html`<${Modal} title=${sup ? 'Edit parts store' : 'Add parts store'} onClose=${onClose} footer=${html`
    ${sup && html`<button class="btn btn-danger" onClick=${del}>Remove</button>`}<span class="spacer"></span>
    <button class="btn" onClick=${onClose}>Cancel</button><button class="btn btn-primary" onClick=${save}>Save</button>`}>
    <div class="grid grid-2">
      <${Field} label="Store name" span="3"><input value=${s.name} onInput=${e => setS({ ...s, name: e.target.value })} /><//>
      <${Field} label="Account #"><input value=${s.account} onInput=${e => setS({ ...s, account: e.target.value })} /><//>
      <${Field} label="Store phone"><input type="tel" value=${s.phone || ''} onInput=${e => setS({ ...s, phone: e.target.value })} /><//>
      <${Field} label="Your rep's name"><input value=${s.rep || ''} placeholder="e.g. Mike" onInput=${e => setS({ ...s, rep: e.target.value })} /><//>
      <${Field} label="Rep's cell (call / text)"><input type="tel" value=${s.repPhone || ''} onInput=${e => setS({ ...s, repPhone: e.target.value })} /><//>
      <${Field} label="Ordering website" span="3"><input value=${s.url} placeholder="https://" onInput=${e => setS({ ...s, url: e.target.value })} /><//>
      <${Field} label="Search link (optional)" span="3" hint="Use {q} where the search words go, e.g. https://store.com/search?q={q}"><input value=${s.search} onInput=${e => setS({ ...s, search: e.target.value })} /><//>
      <label class="row"><input type="checkbox" checked=${s.enabled} onChange=${e => setS({ ...s, enabled: e.target.checked })} /> Show on repair orders</label>
    </div>
  <//>`;
}

export function Parts() {
  useDB();
  const [query, setQuery] = useState('');
  const [edit, setEdit] = useState(null);
  const [receive, setReceive] = useState(null);
  const s = settings();
  // Parts on open repair orders that still need ordering/receiving.
  const open = all('ros').filter(r => OPEN_STATUSES.includes(r.status));
  const pending = [];
  for (const r of open) for (const j of r.jobs || []) if (j.approval === 'approved') for (const p of j.parts || []) if (p.status !== 'received') pending.push({ r, j, p });
  pending.sort((a, b) => (a.p.eta || 'z').localeCompare(b.p.eta || 'z'));
  return html`
    <${PageHead} title="Parts sourcing" sub="Your parts stores, quick lookup, and parts on open jobs">
      <button class="btn btn-green" onClick=${() => setReceive('delivery')}><${Icon} name="scan" /> Check in a delivery</button>
    <//>
    <div class="card">
      <h2 style="margin-bottom:8px">Call your rep</h2>
      <div class="rep-list">${s.suppliers.filter(x => x.enabled && (x.repPhone || x.phone)).map(x => html`
        <div class="rep-row"><div class="list-main"><strong>${x.name}</strong><div class="small muted">${x.rep || 'Store'}${x.account ? ' · Acct ' + x.account : ''}</div></div><${StoreCall} name=${x.name} compact /></div>`)}
        ${!s.suppliers.some(x => x.enabled && (x.repPhone || x.phone)) && html`<p class="small muted" style="margin:0">Add your rep's name and cell to each store below (tap the store) to call or text them from any part.</p>`}
      </div>
    </div>
    <div class="card">
      <h2 style="margin-bottom:8px">Quick lookup</h2>
      <div class="row" style="margin-bottom:8px"><input placeholder="e.g. 2017 Honda Accord front brake pads" value=${query} onInput=${e => setQuery(e.target.value)} /></div>
      ${query.trim() ? html`<${SupplierButtons} query=${query.trim()} />` : html`<span class="muted small">Type a part and vehicle, then tap a store to search it.</span>`}
    </div>
    <${PriceBookCard} />
    <div class="card">
      <div class="card-head"><h2>Parts to order / arriving</h2><span class="small muted">Approved jobs only</span></div>
      ${pending.length ? html`<div class="table-wrap"><table>
        <thead><tr><th>RO</th><th>Vehicle</th><th>Part</th><th>Store</th><th>Status</th><th>Arrives</th><th></th></tr></thead>
        <tbody>${pending.map(({ r, j, p }) => html`<tr>
          <td><a href=${'#/orders/' + r.id}>#${r.number}</a></td>
          <td>${vehicleLabel(get('vehicles', r.vehicleId))}<div class="small muted">${customerName(get('customers', r.customerId))}</div></td>
          <td>${p.brand} ${p.name}<div class="small muted">${p.partNumber}${num(p.qty) > 1 ? ' × ' + p.qty : ''} · ${j.name}</div></td>
          <td>${p.supplier}</td>
          <td><${Badge} color=${p.status === 'ordered' ? 'blue' : 'amber'}>${p.status === 'ordered' ? 'Ordered' : 'Not ordered'}<//></td>
          <td class=${'small' + (p.eta && new Date(p.eta) < new Date() ? ' overdue' : '')}>${p.eta ? fmtDateTime(p.eta) : p.status === 'ordered' ? 'No ETA' : ''}</td>
          <td>${p.problem && html`<div class="small warn-text" style="margin-bottom:4px">⚠ ${p.problem}</div>`}${p.status === 'ordered' ? html`<button class="btn btn-sm btn-green" onClick=${() => setReceive({ r, j, p })}>Check in</button>`
            : html`<button class="btn btn-sm" onClick=${() => setPartStatus(r.id, j.id, p.id, { status: 'ordered', orderedAt: new Date().toISOString() })}>Mark ordered</button>`}</td>
        </tr>`)}</tbody></table></div>` : html`<p class="muted">All parts on open jobs are received.</p>`}
    </div>
    <div class="card">
      <div class="card-head"><h2>Parts stores</h2><button class="btn btn-sm" onClick=${() => setEdit({})}><${Icon} name="plus" size=${16} /> Add store</button></div>
      <div class="list" style="box-shadow:none;border:1px solid var(--line)">${s.suppliers.map(x => html`
        <button class="list-item" onClick=${() => setEdit(x)}>
          <div class="list-main"><div class="list-title">${x.name}</div><div class="list-sub">${[x.account && 'Acct ' + x.account, x.phone, x.rep, x.url].filter(Boolean).join(' · ') || 'Tap to add account details'}</div></div>
          ${x.enabled ? html`<${Badge} color="green">On<//>` : html`<${Badge} color="gray">Off<//>`}
        </button>`)}</div>
    </div>
    ${edit && html`<${SupplierForm} sup=${edit.id ? edit : null} onClose=${() => setEdit(null)} />`}
    ${receive === 'delivery' && html`<${DeliveryModal} onClose=${() => setReceive(null)} />`}
    ${receive?.p && html`<${ReceivePartModal} item=${receive} onClose=${() => setReceive(null)} />`}`;
}
