import { html, useState } from 'htm/preact';
import { useDB, all, put, update, remove, get } from '../db.js';
import { Icon, PageHead, SearchBox, Empty, Modal, Field, Tabs, Badge } from '../ui.js';
import { money, num, vehicleLabel } from '../util.js';
import { settings } from '../db.js';

// Hours for an operation on a specific vehicle: the most specific saved time wins
// (make+model+year range > make+model > make), otherwise the default.
export function laborHoursFor(op, vehicle) {
  if (!op) return { hours: 0, source: 'default' };
  if (vehicle && op.overrides?.length) {
    const y = Number(vehicle.year) || 0;
    const eq = (a, b) => (a || '').toLowerCase() === (b || '').toLowerCase();
    const matches = op.overrides.filter(o => eq(o.make, vehicle.make) && (!o.model || eq(o.model, vehicle.model)) &&
      (!o.yearFrom || y >= Number(o.yearFrom)) && (!o.yearTo || y <= Number(o.yearTo)));
    matches.sort((a, b) => (b.model ? 2 : 0) + (b.yearFrom ? 1 : 0) - ((a.model ? 2 : 0) + (a.yearFrom ? 1 : 0)));
    if (matches[0]) return { hours: num(matches[0].hours), source: 'vehicle' };
  }
  return { hours: num(op.hours), source: 'default' };
}

// Remember a labor time for this make/model (from the RO screen).
export function saveVehicleTime(opId, vehicle, hours) {
  const op = get('laborOps', opId);
  if (!op || !vehicle) return;
  const eq = (a, b) => (a || '').toLowerCase() === (b || '').toLowerCase();
  const rest = (op.overrides || []).filter(o => !(eq(o.make, vehicle.make) && eq(o.model, vehicle.model) && !o.yearFrom && !o.yearTo));
  update('laborOps', opId, { overrides: [...rest, { make: vehicle.make, model: vehicle.model, yearFrom: '', yearTo: '', hours: num(hours) }] });
}

export function LaborPicker({ vehicle, onPick, onClose }) {
  useDB();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('All');
  const [custom, setCustom] = useState('');
  const ops = all('laborOps');
  const cats = ['All', ...new Set(ops.map(o => o.category))];
  const ql = q.toLowerCase();
  const rows = ops.filter(o => (ql || cat === 'All' || o.category === cat) && (!ql || ql.split(/\s+/).every(w => (o.name + ' ' + o.category).toLowerCase().includes(w))))
    .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
  const rate = settings().laborRate;
  return html`<${Modal} title="Add a job" wide onClose=${onClose}>
    <div class="stack">
      ${vehicle && html`<div class="muted small">Times shown for <strong>${vehicleLabel(vehicle)}</strong> at ${money(rate)}/hr. Green times were saved for this vehicle.</div>`}
      <${SearchBox} value=${q} onInput=${setQ} placeholder="Type a job (e.g. front brakes) – search or add your own" autoFocus />
      ${!q && html`<${Tabs} value=${cat} onChange=${setCat} tabs=${cats.map(c => ({ id: c, label: c }))} />`}
      <div class="list" style="box-shadow:none;border:1px solid var(--line);max-height:52vh;overflow-y:auto">
        ${q.trim() && html`<button class="list-item custom-job" onClick=${() => onPick({ name: q.trim(), laborOpId: '', hours: 1 })}>
          <${Icon} name="plus" /><div class="list-main"><div class="list-title">Add “${q.trim()}”</div><div class="list-sub">As a custom job – you can change the name, hours and parts after</div></div></button>`}
        ${rows.map(o => {
          const h = laborHoursFor(o, vehicle);
          return html`<button class="list-item" onClick=${() => onPick({ name: o.name, laborOpId: o.id, hours: h.hours })}>
            <div class="list-main"><div class="list-title">${o.name}</div><div class="list-sub">${o.category}</div></div>
            <div class="right"><${Badge} color=${h.source === 'vehicle' ? 'green' : 'slate'}>${h.hours} hr<//><div class="small muted">${money(h.hours * rate)}</div></div>
          </button>`;
        })}
      </div>
      <div class="small muted">After adding, tap the job name to rename it.</div>
    </div>
  <//>`;
}

