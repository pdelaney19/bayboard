// Fluid specs: what type and how much of each fluid a vehicle takes.
// Saved once per make / model / engine / years, then shown on every matching vehicle,
// so the shop builds its own spec book as it works. Synced to every device.
import { html, useState } from 'htm/preact';
import { useDB, all, put, remove, currentUserId } from '../db.js';
import { Icon, Modal, PageHead, SearchBox, Empty } from '../ui.js';
import { staffName, fmtDate } from '../util.js';

export const FLUIDS = [
  { kind: 'oil', label: 'Engine oil', unit: 'qt', job: /oil|lube|lof\b/i, types: ['0W-20 full synthetic', '0W-16 full synthetic', '5W-20 synthetic blend', '5W-30 full synthetic', '5W-30 synthetic blend', '0W-40 full synthetic', '5W-40 diesel (CK-4)', '15W-40 diesel (CK-4)', '10W-30 conventional'] },
  { kind: 'filter', label: 'Oil filter', unit: '', job: /oil|lube|lof\b/i, types: [], qtyless: true, hint: 'Part # (e.g. Fram XG7317)' },
  { kind: 'coolant', label: 'Coolant', unit: 'qt', job: /coolant|radiator|antifreeze|water pump|thermostat/i, types: ['Honda Type 2 (blue)', 'Toyota SLLC (pink)', 'Dexcool OAT (orange)', 'Motorcraft Orange (Ford)', 'Motorcraft Yellow (Ford)', 'Mopar OAT (purple)', 'Hyundai/Kia long life (green)', 'Asian HOAT (blue)', 'European G12/G13 (pink/purple)', 'Universal 50/50'] },
  { kind: 'atf', label: 'Transmission', unit: 'qt', job: /trans|atf|cvt|gearbox|clutch/i, types: ['Dexron VI', 'Mercon LV', 'Mercon ULV', 'ATF+4', 'Honda ATF DW-1', 'Toyota WS', 'Nissan NS-3 (CVT)', 'Honda HCF-2 (CVT)', 'Toyota TC (CVT)', 'Subaru CVTF', 'Manual trans 75W-90 GL-4', 'Manual trans fluid (MTF)'] },
  { kind: 'brake', label: 'Brake fluid', unit: 'qt', job: /brake|caliper|master cyl|abs|bleed/i, types: ['DOT 3', 'DOT 4', 'DOT 4 LV', 'DOT 5.1'] },
  { kind: 'ps', label: 'Power steering', unit: 'qt', job: /steering|rack|ps pump/i, types: ['Electric (no fluid)', 'Honda PSF', 'Dexron VI', 'ATF+4', 'Mercon V', 'Universal PS fluid', 'CHF 11S (European)'] },
  { kind: 'diffF', label: 'Front differential', unit: 'qt', job: /diff|axle|4x4|awd/i, types: ['75W-90 GL-5', '75W-85 GL-5', '75W-140 synthetic', '80W-90 GL-5', 'Honda DPSF', 'Toyota LT 75W-85'] },
  { kind: 'diffR', label: 'Rear differential', unit: 'qt', job: /diff|axle|gear/i, types: ['75W-90 GL-5', '75W-85 GL-5', '75W-140 synthetic', '80W-90 GL-5', '+ friction modifier (limited slip)'] },
  { kind: 'tcase', label: 'Transfer case', unit: 'qt', job: /transfer|t-case|4x4|awd/i, types: ['Auto-Trak II', 'Mercon LV', 'BW 44-12', 'Dexron VI', 'ATF+4', 'Toyota LT 75W-85'] },
  { kind: 'ac', label: 'A/C refrigerant', unit: 'oz', job: /a\/c|ac |air cond|compressor|evap|condenser|refrigerant|recharge/i, types: ['R-1234yf', 'R-134a'] },
  { kind: 'acoil', label: 'A/C oil', unit: 'oz', job: /a\/c|ac |air cond|compressor/i, types: ['PAG 46', 'PAG 46 YF', 'PAG 100', 'POE (hybrid / electric)'] },
];
const UNITS = ['qt', 'L', 'gal', 'pt', 'oz', 'g', 'lb'];
const low = s => (s || '').toString().trim().toLowerCase();
const disp = e => (String(e || '').match(/\d\.\d/) || [''])[0];

