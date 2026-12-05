// Used car inventory: the lot next door. Each car has its purchase cost, reconditioning
// done in the shop (internal repair orders), extra costs, asking price, photos and sale.
import { html, useState } from 'htm/preact';
import { useDB, all, get, put, update, remove, settings, nextNumber, deletePhoto } from '../db.js';
import { PageHead, Icon, Modal, Field, Badge, Empty, Photo, PhotoButton, Tabs, SearchBox } from '../ui.js';
import { ScanModal } from '../scanner.js';
import { decodeVin } from '../vehicles.js';
import { money, num, round2, jobTotals, fmtDate, go, download, statusInfo } from '../util.js';
import { createOrder } from './orders.js';
import { toCsv } from './finances.js';

export const CAR_STATUS = [
  { id: 'recon', label: 'In recon', color: 'amber' },
  { id: 'forsale', label: 'For sale', color: 'green' },
  { id: 'pending', label: 'Sale pending', color: 'blue' },
  { id: 'sold', label: 'Sold', color: 'slate' },
];
const carStatus = id => CAR_STATUS.find(s => s.id === id) || CAR_STATUS[0];
const today = () => new Date().toISOString().slice(0, 10);
const daysBetween = (a, b = new Date()) => Math.max(0, Math.round((new Date(b) - new Date(a)) / 86400000));
export const carTitle = c => [c.year, c.make, c.model, c.trim].filter(Boolean).join(' ') || 'Car';

// The lot is its own "customer" so its cars can go through the shop like any other.
export function lotCustomer() {
  const found = all('customers').find(c => c.lot);
  if (found) return found;
  return put('customers', { firstName: '', lastName: '', company: settings().shopName + ' – Used car lot', phone: '', email: '', address: '', notes: 'Internal: reconditioning work on lot cars.', source: '', textOptIn: false, lot: true });
}

// Recon done in the shop: what the work cost the lot (parts at cost + labor hours × rate).
export function reconFor(car) {
  return all('ros').filter(r => r.inventoryId === car.id).map(r => {
    let parts = 0, labor = 0;
    for (const j of (r.jobs || []).filter(j => j.approval !== 'declined')) {
      const t = jobTotals(j);
      parts += t.partsCost; labor += t.labor;
    }
    return { r, parts: round2(parts), labor: round2(labor), total: round2(parts + labor) };
  });
}
export function carCosts(car) {
  const recon = reconFor(car);
  const reconTotal = round2(recon.reduce((a, x) => a + x.total, 0));
  const extras = round2((car.extraCosts || []).reduce((a, x) => a + num(x.amount), 0));
  const total = round2(num(car.purchasePrice) + reconTotal + extras);
  const price = car.status === 'sold' ? num(car.soldPrice) : num(car.askingPrice);
  return { recon, reconTotal, extras, total, profit: round2(price - total), price };
}