function OpForm({ op, onClose }) {
  const cats = [...new Set(all('laborOps').map(o => o.category))];
  const [o, setO] = useState(op || { name: '', category: cats[0] || 'General', hours: 1, notes: '', overrides: [] });
  const setOv = (i, patch) => setO({ ...o, overrides: o.overrides.map((x, j) => j === i ? { ...x, ...patch } : x) });
  const save = () => {
    if (!o.name) return alert('Name required');
    put('laborOps', { ...o, hours: num(o.hours), overrides: o.overrides.filter(x => x.make).map(x => ({ ...x, hours: num(x.hours) })) });
    onClose();
  };
  return html`<${Modal} title=${op ? 'Edit labor operation' : 'New labor operation'} wide onClose=${onClose} footer=${html`
      ${op && html`<button class="btn btn-danger" onClick=${() => { if (confirm('Delete this operation?')) { remove('laborOps', op.id); onClose(); } }}>Delete</button>`}
      <span class="spacer"></span><button class="btn" onClick=${onClose}>Cancel</button><button class="btn btn-primary" onClick=${save}>Save</button>`}>
    <div class="grid grid-3">
      <${Field} label="Job name" span="2"><input value=${o.name} onInput=${e => setO({ ...o, name: e.target.value })} /><//>
      <${Field} label="Default hours"><input type="number" step="0.1" value=${o.hours} onInput=${e => setO({ ...o, hours: e.target.value })} /><//>
      <${Field} label="Category" span="2"><input list="cat-list" value=${o.category} onInput=${e => setO({ ...o, category: e.target.value })} /><datalist id="cat-list">${cats.map(c => html`<option value=${c} />`)}</datalist><//>
      <${Field} label="Notes" span="3"><input value=${o.notes || ''} onInput=${e => setO({ ...o, notes: e.target.value })} /><//>
    </div>
    <h3 style="margin-top:16px">Vehicle-specific times</h3>
    <p class="muted small" style="margin-top:0">These override the default when the vehicle matches. Leave model or years blank to match more broadly.</p>
    <div class="table-wrap"><table>
      <thead><tr><th>Make</th><th>Model</th><th>Year from</th><th>Year to</th><th>Hours</th><th></th></tr></thead>
      <tbody>${o.overrides.map((x, i) => html`<tr>
        <td><input value=${x.make} onInput=${e => setOv(i, { make: e.target.value })} /></td>
        <td><input value=${x.model} onInput=${e => setOv(i, { model: e.target.value })} /></td>
        <td><input type="number" value=${x.yearFrom} onInput=${e => setOv(i, { yearFrom: e.target.value })} /></td>
        <td><input type="number" value=${x.yearTo} onInput=${e => setOv(i, { yearTo: e.target.value })} /></td>
        <td><input type="number" step="0.1" value=${x.hours} onInput=${e => setOv(i, { hours: e.target.value })} /></td>
        <td><button class="icon-btn" aria-label="Remove this time" onClick=${() => setO({ ...o, overrides: o.overrides.filter((_, j) => j !== i) })}><${Icon} name="trash" size=${16} /></button></td>
      </tr>`)}</tbody></table></div>
    <button class="btn btn-sm" style="margin-top:8px" onClick=${() => setO({ ...o, overrides: [...o.overrides, { make: '', model: '', yearFrom: '', yearTo: '', hours: o.hours }] })}><${Icon} name="plus" size=${16} /> Add vehicle time</button>
  <//>`;
}

export function LaborGuide() {
  useDB();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('All');
  const [edit, setEdit] = useState(null);
  const ops = all('laborOps');
  const rate = settings().laborRate;
  const cats = ['All', ...new Set(ops.map(o => o.category))];
  const ql = q.toLowerCase();
  const rows = ops.filter(o => (cat === 'All' || o.category === cat) && (!ql || (o.name + ' ' + o.category + ' ' + (o.overrides || []).map(x => x.make + ' ' + x.model).join(' ')).toLowerCase().includes(ql)))
    .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
  return html`
    <${PageHead} title="Labor guide" sub=${ops.length + ' operations · ' + money(rate) + '/hr shop rate'}>
      <button class="btn btn-primary" onClick=${() => setEdit({})}><${Icon} name="plus" /> New operation</button>
    <//>
    <div class="note" style="margin-bottom:12px">
      Starting times are typical hours for an average vehicle. Adjust them to your shop, and save exact times for specific makes and models as you go (from any repair order). For factory-accurate times on every vehicle, this guide can connect to a licensed labor database (MOTOR, ALLDATA or Mitchell 1) once you have an account.
    </div>
    <div class="row" style="margin-bottom:8px"><${SearchBox} value=${q} onInput=${setQ} placeholder="Search operations or make/model…" /></div>
    <${Tabs} value=${cat} onChange=${setCat} tabs=${cats.map(c => ({ id: c, label: c }))} />
    ${rows.length ? html`<div class="list">${rows.map(o => html`
      <button class="list-item" onClick=${() => setEdit(o)}>
        <div class="list-main"><div class="list-title">${o.name}</div>
          <div class="list-sub">${o.category}${o.overrides?.length ? ' · ' + o.overrides.length + ' vehicle-specific time' + (o.overrides.length > 1 ? 's' : '') : ''}</div></div>
        <div class="right"><strong>${o.hours} hr</strong><div class="small muted">${money(o.hours * rate)}</div></div>
      </button>`)}</div>` : html`<${Empty}>No operations found.<//>`}
    ${edit && html`<${OpForm} op=${edit.id ? edit : null} onClose=${() => setEdit(null)} />`}`;
}