// Names vary by source: "RAM"/"Ram", "Silverado"/"Silverado 1500", "CR-V"/"CRV".
const norm = s => low(s).replace(/[^a-z0-9]/g, '');
function nameMatch(a, b) {
  a = norm(a); b = norm(b);
  if (!a || !b) return 0;
  if (a === b) return 2;
  return Math.min(a.length, b.length) >= 3 && (a.startsWith(b) || b.startsWith(a)) ? 1 : 0;
}

// The saved spec that best fits this vehicle (same make/model, year in range; engine size must agree when both are known).
export function specFor(v) {
  if (!v || !v.make || !v.model) return null;
  const y = Number(v.year) || 0, d = disp(v.engine);
  let best = null, bestScore = -Infinity;
  for (const s of all('fluidSpecs')) {
    const mk = nameMatch(s.make, v.make), md = nameMatch(s.model, v.model);
    if (!mk || !md) continue;
    if (y && ((s.yearFrom && y < Number(s.yearFrom)) || (s.yearTo && y > Number(s.yearTo)))) continue;
    const sd = disp(s.engine);
    if (sd && d && sd !== d) continue;
    // Prefer: same engine size, exact model name, then the narrowest year range.
    const score = (sd && d ? 1000 : 0) + (md === 2 ? 100 : 0) + (mk === 2 ? 10 : 0) - ((Number(s.yearTo) || 3000) - (Number(s.yearFrom) || 0)) / 100;
    if (score > bestScore) { best = s; bestScore = score; }
  }
  return best;
}

const fluidLine = f => [f.type, f.qty && (f.qty + (f.unit ? ' ' + f.unit : ''))].filter(Boolean).join(' · ');
export const filled = spec => (spec?.fluids || []).filter(f => f.type || f.qty);
const specLabel = s => [s.yearFrom && s.yearTo && s.yearFrom !== s.yearTo ? s.yearFrom + '–' + s.yearTo : s.yearFrom || s.yearTo, s.make, s.model, s.engine].filter(Boolean).join(' ');

// The fluids that matter for a job, e.g. "Oil change" -> engine oil + filter.
export function fluidsForJob(spec, jobName) {
  if (!spec || !jobName) return [];
  return filled(spec).filter(f => FLUIDS.find(x => x.kind === f.kind)?.job.test(jobName));
}

// Small chip on a job: "Engine oil: 0W-20 full synthetic · 4.4 qt"
export function JobFluids({ vehicle, jobName }) {
  const hits = fluidsForJob(specFor(vehicle), jobName);
  if (!hits.length) return null;
  return html`<div class="job-fluids">${hits.map(f => html`<span class="fluid-chip"><${Icon} name="drop" size=${14} /> <strong>${FLUIDS.find(x => x.kind === f.kind)?.label}:</strong> ${fluidLine(f)}</span>`)}</div>`;
}

