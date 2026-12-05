// Import OBD-II scan tool reports (PDF / text / CSV / HTML exports from Autel, Launch,
// Snap-on, Topdon, BlueDriver, Innova, etc.), pull out the trouble codes, and attach
// them to the vehicle and repair order.
import { html, useState } from 'htm/preact';
import { useDB, all, get, put, update, find, savePhoto, getPhoto, uid } from '../db.js';
import { Icon, Modal, Field, Badge, Empty } from '../ui.js';
import { describeDtc, dtcSystem } from '../dtc.js';
import { customerName, vehicleLabel, fmtDateTime, OPEN_STATUSES, num, go } from '../util.js';
import { createOrder } from './orders.js';
import { cloud } from '../cloud.js';
import { cloudConfig } from '../config.js';

const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
let pdfjsPromise;
function loadPdfJs() {
  pdfjsPromise ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = PDFJS + 'pdf.min.js';
    s.onload = () => { const lib = window.pdfjsLib; lib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.js'; resolve(lib); };
    s.onerror = () => reject(new Error('Could not load the PDF reader (check the internet connection)'));
    document.head.appendChild(s);
  });
  return pdfjsPromise;
}

async function pdfToText(file) {
  const lib = await loadPdfJs();
  const pdf = await lib.getDocument({ data: await file.arrayBuffer() }).promise;
  const out = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const tc = await page.getTextContent();
    // Rebuild visual lines: group text pieces by their vertical position.
    const rows = new Map();
    for (const it of tc.items) {
      if (!it.str.trim()) continue;
      const y = Math.round(it.transform[5] / 3);
      if (!rows.has(y)) rows.set(y, []);
      rows.get(y).push(it);
    }
    [...rows.entries()].sort((a, b) => b[0] - a[0]).forEach(([, items]) => out.push(items.sort((a, b) => a.transform[4] - b.transform[4]).map(i => i.str).join('  ')));
  }
  return out.join('\n');
}

export async function fileToText(file) {
  const name = file.name.toLowerCase();
  if (file.type === 'application/pdf' || name.endsWith('.pdf')) return pdfToText(file);
  if (file.type.startsWith('image/')) throw new Error('That is a picture of the report. Export the report as PDF or text from the scan tool, or type the codes in.');
  let text = await file.text();
  if (name.endsWith('.html') || name.endsWith('.htm') || /<html/i.test(text)) {
    const doc = new DOMParser().parseFromString(text, 'text/html');
    doc.querySelectorAll('tr').forEach(tr => tr.append('\n'));
    doc.querySelectorAll('td,th').forEach(td => td.append('  '));
    doc.querySelectorAll('br,p,div,li').forEach(el => el.append('\n'));
    text = doc.body.textContent;
  }
  return text.replace(/[,;\t]/g, '  ');
}

// Module names as Autel (MaxiSys/MaxiCOM) and Matco (Maximus) reports print them.
const MODULES = /\b(ECM|PCM|TCM|ABS|ESP|SRS|BCM|IPC|HVAC|EPS|EPAS|EBCM|ACM|RCM|ORC|PAM|TPMS|TIPM|GWM|SGW|IPMA|APIM|PSCM|HCM|DDM|PDM|Engine|Powertrain|Transmission|Airbag|Restraints?|Body|Brakes?|Anti-?lock|Instrument|Cluster|Steering|Climate|Gateway)\b/i;
const SCANNERS = [['Autel', /autel|maxisys|maxicom|maxicheck|maxidas|maxiap/i], ['Matco', /matco|maximus/i], ['Launch', /launch|x-?431/i], ['Snap-on', /snap-?on|zeus|verus|triton/i],
  ['Topdon', /topdon/i], ['BlueDriver', /bluedriver/i], ['Innova', /innova/i], ['Foxwell', /foxwell/i], ['Thinkcar', /thinkcar/i], ['Bosch', /bosch/i], ['OTC', /\botc\b/i], ['Mac Tools', /mac tools/i]];