// ---- Add a car ----
function AddCarModal({ onClose }) {
  const [c, setC] = useState({ vin: '', year: '', make: '', model: '', trim: '', engine: '', drive: '', body: '', mileage: '', exteriorColor: '', interiorColor: '', purchasePrice: '', purchaseDate: today(), purchasedFrom: '', askingPrice: '' });
  const [scan, setScan] = useState(false);
  const [msg, setMsg] = useState('');
  const set = patch => setC(cur => ({ ...cur, ...patch }));
  const decode = async vin => {
    set({ vin }); setMsg('Looking up VIN…');
    try { const d = await decodeVin(vin); set({ ...d, vin: d.vin }); setMsg('✓ ' + [d.year, d.make, d.model, d.trim].filter(Boolean).join(' ')); }
    catch (e) { setMsg(e.message); }
  };
  const save = () => {
    if (!c.make || !c.model) return alert('Scan or type the VIN, or enter the make and model.');
    const lot = lotCustomer();
    const v = put('vehicles', { customerId: lot.id, year: c.year, make: c.make, model: c.model, trim: c.trim, engine: c.engine, vin: c.vin, plate: '', mileage: num(c.mileage) || '', color: c.exteriorColor, notes: 'Lot car' });
    const car = put('inventory', { ...c, mileage: num(c.mileage) || '', purchasePrice: num(c.purchasePrice), askingPrice: num(c.askingPrice), stockNo: String(nextNumber('stock', 101)), status: 'recon', vehicleId: v.id, photoIds: [], extraCosts: [], published: false, description: '', features: '' });
    onClose(); go('/inventory/' + car.id);
  };
  const f = (label, k, props = {}) => html`<${Field} label=${label}><input value=${c[k]} onInput=${e => set({ [k]: e.target.value })} ...${props} /><//>`;
  return html`<${Modal} title="Add a car to the lot" onClose=${onClose} footer=${html`<button class="btn" onClick=${onClose}>Cancel</button><button class="btn btn-primary btn-lg" onClick=${save}>Add car</button>`}>
    <div class="stack">
      <button class="btn btn-primary btn-block" onClick=${() => setScan(true)}><${Icon} name="scan" /> Scan VIN barcode</button>
      <div class="row" style="flex-wrap:nowrap"><input value=${c.vin} maxLength="17" placeholder="or type the 17-character VIN" style="text-transform:uppercase" onInput=${e => set({ vin: e.target.value.toUpperCase() })} />
        <button class="btn" disabled=${c.vin.length !== 17} onClick=${() => decode(c.vin)}>Look up</button></div>
      ${msg && html`<div class="small">${msg}</div>`}
      <div class="grid grid-2">
        ${f('Year', 'year', { inputMode: 'numeric' })}${f('Make', 'make')}${f('Model', 'model')}${f('Trim', 'trim')}
        ${f('Mileage', 'mileage', { inputMode: 'numeric' })}${f('Exterior color', 'exteriorColor')}
        ${f('Paid for it ($)', 'purchasePrice', { inputMode: 'decimal' })}${f('Bought on', 'purchaseDate', { type: 'date' })}
        ${f('Bought from', 'purchasedFrom', { placeholder: 'Auction, trade-in, private…' })}${f('Asking price ($)', 'askingPrice', { inputMode: 'decimal' })}
      </div>
    </div>
    ${scan && html`<${ScanModal} kind="vin" onClose=${() => setScan(false)} onResult=${vin => { setScan(false); decode(vin); }} />`}
  <//>`;
}