// Card on the repair order and the customer's vehicle.
export function FluidCard({ vehicle, compact }) {
  useDB();
  const [edit, setEdit] = useState(false);
  const [open, setOpen] = useState(!compact);
  if (!vehicle) return null;
  const spec = specFor(vehicle);
  const rows = filled(spec);
  const oil = rows.find(f => f.kind === 'oil');
  return html`<div class="card fluid-card">
    <div class="card-head">
      <button class="fluid-head" onClick=${() => setOpen(!open)} aria-expanded=${open}>
        <${Icon} name="drop" size=${18} />
        <div><h2>Fluids</h2>
          <div class="small muted">${rows.length ? (oil && !open ? 'Oil: ' + fluidLine(oil) : rows.length + ' saved for ' + specLabel(spec)) : 'Not saved yet for this vehicle'}</div></div>
      </button>
      <button class="btn btn-sm" onClick=${() => setEdit(true)}><${Icon} name=${rows.length ? 'pencil' : 'plus'} size=${14} /> ${rows.length ? 'Edit' : 'Add specs'}</button>
    </div>
    ${open && (rows.length ? html`<div class="fluid-list">${rows.map(f => html`<div class="fluid-row">
        <div class="fluid-kind">${FLUIDS.find(x => x.kind === f.kind)?.label || f.kind}</div>
        <div class="fluid-type">${f.type || html`<span class="muted">—</span>`}${f.note ? html`<div class="small muted">${f.note}</div>` : ''}</div>
        <div class="fluid-qty">${f.qty ? f.qty + ' ' + (f.unit || '') : ''}</div>
      </div>`)}
      <div class="small muted" style="margin-top:6px">Saved for ${specLabel(spec)}${spec.updatedBy ? ' by ' + spec.updatedBy : ''}${spec.updatedAt ? ' · ' + fmtDate(spec.updatedAt) : ''}. Double-check with service info if unsure.</div></div>`
      : html`<p class="small muted" style="margin:0">Look it up once (owner's manual, ALLDATA/Mitchell, or the dealer), save it here, and every ${vehicle.make} ${vehicle.model} like this one will show it.</p>`)}
    ${edit && html`<${FluidEditor} vehicle=${vehicle} spec=${spec} onClose=${() => setEdit(false)} />`}
  </div>`;
}

export function FluidEditor({ vehicle, spec, onClose }) {
  const v = vehicle || {};
  const [s, setS] = useState(() => {
    const base = spec ? { ...spec } : { make: v.make || '', model: v.model || '', engine: v.engine || '', yearFrom: v.year || '', yearTo: v.year || '' };
    const have = new Map((base.fluids || []).map(f => [f.kind, f]));
    return { ...base, fluids: FLUIDS.map(x => ({ kind: x.kind, type: '', qty: '', unit: x.unit, note: '', ...have.get(x.kind) })) };
  });
  // Always build on the latest values so quick edits never undo each other.
  const setF = (kind, patch) => setS(cur => ({ ...cur, fluids: cur.fluids.map(f => f.kind === kind ? { ...f, ...patch } : f) }));
  const setM = patch => setS(cur => ({ ...cur, ...patch }));
  const search = encodeURIComponent([v.year, v.make, v.model, v.engine, 'fluid capacities and types'].filter(Boolean).join(' '));
  const save = () => {
    if (!s.make || !s.model) return alert('Enter the make and model');
    put('fluidSpecs', { ...s, fluids: s.fluids.filter(f => f.type || f.qty || f.note), updatedBy: staffName(currentUserId()), yearFrom: s.yearFrom ? Number(s.yearFrom) : '', yearTo: s.yearTo ? Number(s.yearTo) : '' });
    onClose();
  };
  return html`<${Modal} title="Fluid specs" wide onClose=${onClose}
    footer=${html`${spec && html`<button class="btn btn-ghost" style="color:var(--bad);margin-right:auto" onClick=${() => { if (confirm('Delete these fluid specs for every ' + specLabel(spec) + '?')) { remove('fluidSpecs', spec.id); onClose(); } }}>Delete</button>`}
      <button class="btn" onClick=${onClose}>Cancel</button><button class="btn btn-primary btn-lg" onClick=${save}>Save specs</button>`}>
    <div class="stack">
      <div class="fluid-applies">
        <div class="small muted">These specs apply to every vehicle that matches:</div>
        <div class="fluid-match">
          <label><span>Years</span><div class="row" style="flex-wrap:nowrap;gap:4px"><input inputMode="numeric" value=${s.yearFrom} aria-label="From year" onInput=${e => setM({ yearFrom: e.target.value })} /><span>to</span><input inputMode="numeric" value=${s.yearTo} aria-label="To year" onInput=${e => setM({ yearTo: e.target.value })} /></div></label>
          <label><span>Make</span><input value=${s.make} onInput=${e => setM({ make: e.target.value })} /></label>
          <label><span>Model</span><input value=${s.model} onInput=${e => setM({ model: e.target.value })} /></label>
          <label><span>Engine</span><input value=${s.engine} placeholder="Any" onInput=${e => setM({ engine: e.target.value })} /></label>
        </div>
        <a class="small" href=${'https://www.google.com/search?q=' + search} target="_blank" rel="noopener"><${Icon} name="external" size=${12} /> Look up ${[v.year, v.make, v.model].filter(Boolean).join(' ')} fluid specs online</a>
      </div>
      <div class="fluid-edit">${FLUIDS.map(x => {
        const f = s.fluids.find(y => y.kind === x.kind);
        return html`<div class=${'fluid-erow' + (f.type || f.qty ? ' has' : '')}>
          <div class="fluid-kind">${x.label}</div>
          <input class="fe-type" list=${'fl-' + x.kind} value=${f.type} placeholder=${x.hint || 'Type'} aria-label=${x.label + ' type'} onInput=${e => setF(x.kind, { type: e.target.value })} />
          ${x.types.length > 0 && html`<datalist id=${'fl-' + x.kind}>${x.types.map(t => html`<option value=${t} />`)}</datalist>`}
          ${x.qtyless ? html`<span></span><span></span>` : html`
            <input class="fe-qty" type="text" inputMode="decimal" value=${f.qty} placeholder="Qty" aria-label=${x.label + ' amount'} onInput=${e => setF(x.kind, { qty: e.target.value })} />
            <select class="fe-unit" value=${f.unit} aria-label=${x.label + ' unit'} onChange=${e => setF(x.kind, { unit: e.target.value })}>${UNITS.map(u => html`<option value=${u}>${u}</option>`)}</select>`}
          <input class="fe-note" value=${f.note} placeholder="Note (e.g. with filter, drain & fill)" aria-label=${x.label + ' note'} onInput=${e => setF(x.kind, { note: e.target.value })} />
        </div>`;
      })}</div>
      <p class="small muted" style="margin:0">Leave anything you don't know blank. Tap a box to pick from common types or type your own.</p>
    </div>
  <//>`;
}

// More → Fluid specs: everything the shop has saved.
export function FluidSpecs() {
  useDB();
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState(null);
  const ql = low(q);
  const list = all('fluidSpecs').filter(s => !ql || low(specLabel(s) + ' ' + filled(s).map(f => f.type).join(' ')).includes(ql))
    .sort((a, b) => specLabel(a).localeCompare(specLabel(b)));
  return html`<${PageHead} title="Fluid specs" sub="Oil, coolant, transmission and more – saved once, shown on every matching vehicle">
      <button class="btn btn-primary" onClick=${() => setEdit({ vehicle: {}, spec: null })}><${Icon} name="plus" size=${16} /> Add vehicle</button><//>
    <${SearchBox} value=${q} onInput=${setQ} placeholder="Search make, model or fluid (e.g. Accord, 0W-20)" />
    ${list.length ? html`<div class="list" style="margin-top:10px">${list.map(s => {
      const oil = filled(s).find(f => f.kind === 'oil');
      return html`<button class="list-item" style="width:100%;text-align:left;border:0;background:none;font:inherit;cursor:pointer" onClick=${() => setEdit({ vehicle: { year: s.yearFrom, make: s.make, model: s.model, engine: s.engine }, spec: s })}>
        <div class="list-main"><div class="list-title">${specLabel(s)}</div><div class="list-sub">${filled(s).length} fluids${oil ? ' · Oil: ' + fluidLine(oil) : ''}</div></div>
        <${Icon} name="chevron" size=${18} /></button>`;
    })}</div>`
      : html`<${Empty}>${q ? 'Nothing matches.' : 'No fluid specs yet. Open a repair order and tap Add specs on the Fluids card, or tap Add vehicle.'}<//>`}
    ${edit && html`<${FluidEditor} vehicle=${edit.vehicle} spec=${edit.spec} onClose=${() => setEdit(null)} />`}`;
}