export function parseScanText(text) {
  const lines = text.split(/\r?\n/).map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const upper = text.toUpperCase();
  const vin = (upper.match(/\b[A-HJ-NPR-Z0-9]{17}\b/g) || []).find(v => /\d/.test(v) && /[A-Z]/.test(v)) || '';
  const mi = text.match(/(odometer|mileage|odo|miles)\D{0,20}?([\d,]{3,9})/i);
  const scanner = (SCANNERS.find(([, re]) => re.test(text)) || [''])[0];
  const codes = [];
  let module = '';
  lines.forEach((line, i) => {
    // Newer vehicles add a failure-type byte, which Autel prints as P0301-00 or U0100:87.
    const found = [...line.matchAll(/\b([PBCU][0-3][0-9A-F]{3})(?:[-:]([0-9A-F]{2}))?\b/gi)];
    if (!found.length) {
      const m = line.match(MODULES);
      const abbr = line.match(/\(([A-Z]{2,5})\)/);
      if (m && line.length < 60) module = (abbr ? abbr[1] : m[1]).toUpperCase();
      return;
    }
    found.forEach((m, k) => {
      const code = m[1].toUpperCase();
      const end = k + 1 < found.length ? found[k + 1].index : line.length;
      let desc = line.slice(m.index + m[0].length, end).replace(/^[\s:\-–|]+/, '');
      const status = /permanent/i.test(line) ? 'permanent' : /pending|intermittent/i.test(line) ? 'pending' : /history|stored|past|inactive|passive/i.test(line) ? 'history' : 'current';
      desc = desc.replace(/\b(permanent|pending|intermittent|history|stored|current|confirmed|active|inactive|passive|past|status)\b:?/gi, '').replace(/\s{2,}/g, ' ').trim();
      if (m[2]) desc = (desc ? desc + ' ' : '') + '(type ' + m[2].toUpperCase() + ')';
      if (!desc && lines[i + 1] && !/\b[PBCU][0-3][0-9A-F]{3}\b/i.test(lines[i + 1])) desc = lines[i + 1];
      const lineModule = (line.match(MODULES) || [])[1];
      const entry = { id: uid(), code, desc: desc || describeDtc(code), status, module: (module || lineModule || '').toUpperCase(), include: true };
      if (!codes.some(c => c.code === entry.code && c.module === entry.module)) codes.push(entry);
    });
  });
  return { vin, mileage: mi ? num(mi[2].replace(/,/g, '')) : '', scanner, codes };
}

const STATUS_COLOR = { current: 'red', permanent: 'red', pending: 'amber', history: 'gray' };

const readDataUrl = f => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(f); });

// Save a scan to the vehicle, and add its codes to the RO's diagnostic report.
// Safe to run twice for the same scan (pass scanId): it won't duplicate anything.
export function fileScan({ vehicle: v, ro, scan, fileId, fileName, opts = {}, scanId, source = 'manual' }) {
  const o = { diag: true, mileage: true, saveVin: true, startRo: false, ...opts };
  const codes = scan.codes.filter(c => c.include !== false && c.code).map(({ include, ...c }) => c);
  let targetRo = ro;
  if (!targetRo && o.startRo) targetRo = createOrder(v.customerId, v.id, { concern: codes.length ? 'Check engine light – ' + codes.map(c => c.code).join(', ') : 'Scan review' });
  const rec = put('scans', {
    ...(scanId ? { id: scanId } : {}), vehicleId: v.id, customerId: v.customerId, roId: targetRo?.id || '', fileName, fileId, source,
    scanner: scan.scanner, vin: scan.vin, mileage: scan.mileage, codes, rawText: scan.rawText, scannedAt: new Date().toISOString(),
  });
  if (o.mileage && scan.mileage && num(scan.mileage) > num(v.mileage)) update('vehicles', v.id, { mileage: num(scan.mileage) });
  if (o.saveVin && scan.vin && !v.vin) update('vehicles', v.id, { vin: scan.vin });
  if (targetRo && o.diag && codes.length) {
    const diag = find('inspections', i => i.roId === targetRo.id && i.type === 'diagnostic')[0];
    const newCodes = codes.map(c => ({ id: uid(), code: c.code, desc: c.desc, state: c.status === 'history' ? 'history' : c.status === 'pending' ? 'pending' : 'current' }));
    if (diag) update('inspections', diag.id, cur => ({ codes: [...cur.codes, ...newCodes.filter(n => !cur.codes.some(x => x.code === n.code))] }));
    else put('inspections', {
      type: 'diagnostic', roId: targetRo.id, customerId: v.customerId, vehicleId: v.id, techId: targetRo.techId || '', title: 'Diagnostic report',
      items: [], complaint: targetRo.concern || '', cause: '', correction: '', codes: newCodes, tests: [], photoIds: [], summary: '', status: 'in_progress', scanId: rec.id,
    });
  }
  return targetRo;
}