// ---- The lot ----
export function Inventory() {
  useDB();
  const [tab, setTab] = useState('lot');
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const cars = all('inventory');
  const onLot = cars.filter(c => c.status !== 'sold');
  const shown = cars.filter(c => tab === 'lot' ? c.status !== 'sold' : tab === 'all' ? true : c.status === tab)
    .filter(c => !q || [carTitle(c), c.stockNo, c.vin, c.exteriorColor].join(' ').toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => (b.purchaseDate || '').localeCompare(a.purchaseDate || ''));
  const tiedUp = round2(onLot.reduce((a, c) => a + carCosts(c).total, 0));
  const avgDays = onLot.length ? Math.round(onLot.reduce((a, c) => a + daysBetween(c.purchaseDate || c.createdAt), 0) / onLot.length) : 0;
  const month = new Date().toISOString().slice(0, 7);
  const soldMonth = cars.filter(c => c.status === 'sold' && (c.soldDate || '').startsWith(month));
  const profitMonth = round2(soldMonth.reduce((a, c) => a + carCosts(c).profit, 0));
  const count = id => cars.filter(c => c.status === id).length;

  const exportFeed = () => {
    const list = cars.filter(c => c.status === 'forsale' && c.published);
    if (!list.length) return alert('No cars are marked "Show on website" and For sale yet.');
    const rows = list.map(c => [c.stockNo, c.vin, c.year, c.make, c.model, c.trim, c.body || '', num(c.mileage), num(c.askingPrice), c.exteriorColor || '', c.interiorColor || '', c.engine || '', c.transmission || '', c.drive || '', c.description || '', (c.features || '').split(/\n|,/).map(s => s.trim()).filter(Boolean).join('|'), 'Used', (c.photoIds || []).length]);
    download('inventory-feed-' + today() + '.csv', toCsv([['Stock', 'VIN', 'Year', 'Make', 'Model', 'Trim', 'Body', 'Mileage', 'Price', 'ExteriorColor', 'InteriorColor', 'Engine', 'Transmission', 'Drivetrain', 'Description', 'Features', 'Condition', 'PhotoCount'], ...rows]), 'text/csv');
  };

  return html`
    <${PageHead} title="Used cars" sub="The lot: what each car cost, recon in the shop, and what it sold for">
      <button class="btn" onClick=${exportFeed}><${Icon} name="download" size=${16} /> Website feed</button>
      <button class="btn btn-primary" onClick=${() => setAdding(true)}><${Icon} name="plus" size=${16} /> Add car</button><//>
    <div class="kpis">
      <div class="kpi"><div class="kpi-label">On the lot</div><div class="kpi-value">${onLot.length}</div><div class="kpi-sub">${count('forsale')} for sale · ${count('recon')} in recon</div></div>
      <div class="kpi"><div class="kpi-label">Money in cars</div><div class="kpi-value">${money(tiedUp)}</div><div class="kpi-sub">cost of unsold cars</div></div>
      <div class="kpi"><div class="kpi-label">Avg days on lot</div><div class="kpi-value">${avgDays}</div></div>
      <div class="kpi kpi-good"><div class="kpi-label">Profit this month</div><div class="kpi-value">${money(profitMonth)}</div><div class="kpi-sub">${soldMonth.length} sold</div></div>
    </div>
    <${Tabs} value=${tab} onChange=${setTab} tabs=${[{ id: 'lot', label: 'On the lot', count: onLot.length }, { id: 'recon', label: 'In recon', count: count('recon') }, { id: 'forsale', label: 'For sale', count: count('forsale') }, { id: 'sold', label: 'Sold', count: count('sold') }, { id: 'all', label: 'All' }]} />
    <${SearchBox} value=${q} onInput=${setQ} placeholder="Stock #, VIN, year, make, model, color" />
    ${shown.length ? html`<div class="car-grid">${shown.map(c => {
      const k = carCosts(c), st = carStatus(c.status);
      return html`<a class="car-card" href=${'#/inventory/' + c.id}>
        <div class="car-photo">${c.photoIds?.[0] ? html`<${Photo} id=${c.photoIds[0]} />` : html`<${Icon} name="car" size=${40} />`}
          <span class="car-badge"><${Badge} color=${st.color}>${st.label}<//></span></div>
        <div class="car-body">
          <div class="car-title">${carTitle(c)}</div>
          <div class="small muted">Stock #${c.stockNo}${c.mileage ? ' · ' + Number(c.mileage).toLocaleString() + ' mi' : ''}${c.exteriorColor ? ' · ' + c.exteriorColor : ''}</div>
          <div class="car-money"><strong>${money(k.price)}</strong><span class=${k.profit >= 0 ? 'good-text' : 'warn-text'}>${k.price ? (k.profit >= 0 ? '+' : '') + money(k.profit) : 'No price yet'}</span></div>
          <div class="small muted">${c.status === 'sold' ? 'Sold ' + fmtDate(c.soldDate) : daysBetween(c.purchaseDate || c.createdAt) + ' days on lot'}${c.published && c.status === 'forsale' ? ' · 🌐 on website' : ''}</div>
        </div></a>`;
    })}</div>` : html`<${Empty}>${cars.length ? 'No cars match.' : 'No cars yet. Tap Add car and scan the VIN.'}<//>`}
    ${adding && html`<${AddCarModal} onClose=${() => setAdding(false)} />`}`;
}

// ---- One car ----
export function CarDetail({ id }) {
  useDB();
  const c = get('inventory', id);
  const [sale, setSale] = useState(false);
  const [copied, setCopied] = useState('');
  if (!c) return html`<${Empty}>Car not found. <a href="#/inventory">Back to the lot</a><//>`;
  const set = patch => update('inventory', id, patch);
  const k = carCosts(c);
  const st = carStatus(c.status);
  const field = (label, key, props = {}) => html`<${Field} label=${label}><input value=${c[key] ?? ''} onChange=${e => set({ [key]: props.type === 'number' || props.inputMode === 'decimal' ? num(e.target.value) : e.target.value })} ...${props} /><//>`;
  const startRecon = () => {
    const lot = lotCustomer();
    let vid = c.vehicleId;
    if (!vid || !get('vehicles', vid)) { vid = put('vehicles', { customerId: lot.id, year: c.year, make: c.make, model: c.model, trim: c.trim, engine: c.engine, vin: c.vin, mileage: c.mileage, color: c.exteriorColor, notes: 'Lot car' }).id; set({ vehicleId: vid }); }
    const ro = createOrder(lot.id, vid, { internal: true, inventoryId: c.id, concern: 'Reconditioning – stock #' + c.stockNo, status: 'approved' });
    go('/orders/' + ro.id);
  };
  const listing = () => [
    carTitle(c) + (c.askingPrice ? ' – ' + money(c.askingPrice) : ''),
    [c.mileage && Number(c.mileage).toLocaleString() + ' miles', c.exteriorColor, c.engine, c.drive].filter(Boolean).join(' · '),
    c.description, c.features && 'Features: ' + c.features.split(/\n|,/).map(s => s.trim()).filter(Boolean).join(', '),
    'VIN ' + (c.vin || '—') + ' · Stock #' + c.stockNo,
    [settings().shopName, settings().phone, settings().address].filter(Boolean).join(' · '),
  ].filter(Boolean).join('\n');
  const copy = async () => { try { await navigator.clipboard.writeText(listing()); setCopied('Copied – paste it into Facebook Marketplace, Craigslist or your website.'); } catch { setCopied(listing()); } };
  const extras = c.extraCosts || [];
  const setExtras = list => set({ extraCosts: list });

  return html`
    <${PageHead} title=${carTitle(c)} sub=${'Stock #' + c.stockNo + (c.vin ? ' · VIN ' + c.vin : '')} back="#/inventory">
      <select class="car-status" value=${c.status} aria-label="Status" onChange=${e => e.target.value === 'sold' ? setSale(true) : set({ status: e.target.value })}>${CAR_STATUS.map(s => html`<option value=${s.id}>${s.label}</option>`)}</select><//>
    <div class="layout-2">
      <div>
        <div class="card">
          <div class="card-head"><h2>Photos</h2><${PhotoButton} label="Add photos" onAdd=${ids => set({ photoIds: [...(c.photoIds || []), ...ids] })} /></div>
          ${(c.photoIds || []).length ? html`<div class="thumbs">${c.photoIds.map((pid, i) => html`<div class="car-thumb">
            <${Photo} id=${pid} onRemove=${() => { if (!confirm('Delete this photo?')) return; deletePhoto(pid); set({ photoIds: c.photoIds.filter(x => x !== pid) }); }} />
            ${i === 0 ? html`<span class="badge badge-blue">Main</span>` : html`<button class="btn btn-ghost btn-sm link-btn" onClick=${() => set({ photoIds: [pid, ...c.photoIds.filter(x => x !== pid)] })}>Make main</button>`}</div>`)}</div>`
            : html`<p class="muted small" style="margin:0">Add photos: front ¾, both sides, rear, interior, dash with miles, engine. The first one is the main picture.</p>`}
        </div>
        <div class="card">
          <h2>Details</h2>
          <div class="grid grid-2" style="margin-top:8px">
            ${field('Year', 'year', { inputMode: 'numeric' })}${field('Make', 'make')}${field('Model', 'model')}${field('Trim', 'trim')}
            ${field('Mileage', 'mileage', { inputMode: 'numeric' })}${field('VIN', 'vin', { style: 'text-transform:uppercase' })}
            ${field('Exterior color', 'exteriorColor')}${field('Interior color', 'interiorColor')}
            ${field('Engine', 'engine')}${field('Transmission', 'transmission', { placeholder: 'Automatic, 6-speed manual…' })}
            ${field('Drivetrain', 'drive', { placeholder: 'FWD, AWD, 4WD…' })}${field('Body', 'body')}
          </div>
        </div>
        <div class="card">
          <div class="card-head"><h2>For the website & listings</h2>
            <label class="row small" style="gap:6px"><input type="checkbox" checked=${!!c.published} onChange=${e => set({ published: e.target.checked })} /> Show on website</label></div>
          <${Field} label="Description"><textarea rows="4" value=${c.description || ''} placeholder="One owner, clean title, new tires and brakes, just serviced…" onChange=${e => set({ description: e.target.value })} /><//>
          <${Field} label="Features (one per line or commas)"><textarea rows="3" value=${c.features || ''} placeholder="Backup camera, Bluetooth, heated seats…" onChange=${e => set({ features: e.target.value })} /><//>
          <div class="row" style="margin-top:8px"><button class="btn" onClick=${copy}><${Icon} name="message" size=${16} /> Copy listing text</button></div>
          ${copied && html`<pre class="listing-copy small">${copied}</pre>`}
        </div>
      </div>
      <div>
        <div class="card car-cost">
          <h2>What this car cost</h2>
          <table class="totals"><tbody>
            <tr><td>Bought for${c.purchasedFrom ? html` <span class="small muted">(${c.purchasedFrom})</span>` : ''}</td><td class="right"><input class="money-in" inputMode="decimal" value=${c.purchasePrice ?? ''} aria-label="Purchase price" onChange=${e => set({ purchasePrice: num(e.target.value) })} /></td></tr>
            ${k.recon.map(x => html`<tr><td><a href=${'#/orders/' + x.r.id}>Shop recon RO #${x.r.number}</a> <span class="small muted">${statusInfo(x.r.status).label} · parts ${money(x.parts)} + labor ${money(x.labor)}</span></td><td class="right">${money(x.total)}</td></tr>`)}
            ${extras.map(x => html`<tr><td><input value=${x.name} aria-label="Cost name" onChange=${e => setExtras(extras.map(y => y.id === x.id ? { ...y, name: e.target.value } : y))} /></td>
              <td class="right nowrap"><input class="money-in" inputMode="decimal" value=${x.amount} aria-label="Cost amount" onChange=${e => setExtras(extras.map(y => y.id === x.id ? { ...y, amount: num(e.target.value) } : y))} />
              <button class="icon-btn" aria-label="Remove cost" onClick=${() => setExtras(extras.filter(y => y.id !== x.id))}><${Icon} name="x" size=${14} /></button></td></tr>`)}
            <tr><td colspan="2"><button class="btn btn-sm btn-ghost" onClick=${() => setExtras([...extras, { id: Math.random().toString(36).slice(2), name: 'Detail / auction fee / transport', amount: 0 }])}><${Icon} name="plus" size=${14} /> Other cost</button></td></tr>
            <tr class="grand"><td>Total cost</td><td class="right">${money(k.total)}</td></tr>
            <tr><td>${c.status === 'sold' ? 'Sold for' : 'Asking price'}</td><td class="right">${c.status === 'sold' ? money(c.soldPrice) : html`<input class="money-in" inputMode="decimal" value=${c.askingPrice ?? ''} aria-label="Asking price" onChange=${e => set({ askingPrice: num(e.target.value) })} />`}</td></tr>
            <tr class=${'car-profit ' + (k.profit >= 0 ? 'good-text' : 'warn-text')}><td>${c.status === 'sold' ? 'Profit' : 'Profit if sold at asking'}</td><td class="right">${money(k.profit)}</td></tr>
          </tbody></table>
          <button class="btn btn-primary btn-block" style="margin-top:10px" onClick=${startRecon}><${Icon} name="wrench" size=${16} /> Send to the shop (recon repair order)</button>
          <p class="small muted" style="margin:6px 0 0">Recon ROs go on the job board like any job. Their parts (at your cost) and labor add to this car's cost – they don't count as shop sales.</p>
        </div>
        <div class="card">
          <h2>Bought</h2>
          <div class="grid grid-2" style="margin-top:8px">${field('Bought on', 'purchaseDate', { type: 'date' })}${field('Bought from', 'purchasedFrom')}</div>
          <p class="small muted" style="margin-bottom:0">${daysBetween(c.purchaseDate || c.createdAt, c.status === 'sold' ? c.soldDate : new Date())} days ${c.status === 'sold' ? 'on the lot' : 'on the lot so far'}.</p>
        </div>
        ${c.status === 'sold' ? html`<div class="card"><div class="card-head"><h2>Sale</h2><button class="btn btn-sm" onClick=${() => setSale(true)}>Edit</button></div>
          <div class="small">${fmtDate(c.soldDate)} · ${money(c.soldPrice)}${c.buyerName ? ' · ' + c.buyerName : ''}${c.buyerPhone ? ' · ' + c.buyerPhone : ''}</div></div>`
          : html`<button class="btn btn-green btn-block btn-lg" onClick=${() => setSale(true)}><${Icon} name="check" size=${18} /> Mark as sold</button>`}
        <button class="btn btn-ghost btn-sm" style="margin-top:12px;color:var(--bad)" onClick=${() => { if (confirm('Delete ' + carTitle(c) + ' from inventory? Its recon repair orders stay in the shop.')) { remove('inventory', id); go('/inventory'); } }}>Delete car</button>
      </div>
    </div>
    ${sale && html`<${SoldModal} car=${c} onClose=${() => setSale(false)} />`}`;
}

function SoldModal({ car, onClose }) {
  const [s, setS] = useState({ soldPrice: car.soldPrice || car.askingPrice || '', soldDate: car.soldDate || today(), buyerName: car.buyerName || '', buyerPhone: car.buyerPhone || '' });
  const save = () => {
    if (!num(s.soldPrice)) return alert('Enter what it sold for.');
    update('inventory', car.id, { ...s, soldPrice: num(s.soldPrice), status: 'sold', published: false });
    onClose();
  };
  const profit = round2(num(s.soldPrice) - carCosts(car).total);
  return html`<${Modal} title=${'Sold: ' + carTitle(car)} onClose=${onClose} footer=${html`<button class="btn" onClick=${onClose}>Cancel</button><button class="btn btn-green btn-lg" onClick=${save}>Save sale</button>`}>
    <div class="grid grid-2">
      <${Field} label="Sold for ($)"><input inputMode="decimal" value=${s.soldPrice} onInput=${e => setS({ ...s, soldPrice: e.target.value })} /><//>
      <${Field} label="Date"><input type="date" value=${s.soldDate} onInput=${e => setS({ ...s, soldDate: e.target.value })} /><//>
      <${Field} label="Buyer name"><input value=${s.buyerName} onInput=${e => setS({ ...s, buyerName: e.target.value })} /><//>
      <${Field} label="Buyer phone"><input type="tel" value=${s.buyerPhone} onInput=${e => setS({ ...s, buyerPhone: e.target.value })} /><//>
    </div>
    <p class=${'car-profit ' + (profit >= 0 ? 'good-text' : 'warn-text')} style="margin-bottom:0">Profit: ${money(profit)} <span class="small muted">(total cost ${money(carCosts(car).total)})</span></p>
    <p class="small muted" style="margin:4px 0 0">Marking it sold takes it off the website feed.</p>
  <//>`;
}
