// Shared forms: customer, vehicle (all makes/models + VIN decode), warranty.
import { html, useState, useEffect } from 'htm/preact';
import { put, settings, all, get } from './db.js';
import { Modal, Field, Input, Icon } from './ui.js';
import { ScanModal, vinCheckOk } from './scanner.js';
import { getMakes, getModels, decodeVin, years } from './vehicles.js';
import { today, customerName, vehicleLabel, warrantyText } from './util.js';

export const LEAD_SOURCES = ['Google', 'Website form', 'Referral', 'Facebook', 'Yelp', 'Drive-by', 'Repeat customer', 'Phone call', 'Other'];

export function CustomerForm({ customer, onClose, onSaved }) {
  const [c, setC] = useState(customer || { firstName: '', lastName: '', company: '', phone: '', email: '', address: '', notes: '', source: '', textOptIn: true });
  const save = e => {
    e && e.preventDefault();
    if (!c.firstName && !c.lastName && !c.company) return alert('Enter a name');
    const row = put('customers', c);
    onSaved && onSaved(row);
    onClose();
  };
  return html`<${Modal} title=${customer ? 'Edit customer' : 'New customer'} onClose=${onClose}
    footer=${html`<button class="btn" onClick=${onClose}>Cancel</button><button class="btn btn-primary" onClick=${save}>Save customer</button>`}>
    <form class="grid grid-2" onSubmit=${save}>
      <${Field} label="First name"><${Input} obj=${c} k="firstName" set=${setC} autoFocus /><//>
      <${Field} label="Last name"><${Input} obj=${c} k="lastName" set=${setC} /><//>
      <${Field} label="Company / fleet" span="3"><${Input} obj=${c} k="company" set=${setC} /><//>
      <${Field} label="Mobile phone"><${Input} obj=${c} k="phone" set=${setC} type="tel" /><//>
      <${Field} label="Email"><${Input} obj=${c} k="email" set=${setC} type="email" /><//>
      <${Field} label="Address" span="3"><${Input} obj=${c} k="address" set=${setC} /><//>
      <${Field} label="How did they find us?">
        <select value=${c.source} onChange=${e => setC({ ...c, source: e.target.value })}><option value="">—</option>${LEAD_SOURCES.map(s => html`<option value=${s}>${s}</option>`)}</select><//>
      <label class="row" style="margin-top:22px"><input type="checkbox" checked=${c.textOptIn} onChange=${e => setC({ ...c, textOptIn: e.target.checked })} /> OK to text</label>
      <${Field} label="Notes" span="3"><textarea value=${c.notes} onInput=${e => setC({ ...c, notes: e.target.value })} /><//>
    </form>
  <//>`;
}