// ---------------------------------------------------------------------------
// Scan inbox: reports arrive here with no email or downloads (from the Scan Bridge
// on the shop PC, or "Share → BayBoard" on an Android scan tablet), get read, matched
// to the vehicle by VIN, and filed onto its open repair order automatically.
// ---------------------------------------------------------------------------
const dataUrlToFile = async (dataUrl, name) => new File([await (await fetch(dataUrl)).blob()], name || 'scan.pdf', { type: dataUrl.slice(5, dataUrl.indexOf(';')) || 'application/pdf' });
const vinMatch = vin => vin && all('vehicles').find(v => (v.vin || '').toUpperCase() === vin.toUpperCase());
const openRoFor = v => all('ros').filter(r => r.vehicleId === v.id && OPEN_STATUSES.includes(r.status)).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];

export async function addToInbox(file, source = 'upload') {
  return put('scanInbox', { fileName: file.name, dataUrl: await readDataUrl(file), status: 'new', source, receivedAt: new Date().toISOString() });
}

// File one inbox item onto a vehicle (auto by VIN, or the vehicle the user picked).
export async function fileInboxItem(item, vehicleId) {
  const parsed = item.parsed || parseScanText(await fileToText(await dataUrlToFile(item.dataUrl, item.fileName)));
  const v = vehicleId ? get('vehicles', vehicleId) : vinMatch(parsed.vin);
  if (!v) {
    update('scanInbox', item.id, { status: 'unmatched', parsed: { ...parsed, rawText: (parsed.rawText || '').slice(0, 4000) } });
    return null;
  }
  const fileId = item.fileId || (item.dataUrl ? await savePhoto(item.dataUrl) : '');
  const ro = openRoFor(v);
  fileScan({ vehicle: v, ro, scan: parsed, fileId, fileName: item.fileName, scanId: 'scan-' + item.id, source: item.source || 'inbox' });
  // Keep the record small once the file is stored.
  update('scanInbox', item.id, { status: 'filed', vehicleId: v.id, roId: ro?.id || '', fileId, dataUrl: null, codes: parsed.codes.map(c => c.code), filedAt: new Date().toISOString(), parsed: null });
  return { vehicle: v, ro };
}

let processing = false;
const DEVICE = Math.random().toString(36).slice(2, 10);
const claimable = i => i.status === 'new' && i.dataUrl && (!i.claimBy || i.claimBy === DEVICE || Date.now() - new Date(i.claimAt).getTime() > 60000);

// Several devices may be open when a scan arrives. Each one "claims" it, waits for the
// claims to settle through the cloud, and only the device whose claim stuck files it.
async function claim(item) {
  update('scanInbox', item.id, { claimBy: DEVICE, claimAt: new Date().toISOString() });
  await new Promise(r => setTimeout(r, 2500));
  const cur = get('scanInbox', item.id);
  return cur && cur.status === 'new' && cur.claimBy === DEVICE;
}

export async function processInbox() {
  if (processing) return;
  processing = true;
  try {
    for (const item of all('scanInbox').filter(claimable)) {
      try {
        if (!(await claim(item))) continue;
        const text = await fileToText(await dataUrlToFile(item.dataUrl, item.fileName));
        const parsed = parseScanText(text);
        parsed.rawText = text.slice(0, 20000);
        await fileInboxItem({ ...item, parsed }, null);
      } catch (e) {
        update('scanInbox', item.id, { status: 'error', error: e.message });
      }
    }
  } finally { processing = false; }
}

