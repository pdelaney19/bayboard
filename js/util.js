import { get, all, settings } from './db.js';

export const money = n => (Number(n) || 0).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
export const num = v => { const n = parseFloat(v); return isNaN(n) ? 0 : n; };
export const round2 = n => Math.round(n * 100) / 100;

export const fmtDate = d => d ? new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '';
export const fmtDateTime = d => d ? new Date(d).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
// Local date/time strings (what <input type="date|datetime-local"> use), not UTC.
const pad = n => String(n).padStart(2, '0');
export const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const localIso = (d = new Date()) => `${localDate(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
export const today = () => localDate();
export const fmtTime = d => d ? new Date(d).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : '';
export const sameDay = (a, b) => localDate(new Date(a)) === localDate(new Date(b));
export const addMonths = (iso, m) => { const d = new Date(iso); d.setMonth(d.getMonth() + Number(m || 0)); return d.toISOString(); };
export const daysBetween = (a, b) => Math.round((new Date(b) - new Date(a)) / 86400000);

export const go = path => { location.hash = path; };

export const customerName = c => c ? [c.firstName, c.lastName].filter(Boolean).join(' ') || c.company || 'Unnamed customer' : 'Unknown customer';
export const vehicleLabel = v => v ? [v.year, v.make, v.model, v.trim].filter(Boolean).join(' ') || 'Vehicle' : 'No vehicle';
export const staffName = id => (settings().staff.find(s => s.id === id) || {}).name || '';
export const phoneLink = p => p ? 'tel:' + p.replace(/[^\d+]/g, '') : null;

export const RO_STATUSES = [
  { id: 'estimate', label: 'Estimate', color: 'slate' },
  { id: 'waiting_approval', label: 'Waiting approval', color: 'amber' },
  { id: 'approved', label: 'Approved', color: 'blue' },
  { id: 'in_progress', label: 'In progress', color: 'indigo' },
  { id: 'waiting_parts', label: 'Waiting parts', color: 'orange' },
  { id: 'ready', label: 'Ready for pickup', color: 'green' },
  { id: 'invoiced', label: 'Invoiced', color: 'teal' },
  { id: 'paid', label: 'Paid / closed', color: 'gray' },
];
export const statusInfo = id => RO_STATUSES.find(s => s.id === id) || RO_STATUSES[0];
export const OPEN_STATUSES = ['estimate', 'waiting_approval', 'approved', 'in_progress', 'waiting_parts', 'ready'];

export function partPrice(cost) {
  return round2(num(cost) * (1 + num(settings().partsMarkup) / 100));
}

export function jobTotals(job) {
  const labor = round2(num(job.hours) * num(job.rate));
  const parts = round2((job.parts || []).reduce((s, p) => s + num(p.price) * num(p.qty || 1), 0));
  const partsCost = round2((job.parts || []).reduce((s, p) => s + num(p.cost) * num(p.qty || 1), 0));
  return { labor, parts, partsCost, total: round2(labor + parts) };
}

// RO totals: declined jobs are excluded.
export function roTotals(ro, s = settings()) {
  const jobs = (ro.jobs || []).filter(j => j.approval !== 'declined');
  let labor = 0, parts = 0, partsCost = 0, hours = 0;
  for (const j of jobs) {
    const t = jobTotals(j);
    labor += t.labor; parts += t.parts; partsCost += t.partsCost; hours += num(j.hours);
  }
  const fees = (ro.fees || []).reduce((a, f) => a + num(f.amount), 0);
  const supplies = ro.noSupplies ? 0 : Math.min(round2(labor * num(s.shopSuppliesPct) / 100), num(s.shopSuppliesMax) || Infinity);
  const discount = num(ro.discount);
  const taxable = parts + supplies + (s.taxLabor ? labor : 0);
  const tax = ro.taxExempt ? 0 : round2(Math.max(0, taxable - discount) * num(s.taxRate) / 100);
  const total = round2(labor + parts + fees + supplies - discount + tax);
  const paid = round2((ro.payments || []).reduce((a, p) => a + num(p.amount), 0));
  return {
    labor: round2(labor), parts: round2(parts), partsCost: round2(partsCost), hours: round2(hours),
    fees: round2(fees), supplies, discount, tax, total, paid, balance: round2(total - paid),
    grossProfit: round2(labor + parts - partsCost),
  };
}

export function clockedHours(job) {
  return round2((job.timeLogs || []).reduce((s, l) => s + ((l.end ? new Date(l.end) : new Date()) - new Date(l.start)) / 3600000, 0));
}

export function warrantyStatus(w) {
  const v = get('vehicles', w.vehicleId);
  const expires = addMonths(w.startDate, w.months);
  const mileLimit = num(w.startMileage) + num(w.miles);
  const curMiles = v ? num(v.mileage) : 0;
  const daysLeft = daysBetween(new Date(), expires);
  const milesLeft = w.miles ? mileLimit - curMiles : Infinity;
  let status = 'active';
  if (w.voided) status = 'void';
  else if (daysLeft < 0 || (w.miles && curMiles && milesLeft < 0)) status = 'expired';
  else if (daysLeft <= 60 || (w.miles && curMiles && milesLeft <= 2000)) status = 'expiring';
  return { status, expires, mileLimit: w.miles ? mileLimit : null, daysLeft, milesLeft };
}

export const activeWarrantiesForVehicle = vehicleId =>
  all('warranties').filter(w => w.vehicleId === vehicleId && ['active', 'expiring'].includes(warrantyStatus(w).status));

// Resize a photo from the camera so it stores small but stays readable.
export function resizeImage(file, max = 1600, quality = 0.75) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = () => {
      const img = new Image();
      img.onerror = reject;
      img.onload = () => {
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * scale);
        c.height = Math.round(img.height * scale);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

export function download(filename, text, type = 'application/json') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}

export function supplierSearchUrl(sup, q) {
  if (sup.search) return sup.search.replace('{q}', encodeURIComponent(q));
  return sup.url || null;
}

// "2 yr / 24,000 mi", "3 mo / unlimited mi", "None"
export function warrantyText(w) {
  const m = Number(w?.months) || 0, mi = Number(w?.miles) || 0;
  if (!m) return 'None';
  const len = m % 12 === 0 ? (m / 12) + ' yr' : m + ' mo';
  return len + ' / ' + (mi ? mi.toLocaleString() + ' mi' : 'unlimited mi');
}