export function VehicleForm({ vehicle, customerId, initialVin, onClose, onSaved }) {
  const [v, setV] = useState(vehicle || { customerId, year: '', make: '', model: '', trim: '', engine: '', vin: initialVin || '', plate: '', mileage: '', color: '', notes: '' });
  const [makes, setMakes] = useState([]);
  const [models, setModels] = useState([]);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);

  useEffect(() => { getMakes().then(setMakes); if (initialVin && !vehicle) runDecode(initialVin); }, []);
  useEffect(() => {
    setModels([]);
    if (!v.make) return;
    let live = true;
    getModels(v.make, v.year).then(m => live && setModels(m)).catch(() => live && setModels([]));
    return () => { live = false; };
  }, [v.make, v.year]);

  async function runDecode(vin = v.vin) {
    setBusy(true); setMsg('');
    try {
      const d = await decodeVin(vin);
      setV(cur => ({ ...cur, ...d, vin }));
      setMsg(`Decoded: ${d.year} ${d.make} ${d.model} ${d.trim || ''} ${d.engine || ''}`);
    } catch (e) { setMsg(e.message); }
    setBusy(false);
  }

  const save = () => {
    if (!v.make || !v.model) return alert('Pick a make and model (or decode the VIN)');
    const row = put('vehicles', { ...v, mileage: v.mileage === '' ? '' : Number(v.mileage) });
    onSaved && onSaved(row);
    onClose();
  };

  return html`<${Modal} title=${vehicle ? 'Edit vehicle' : 'Add vehicle'} onClose=${onClose}
    footer=${html`<button class="btn" onClick=${onClose}>Cancel</button><button class="btn btn-primary" onClick=${save}>Save vehicle</button>`}>
    <div class="grid grid-2">
      <div class="field span-3">
        <span class="field-label">VIN (fastest – fills everything in)</span>
        <button type="button" class="btn btn-primary btn-block" onClick=${() => setScanning(true)}><${Icon} name="scan" /> Scan VIN barcode</button>
        <div class="row" style="flex-wrap:nowrap">
          <input value=${v.vin} maxLength="17" style="text-transform:uppercase" placeholder="or type the 17-character VIN" aria-label="VIN" onInput=${e => setV({ ...v, vin: e.target.value.toUpperCase() })} />
          <button type="button" class="btn" onClick=${() => runDecode()} disabled=${busy || (v.vin || '').length !== 17}>${busy ? 'Decoding…' : 'Decode'}</button>
        </div>
        ${msg && html`<span class="hint">${msg}</span>`}
        ${v.vin && v.vin.length === 17 && !vinCheckOk(v.vin) && html`<span class="hint" style="color:var(--warn)">Double-check this VIN – its check digit doesn't match (fine for some non-US vehicles).</span>`}
      </div>
      ${scanning && html`<${ScanModal} kind="vin" onClose=${() => setScanning(false)} onResult=${vin => { setScanning(false); runDecode(vin); }} />`}
      <${Field} label="Year">
        <select value=${v.year} onChange=${e => setV({ ...v, year: e.target.value, model: '' })}><option value="">Year</option>${years().map(y => html`<option value=${y}>${y}</option>`)}</select><//>
      <${Field} label="Make">
        <input list="makes-list" value=${v.make} placeholder="Start typing…" onInput=${e => setV({ ...v, make: e.target.value, model: '' })} />
        <datalist id="makes-list">${makes.map(m => html`<option value=${m} />`)}</datalist><//>
      <${Field} label="Model" hint=${v.make && !models.length ? 'Loading models… (or type it)' : models.length ? models.length + ' models found' : ''}>
        <input list="models-list" value=${v.model} placeholder=${v.make ? 'Pick or type' : 'Pick a make first'} onInput=${e => setV({ ...v, model: e.target.value })} />
        <datalist id="models-list">${models.map(m => html`<option value=${m} />`)}</datalist><//>
      <${Field} label="Trim"><${Input} obj=${v} k="trim" set=${setV} /><//>
      <${Field} label="Engine"><${Input} obj=${v} k="engine" set=${setV} placeholder="e.g. 2.4L I4" /><//>
      <${Field} label="License plate"><${Input} obj=${v} k="plate" set=${setV} /><//>
      <${Field} label="Mileage"><${Input} obj=${v} k="mileage" set=${setV} type="number" inputMode="numeric" /><//>
      <${Field} label="Color"><${Input} obj=${v} k="color" set=${setV} /><//>
      <${Field} label="Notes" span="3"><textarea value=${v.notes || ''} onInput=${e => setV({ ...v, notes: e.target.value })} /><//>
    </div>
  <//>`;
}

export const WARRANTY_PROVIDERS = { shop: 'Our shop', manufacturer: 'Manufacturer / factory', parts: 'Parts maker', third_party: 'Extended / third-party' };