// Watch for new inbox items (they also arrive live from other devices / the bridge).
export function startInboxWatcher(subscribe) {
  let t;
  const kick = () => { clearTimeout(t); t = setTimeout(processInbox, 500); };
  subscribe(() => { if (all('scanInbox').some(claimable)) kick(); });
  kick();
}

export function ScanImportModal({ ro, onClose }) {
  useDB();
  const [step, setStep] = useState('pick');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [paste, setPaste] = useState('');
  const [file, setFile] = useState(null);
  const [scan, setScan] = useState(null);
  const [vehicleId, setVehicleId] = useState(ro?.vehicleId || '');
  const [opts, setOpts] = useState({ diag: true, mileage: true, saveVin: true, startRo: true });

  async function analyze(f) {
    setBusy(true); setErr('');
    try {
      const text = f ? await fileToText(f) : paste;
      const parsed = parseScanText(text);
      parsed.rawText = text.slice(0, 20000);
      if (!ro && parsed.vin) { const match = all('vehicles').find(v => (v.vin || '').toUpperCase() === parsed.vin); if (match) setVehicleId(match.id); }
      setScan(parsed); setFile(f || null); setStep('review');
      if (!parsed.codes.length) setErr('No trouble codes found in this report. If the scan was clean that is expected; otherwise add the codes below.');
    } catch (e) { setErr(e.message); }
    setBusy(false);
  }

  const v = vehicleId && get('vehicles', vehicleId);
  const vinMismatch = scan?.vin && v?.vin && v.vin.toUpperCase() !== scan.vin;
  const setCode = (id, patch) => setScan({ ...scan, codes: scan.codes.map(c => c.id === id ? { ...c, ...patch } : c) });
  const openRo = ro || (v && all('ros').find(r => r.vehicleId === v.id && OPEN_STATUSES.includes(r.status)));

  async function save() {
    if (!v) return alert('Pick the vehicle this scan belongs to.');
    setBusy(true);
    let fileId = '';
    if (file && file.size < 8e6) fileId = await savePhoto(await readDataUrl(file));
    const targetRo = fileScan({ vehicle: v, ro: openRo, scan, fileId, fileName: file?.name || 'Pasted text', opts });
    setBusy(false);
    onClose();
    if (targetRo && !ro) go('/orders/' + targetRo.id);
  }

  const vehicles = all('vehicles').map(x => ({ x, label: vehicleLabel(x) + ' – ' + customerName(get('customers', x.customerId)) + (x.plate ? ' (' + x.plate + ')' : '') }))
    .sort((a, b) => a.label.localeCompare(b.label));

  return html`<${Modal} title="Import scan report" wide onClose=${onClose} footer=${step === 'review' ? html`
      <button class="btn" onClick=${() => setStep('pick')}>Back</button><span class="spacer"></span>
      <button class="btn btn-primary" disabled=${busy} onClick=${save}>${busy ? 'Saving…' : 'Save scan'}</button>` : null}>
    ${step === 'pick' ? html`<div class="stack">
      <p style="margin:0"><strong>Autel or Matco:</strong> on the scan tool, save the scan report as a PDF and email it to the shop. Then on the iPad, tap the PDF in the email, save it to Files, and choose it here.</p>
      <label class="dropzone">
        <input type="file" accept=".pdf,.txt,.csv,.htm,.html,.xml,application/pdf,text/*" hidden onChange=${e => e.target.files[0] && analyze(e.target.files[0])} />
        <${Icon} name="clipboard" size=${32} />
        <strong>${busy ? 'Reading report…' : 'Choose scan report file'}</strong>
        <span class="small muted">Autel MaxiSys / MaxiCOM and Matco Maximus PDFs (other brands' PDF or text reports work too)</span>
      </label>
      <${Field} label="…or paste the report text / type codes (e.g. P0301 P0420)"><textarea value=${paste} onInput=${e => setPaste(e.target.value)} /><//>
      <button class="btn" disabled=${!paste.trim() || busy} onClick=${() => analyze(null)}>Read pasted text</button>
      ${err && html`<div class="note">${err}</div>`}
    </div>` : html`<div class="stack">
      ${err && html`<div class="note">${err}</div>`}
      <div class="grid grid-3 small">
        <div><div class="muted">Scan tool</div>${scan.scanner || 'Not detected'}</div>
        <div><div class="muted">VIN in report</div>${scan.vin || 'Not found'}</div>
        <div><div class="muted">Mileage in report</div>${scan.mileage ? Number(scan.mileage).toLocaleString() : 'Not found'}</div>
      </div>
      <${Field} label="Vehicle">
        ${ro ? html`<div style="padding:8px 0"><strong>${vehicleLabel(v)}</strong> – ${customerName(get('customers', v?.customerId))}</div>`
          : html`<select value=${vehicleId} onChange=${e => setVehicleId(e.target.value)}><option value="">Select vehicle…</option>${vehicles.map(({ x, label }) => html`<option value=${x.id}>${label}</option>`)}</select>`}
        ${!ro && scan.vin && vehicleId && v?.vin?.toUpperCase() === scan.vin && html`<span class="hint" style="color:var(--good)">Matched by VIN</span>`}
      <//>
      ${vinMismatch && html`<div class="note"><strong>VIN mismatch:</strong> the report is for ${scan.vin} but this vehicle's VIN is ${v.vin}. Make sure you picked the right report.</div>`}
      <div class="table-wrap"><table>
        <thead><tr><th></th><th>Code</th><th>Module</th><th>Status</th><th>Description</th><th></th></tr></thead>
        <tbody>${scan.codes.map(c => html`<tr>
          <td><input type="checkbox" checked=${c.include} onChange=${e => setCode(c.id, { include: e.target.checked })} /></td>
          <td><input style="width:90px;text-transform:uppercase" value=${c.code} onInput=${e => setCode(c.id, { code: e.target.value.toUpperCase() })} onBlur=${e => !c.desc && setCode(c.id, { desc: describeDtc(e.target.value) })} /></td>
          <td><input style="width:90px" value=${c.module} onInput=${e => setCode(c.id, { module: e.target.value })} /></td>
          <td><select value=${c.status} onChange=${e => setCode(c.id, { status: e.target.value })}>${['current', 'pending', 'permanent', 'history'].map(s => html`<option value=${s}>${s}</option>`)}</select></td>
          <td><input value=${c.desc} onInput=${e => setCode(c.id, { desc: e.target.value })} /></td>
          <td><button class="icon-btn" aria-label="Remove this code" onClick=${() => setScan({ ...scan, codes: scan.codes.filter(x => x.id !== c.id) })}><${Icon} name="trash" size=${16} /></button></td>
        </tr>`)}</tbody></table></div>
      <button class="btn btn-sm" style="align-self:start" onClick=${() => setScan({ ...scan, codes: [...scan.codes, { id: uid(), code: '', desc: '', status: 'current', module: '', include: true }] })}><${Icon} name="plus" size=${16} /> Add code</button>
      <div class="stack small" style="gap:6px">
        ${openRo ? html`<label class="row"><input type="checkbox" checked=${opts.diag} onChange=${e => setOpts({ ...opts, diag: e.target.checked })} /> Add codes to the diagnostic report on RO #${openRo.number}</label>`
          : v && html`<label class="row"><input type="checkbox" checked=${opts.startRo} onChange=${e => setOpts({ ...opts, startRo: e.target.checked })} /> No open RO for this vehicle – start one with these codes</label>`}
        ${scan.mileage && html`<label class="row"><input type="checkbox" checked=${opts.mileage} onChange=${e => setOpts({ ...opts, mileage: e.target.checked })} /> Update vehicle mileage to ${Number(scan.mileage).toLocaleString()}</label>`}
        ${scan.vin && v && !v.vin && html`<label class="row"><input type="checkbox" checked=${opts.saveVin} onChange=${e => setOpts({ ...opts, saveVin: e.target.checked })} /> Save VIN ${scan.vin} to this vehicle</label>`}
      </div>
    </div>`}
  <//>`;
}

async function openScanFile(fileId) {
  const data = await getPhoto(fileId);
  if (!data) return alert('Original file not found on this device.');
  const blob = await (await fetch(data)).blob();
  window.open(URL.createObjectURL(blob), '_blank');
}

export function ScanList({ vehicleId, roId }) {
  useDB();
  const scans = find('scans', s => s.vehicleId === vehicleId).sort((a, b) => b.scannedAt.localeCompare(a.scannedAt));
  if (!scans.length) return null;
  return html`<div class="card"><h2 style="margin-bottom:8px">Scan reports</h2>
    ${scans.map(s => html`<div style="border-bottom:1px solid var(--line);padding:8px 0">
      <div class="row between small"><strong>${fmtDateTime(s.scannedAt)}${s.roId && s.roId !== roId ? '' : ''}</strong>
        <span class="muted">${[s.scanner, s.mileage && Number(s.mileage).toLocaleString() + ' mi'].filter(Boolean).join(' · ')}</span></div>
      ${s.codes.length ? s.codes.map(c => html`<div class="small" style="margin-top:4px"><${Badge} color=${STATUS_COLOR[c.status] || 'slate'}>${c.code}<//> ${c.module ? c.module + ' · ' : ''}${c.desc}${c.status !== 'current' ? ' (' + c.status + ')' : ''}</div>`)
        : html`<div class="small muted">No codes – clean scan</div>`}
      ${s.fileId && html`<button class="btn btn-sm btn-ghost" style="padding-left:0;color:var(--primary)" onClick=${() => openScanFile(s.fileId)}>Open original report</button>`}
    </div>`)}
  </div>`;
}

export { dtcSystem };

// Scan inbox page: everything that arrived, where it was filed, and anything that
// needs a person to pick the vehicle.
export function ScanInbox() {
  useDB();
  const [pick, setPick] = useState({});
  const [busy, setBusy] = useState(false);
  const items = all('scanInbox').sort((a, b) => (b.receivedAt || '').localeCompare(a.receivedAt || ''));
  const waiting = items.filter(i => ['unmatched', 'error', 'new'].includes(i.status));
  const filed = items.filter(i => i.status === 'filed').slice(0, 40);
  const vehicles = all('vehicles').map(x => ({ x, label: vehicleLabel(x) + ' – ' + customerName(get('customers', x.customerId)) })).sort((a, b) => a.label.localeCompare(b.label));
  const upload = async e => {
    const files = [...e.target.files]; e.target.value = '';
    setBusy(true);
    for (const f of files) await addToInbox(f, 'upload');
    await processInbox();
    setBusy(false);
  };
  return html`
    <div class="page-head"><div class="page-title"><div><h1>Scan inbox</h1><div class="sub">Scan reports land here automatically and are filed onto the vehicle's open RO by VIN.</div></div></div>
      <div class="page-actions"><label class="btn btn-primary">${busy ? 'Reading…' : 'Add report files'}<input type="file" multiple accept=".pdf,.txt,.csv,.htm,.html,application/pdf,text/*" hidden onChange=${upload} /></label></div></div>
    ${waiting.length > 0 && html`<section class="q-group"><div class="q-group-head"><h2>Needs a vehicle <span class="muted">${waiting.length}</span></h2><span class="small muted">No VIN match – pick the vehicle once and it's filed.</span></div>
      ${waiting.map(i => html`<div class="q-row">
        <${Icon} name="inbox" />
        <div class="q-main"><div class="q-title">${i.fileName}</div>
          <div class="q-sub">${fmtDateTime(i.receivedAt)} · ${i.source === 'bridge' ? 'from shop PC' : i.source === 'share' ? 'shared from scan tool' : 'uploaded'}${i.parsed?.vin ? ' · VIN ' + i.parsed.vin : ''}${i.parsed?.codes?.length ? ' · ' + i.parsed.codes.map(c => c.code).join(', ') : ''}</div>
          ${i.status === 'error' && html`<div class="small" style="color:var(--bad)">${i.error}</div>`}
          ${i.status === 'new' && html`<div class="small muted">Reading…</div>`}
        </div>
        ${i.status !== 'new' && html`<div class="q-actions">
          <select class="q-tech" value=${pick[i.id] || ''} onChange=${e => setPick({ ...pick, [i.id]: e.target.value })}><option value="">Pick vehicle…</option>${vehicles.map(({ x, label }) => html`<option value=${x.id}>${label}</option>`)}</select>
          <button class="btn btn-sm btn-primary" disabled=${!pick[i.id]} onClick=${() => fileInboxItem(i, pick[i.id])}>File it</button>
          <button class="icon-btn" aria-label="Discard this report" onClick=${() => confirm('Discard this report?') && update('scanInbox', i.id, { status: 'discarded', dataUrl: null })}><${Icon} name="trash" size=${16} /></button>
        </div>`}
      </div>`)}</section>`}
    <section class="q-group"><div class="q-group-head"><h2>Filed <span class="muted">${filed.length}</span></h2></div>
      ${filed.length ? filed.map(i => {
        const v = get('vehicles', i.vehicleId), ro = i.roId && get('ros', i.roId);
        return html`<a class="q-row" style="color:inherit" href=${ro ? '#/orders/' + ro.id : '#/customers/' + (v?.customerId || '')}>
          <span class="state state-ok">Filed</span>
          <div class="q-main"><div class="q-title">${vehicleLabel(v)}</div>
            <div class="q-sub">${ro ? 'RO #' + ro.number : 'Vehicle history (no open RO)'} · ${(i.codes || []).join(', ') || 'no codes'} · ${fmtDateTime(i.receivedAt)}</div></div>
        </a>`;
      }) : html`<div class="empty">Nothing yet. Set up automatic import in Settings → Scan tools.</div>`}
    </section>`;
}

// Settings → Scan tools: how reports get into BayBoard without email.
export function ScanSettings() {
  useDB();
  const c = cloud();
  const [key, setKey] = useState(c?.membership.inboxKey || '');
  const cfg = cloudConfig();
  const cmd = c && `powershell -ExecutionPolicy Bypass -File scan-bridge.ps1 -SupabaseUrl "${cfg?.url}" -AnonKey "${(cfg?.key || '').slice(0, 12)}…" -InboxKey "${key}" -Folder "C:\\ScanReports"`;
  return html`
    <div class="card">
      <h2>Automatic scan import</h2>
      <p class="small muted">Reports go straight into the Scan inbox and are filed onto the vehicle's open RO by VIN. Nobody has to email or download anything.</p>
      <h3 style="margin-top:14px">1. Shop PC "drop folder" (Autel and Matco)</h3>
      <p class="small" style="margin-top:0">Run the <strong>BayBoard Scan Bridge</strong> on the shop computer. Anything that lands in its folder is sent to BayBoard within a few seconds. Point your scan tools at that folder:</p>
      <ul class="small">
        <li><strong>Autel MaxiSys / MaxiCOM:</strong> install Autel's PC printer software on the shop PC and set it to save reports to the drop folder, then tap <em>Print</em> on the tablet.</li>
        <li><strong>Matco Maximus:</strong> save the report to the shared drop folder over the shop network, or copy it over USB.</li>
      </ul>
      ${c ? html`<${Field} label="Shop scan key (keep private)"><div class="row" style="flex-wrap:nowrap"><input readOnly value=${key} />
          ${c.membership.role === 'manager' && html`<button class="btn" onClick=${async () => setKey(await c.backend.rpc('new_inbox_key', {}))}>New key</button>`}</div><//>
        <p class="small muted">Start the bridge on the shop PC with (full command is in SETUP.md):</p><pre class="code">${cmd}</pre>`
        : html`<div class="note">The Scan Bridge needs the cloud connection (Settings → Cloud & backup).</div>`}
      <h3 style="margin-top:14px">2. Share straight from an Android scan tablet</h3>
      <p class="small" style="margin-top:0">Autel and Matco tablets run Android. Open BayBoard in Chrome on the tablet and choose <em>Install app</em>. After that, a report's <em>Share</em> menu lists <strong>BayBoard</strong>, and sharing to it drops the report into the inbox. (This works only on Android, not iPhone or iPad.)</p>
      <h3 style="margin-top:14px">3. Any computer or iPad</h3>
      <p class="small" style="margin-top:0">On the <a href="#/scans">Scan inbox</a>, use <em>Add report files</em> to drop in one or more reports at once.</p>
    </div>`;
}