export function WarrantyForm({ warranty, customerId, vehicleId, onClose }) {
  const s = settings();
  const [w, setW] = useState(warranty || {
    customerId: customerId || '', vehicleId: vehicleId || '', roId: '', jobName: '', provider: 'shop', providerName: '', policyNumber: '',
    coverage: 'Parts & labor', partInfo: '', startDate: today(), startMileage: vehicleId ? (get('vehicles', vehicleId) || {}).mileage || '' : '',
    months: s.warrantyPlans?.[0]?.months ?? s.warrantyMonths, miles: s.warrantyPlans?.[0]?.miles ?? s.warrantyMiles, deductible: '', notes: '', claims: [],
  });
  const customers = all('customers').sort((a, b) => customerName(a).localeCompare(customerName(b)));
  const vehicles = all('vehicles').filter(v => v.customerId === w.customerId);
  const save = () => {
    if (!w.customerId || !w.vehicleId || !w.jobName) return alert('Customer, vehicle and what is covered are required');
    put('warranties', { ...w, months: Number(w.months) || 0, miles: Number(w.miles) || 0, startMileage: Number(w.startMileage) || 0 });
    onClose();
  };
  return html`<${Modal} title=${warranty ? 'Edit warranty' : 'Add warranty'} onClose=${onClose}
    footer=${html`<button class="btn" onClick=${onClose}>Cancel</button><button class="btn btn-primary" onClick=${save}>Save warranty</button>`}>
    <div class="grid grid-2">
      <${Field} label="Customer"><select value=${w.customerId} onChange=${e => setW({ ...w, customerId: e.target.value, vehicleId: '' })}><option value="">Select…</option>${customers.map(c => html`<option value=${c.id}>${customerName(c)}</option>`)}</select><//>
      <${Field} label="Vehicle"><select value=${w.vehicleId} onChange=${e => setW({ ...w, vehicleId: e.target.value })}><option value="">Select…</option>${vehicles.map(v => html`<option value=${v.id}>${vehicleLabel(v)}</option>`)}</select><//>
      <${Field} label="What's covered (repair / part)" span="3"><${Input} obj=${w} k="jobName" set=${setW} placeholder="e.g. Alternator replacement" /><//>
      ${w.provider === 'shop' && (s.warrantyPlans || []).length > 0 && html`<${Field} label="Shop warranty option" span="3">
        <select value="" onChange=${e => { const p = s.warrantyPlans.find(x => x.id === e.target.value); if (p) setW({ ...w, months: p.months, miles: p.miles, coverage: p.coverage || 'Parts & labor', notes: w.notes || p.name + ' warranty' }); }}>
          <option value="">Fill in from one of your options…</option>${s.warrantyPlans.map(p => html`<option value=${p.id}>${p.name} – ${warrantyText(p)}</option>`)}
        </select><//>`}
      <${Field} label="Warranty type"><select value=${w.provider} onChange=${e => setW({ ...w, provider: e.target.value })}>${Object.entries(WARRANTY_PROVIDERS).map(([k, l]) => html`<option value=${k}>${l}</option>`)}</select><//>
      <${Field} label="Coverage"><select value=${w.coverage} onChange=${e => setW({ ...w, coverage: e.target.value })}>${['Parts & labor', 'Parts only', 'Labor only', 'Powertrain', 'Bumper to bumper', 'Other'].map(o => html`<option value=${o}>${o}</option>`)}</select><//>
      ${w.provider !== 'shop' && html`
        <${Field} label="Company"><${Input} obj=${w} k="providerName" set=${setW} /><//>
        <${Field} label="Policy / claim #"><${Input} obj=${w} k="policyNumber" set=${setW} /><//>`}
      <${Field} label="Part brand / number"><${Input} obj=${w} k="partInfo" set=${setW} /><//>
      <${Field} label="Deductible ($)"><${Input} obj=${w} k="deductible" set=${setW} type="number" /><//>
      <${Field} label="Start date"><input type="date" value=${(w.startDate || '').slice(0, 10)} onInput=${e => setW({ ...w, startDate: e.target.value })} /><//>
      <${Field} label="Mileage at start"><${Input} obj=${w} k="startMileage" set=${setW} type="number" /><//>
      <${Field} label="Length (months)"><${Input} obj=${w} k="months" set=${setW} type="number" /><//>
      <${Field} label="Mileage limit (miles, 0 = unlimited)"><${Input} obj=${w} k="miles" set=${setW} type="number" /><//>
      <${Field} label="Notes" span="3"><textarea value=${w.notes} onInput=${e => setW({ ...w, notes: e.target.value })} /><//>
    </div>
  <//>`;
}
