import { all, put, putMany, uid, get, nextNumber, settings } from './db.js';
import { addMonths, localIso } from './util.js';

// Starter labor guide: typical hours for an average passenger vehicle.
// These are editable shop defaults, NOT licensed OEM/MOTOR times. The shop sets
// vehicle-specific times as it goes, and they are remembered per make/model.
const LABOR = {
  'Maintenance': [
    ['Oil & filter change', 0.5], ['Tire rotation', 0.4], ['Rotate & balance (4)', 0.8], ['4-wheel alignment', 1.0],
    ['Engine air filter', 0.2], ['Cabin air filter', 0.3], ['Wiper blades', 0.2], ['Battery replacement', 0.5],
    ['Coolant flush', 1.0], ['Brake fluid flush', 0.8], ['Transmission fluid service', 1.0], ['Power steering flush', 0.8],
    ['Differential fluid service (each)', 0.6], ['Transfer case fluid service', 0.5], ['Fuel induction service', 0.8],
    ['Spark plugs – 4 cyl', 1.0], ['Spark plugs – V6', 2.0], ['Spark plugs – V8', 1.8],
  ],
  'Brakes': [
    ['Front brake pads', 1.0], ['Front pads & rotors', 1.5], ['Rear pads & rotors', 1.5], ['Rear drum brake shoes', 1.8],
    ['Brake caliper (one)', 0.8], ['Brake hose (one)', 0.7], ['Master cylinder', 1.2], ['ABS wheel speed sensor', 0.6],
  ],
  'Steering & Suspension': [
    ['Front struts (pair)', 2.5], ['Rear shocks (pair)', 1.0], ['Outer tie rod end (one)', 0.8], ['Inner tie rod (one)', 1.2],
    ['Lower control arm (one)', 1.2], ['Lower ball joint (one)', 1.5], ['Sway bar links (pair)', 0.6],
    ['Front wheel hub/bearing (one)', 1.3], ['Front CV axle (one)', 1.3], ['Rack and pinion', 3.5],
  ],
  'Engine': [
    ['Serpentine belt', 0.5], ['Belt tensioner', 0.7], ['Timing belt & water pump – 4 cyl', 4.0], ['Water pump (external)', 2.0],
    ['Thermostat', 1.0], ['Radiator', 2.0], ['Radiator hose (one)', 0.8], ['Valve cover gasket – 4 cyl', 1.2],
    ['Oil pan gasket', 2.5], ['Ignition coil (one)', 0.4], ['Engine mount (one)', 1.5], ['PCV valve', 0.4],
    ['Oil pressure sensor', 0.6], ['Intake manifold gasket', 3.0],
  ],
  'Electrical': [
    ['Alternator', 1.5], ['Starter', 1.5], ['Headlight bulb', 0.3], ['Headlamp assembly', 1.0], ['Blower motor', 1.0],
    ['Blower motor resistor', 0.5], ['Window regulator/motor', 1.5], ['Door lock actuator', 1.3],
  ],
  'Fuel & Emissions': [
    ['Fuel pump (in tank)', 2.5], ['O2 sensor – upstream', 0.6], ['O2 sensor – downstream', 0.6], ['Catalytic converter', 1.5],
    ['EGR valve', 1.0], ['EVAP purge valve', 0.5], ['MAF sensor', 0.3], ['Throttle body cleaning', 0.6],
  ],
  'Heating & A/C': [
    ['A/C performance check', 0.5], ['A/C evacuate & recharge', 1.0], ['A/C compressor', 3.0], ['A/C condenser', 2.0], ['Heater core', 6.0],
  ],
  'Diagnostics': [
    ['Check engine light diagnosis', 1.0], ['Electrical diagnosis', 1.0], ['Noise/vibration diagnosis', 1.0],
    ['Parasitic draw diagnosis', 1.0], ['A/C diagnosis', 1.0], ['Pre-purchase inspection', 1.0], ['Courtesy inspection', 0.3],
  ],
  'Exhaust': [['Muffler', 1.0], ['Exhaust leak repair', 1.0]],
  'Drivetrain': [['Clutch kit – FWD', 6.0], ['U-joint (one)', 1.0], ['Rear main seal', 6.0]],
  'Tires': [['Mount & balance (4 tires)', 1.0], ['Flat repair', 0.5], ['TPMS sensor (one)', 0.5]],
};

export function seedLaborGuide() {
  if (all('laborOps').length) return;
  const rows = [];
  const now = new Date().toISOString();
  for (const [category, ops] of Object.entries(LABOR)) {
    for (const [name, hours] of ops) rows.push({ id: uid(), category, name, hours, overrides: [], createdAt: now, updatedAt: now });
  }
  putMany('laborOps', rows);
}

export const INSPECTION_TEMPLATE = {
  'Under hood': ['Engine oil level/condition', 'Coolant level/condition', 'Brake fluid', 'Power steering fluid', 'Transmission fluid', 'Washer fluid', 'Battery & terminals', 'Drive belt(s)', 'Hoses', 'Engine air filter', 'Cabin air filter'],
  'Brakes': ['Front pads', 'Rear pads/shoes', 'Front rotors', 'Rear rotors/drums', 'Brake lines & hoses', 'Parking brake'],
  'Tires & wheels': ['Left front tire', 'Right front tire', 'Left rear tire', 'Right rear tire', 'Spare tire', 'Tire pressures / TPMS'],
  'Steering & suspension': ['Front struts/shocks', 'Rear struts/shocks', 'Tie rods', 'Ball joints', 'Control arm bushings', 'Sway bar links', 'CV axles/boots', 'Wheel bearings'],
  'Under vehicle': ['Engine oil leaks', 'Transmission leaks', 'Exhaust system', 'Fuel lines', 'Differential/transfer case'],
  'Exterior & lights': ['Headlights', 'Tail/brake lights', 'Turn signals', 'Wiper blades', 'Windshield', 'Horn'],
};

export function newInspectionItems() {
  const items = [];
  for (const [section, names] of Object.entries(INSPECTION_TEMPLATE)) {
    for (const name of names) items.push({ id: uid(), section, name, status: '', notes: '', photoIds: [], measurement: '' });
  }
  return items;
}

// Demo data so the shop can click around before entering real customers.
export function seedDemo() {
  const s = settings();
  const rate = s.laborRate;
  const ops = all('laborOps');
  const op = n => ops.find(o => o.name === n) || { name: n, hours: 1 };
  const job = (n, parts = [], approval = 'approved', techId = 't1') => ({
    id: uid(), name: op(n).name, laborOpId: op(n).id, hours: op(n).hours, rate, techId, approval,
    parts: parts.map(([name, partNumber, brand, supplier, cost, qty = 1]) => ({ id: uid(), name, partNumber, brand, supplier, cost, price: Math.round(cost * (1 + s.partsMarkup / 100) * 100) / 100, qty })),
    notes: '', timeLogs: [], warrantyMonths: s.warrantyMonths, warrantyMiles: s.warrantyMiles,
  });

  const c1 = put('customers', { firstName: 'Maria', lastName: 'Gonzalez', phone: '(555) 201-4410', email: 'maria@example.com', address: '120 Oak St', notes: 'Prefers text messages', source: 'Google' });
  const c2 = put('customers', { firstName: 'James', lastName: 'Carter', phone: '(555) 388-1290', email: 'jcarter@example.com', address: '45 Pine Ave', notes: '', source: 'Referral' });
  const c3 = put('customers', { firstName: 'Lena', lastName: 'Park', phone: '(555) 914-7702', email: '', address: '', notes: 'Fleet – Park Landscaping', company: 'Park Landscaping', source: 'Drive-by' });

  const v1 = put('vehicles', { customerId: c1.id, year: '2017', make: 'Honda', model: 'Accord', trim: 'EX', engine: '2.4L I4', vin: '', plate: 'KTR-4421', mileage: 98450, color: 'Silver' });
  const v2 = put('vehicles', { customerId: c2.id, year: '2014', make: 'Ford', model: 'F-150', trim: 'XLT', engine: '5.0L V8', vin: '', plate: 'JCF-150', mileage: 141200, color: 'Blue' });
  const v3 = put('vehicles', { customerId: c3.id, year: '2019', make: 'Toyota', model: 'Tacoma', trim: 'SR5', engine: '3.5L V6', vin: '', plate: 'PRK-019', mileage: 76310, color: 'White' });
  const v4 = put('vehicles', { customerId: c1.id, year: '2012', make: 'Toyota', model: 'Camry', trim: 'LE', engine: '2.5L I4', vin: '', plate: 'MGZ-112', mileage: 160220, color: 'Black' });

  const ro = (customer, vehicle, status, jobs, extra = {}) => put('ros', {
    number: nextNumber('ro', 1001), customerId: customer.id, vehicleId: vehicle.id, status, jobs,
    mileageIn: vehicle.mileage, concern: '', bay: '', techId: '', fees: [], discount: 0, payments: [], ...extra,
  });

  ro(c1, v1, 'in_progress', [
    job('Front pads & rotors', [['Front brake pads – ceramic', 'D1089', 'Wagner', "O'Reilly (First Call)", 42.99], ['Front rotor', '31495', 'Brembo', "O'Reilly (First Call)", 58.5, 2]]),
    job('Brake fluid flush', [['DOT 3 brake fluid', 'BF-32', 'Prestone', 'NAPA (PROLink)', 9.99]]),
  ], { bay: '1', techId: 't1', concern: 'Grinding noise when braking', promisedAt: new Date(Date.now() + 4 * 3600000).toISOString() });

  ro(c2, v2, 'waiting_approval', [
    job('Check engine light diagnosis', [], 'approved', 't2'),
    job('Ignition coil (one)', [['Ignition coil', 'DG-511', 'Motorcraft', 'Dealer parts dept.', 64.0]], 'pending', 't2'),
    job('Spark plugs – V8', [['Spark plug', 'SP-546', 'Motorcraft', 'Dealer parts dept.', 8.5, 8]], 'pending', 't2'),
  ], { bay: '2', techId: 't2', concern: 'Check engine light, runs rough at idle' });

  const ro3 = ro(c3, v3, 'waiting_parts', [
    job('Front wheel hub/bearing (one)', [['Hub bearing assembly', '513281', 'Timken', 'Worldpac speedDIAL', 118.0]], 'approved', 't3'),
  ], { bay: '3', techId: 't3', concern: 'Humming noise at highway speed' });
  const eta = new Date(); eta.setHours(15, 30, 0, 0);
  put('ros', { ...ro3, jobs: ro3.jobs.map(j => ({ ...j, parts: j.parts.map(p => ({ ...p, status: 'ordered', orderedAt: new Date().toISOString(), eta: localIso(eta) })) })) });

  // Appointments this week
  const at = (days, h, m = 0) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(h, m, 0, 0); return localIso(d); };
  put('appointments', { customerId: c2.id, vehicleId: v2.id, start: at(1, 8), duration: 60, reason: 'Oil change + tire rotation', techId: 't1', status: 'confirmed', notes: '', dropOff: false });
  put('appointments', { customerId: c1.id, vehicleId: v4.id, start: at(2, 9, 30), duration: 120, reason: 'A/C blowing warm', techId: 't2', status: 'scheduled', notes: 'Customer will drop off', dropOff: true });
  put('appointments', { customerId: c3.id, vehicleId: v3.id, start: at(0, 16), duration: 30, reason: 'Check tire pressure light', techId: '', status: 'scheduled', notes: '', dropOff: false });

  // A few account prices on file (normally imported from the store's price list or learned from quotes)
  const pb = [
    ["O'Reilly (First Call)", 'D1089', 'Wagner', 'Front brake pads – ceramic', 42.99],
    ['AutoZone Pro', 'D1089', 'Duralast', 'Front brake pads – ceramic', 39.49],
    ['NAPA (PROLink)', 'D1089', 'NAPA Adaptive One', 'Front brake pads – ceramic', 44.10],
    ["O'Reilly (First Call)", '31495', 'Brembo', 'Front rotor', 58.5],
    ['Worldpac speedDIAL', '513281', 'Timken', 'Hub bearing assembly', 118.0],
    ['AutoZone Pro', '13990', 'Denso', 'Alternator – remanufactured', 189.0],
  ];
  for (const [supplier, partNumber, brand, name, cost] of pb) put('priceBook', { supplier, partNumber, brand, name, cost, source: 'demo' });

  const paidDate = new Date(Date.now() - 200 * 86400000).toISOString();
  const old = ro(c1, v4, 'paid', [
    job('Alternator', [['Alternator – remanufactured', '13990', 'Denso', 'AutoZone Pro', 189.0]], 'approved', 't1'),
  ], { concern: 'Battery light on', invoicedAt: paidDate });
  put('ros', { ...old, createdAt: paidDate, payments: [{ id: uid(), amount: 520, method: 'Card', date: paidDate }] });
  put('warranties', {
    customerId: c1.id, vehicleId: v4.id, roId: old.id, jobName: 'Alternator', provider: 'shop', coverage: 'Parts & labor',
    partInfo: 'Denso 13990', startDate: paidDate, startMileage: 156000, months: 24, miles: 24000, notes: '', claims: [],
  });
  put('warranties', {
    customerId: c2.id, vehicleId: v2.id, roId: '', jobName: 'Powertrain – extended service contract', provider: 'third_party',
    coverage: 'Engine, transmission, drive axles', providerName: 'CarShield', policyNumber: 'CS-88231', startDate: addMonths(new Date().toISOString(), -30), startMileage: 118000, months: 36, miles: 36000, notes: 'Call provider for authorization before repairs', claims: [],
  });

  const followUp = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  put('leads', { name: 'Derek Hughes', phone: '(555) 777-0199', email: '', source: 'Google', vehicleDesc: '2016 Chevrolet Malibu', interest: 'Quote for timing chain / rattle on startup', status: 'new', followUp, notes: '', estimate: 0 });
  put('leads', { name: 'Priya Shah', phone: '(555) 410-2231', email: 'priya@example.com', source: 'Website form', vehicleDesc: '2020 Subaru Outback', interest: '60k service', status: 'quoted', followUp: new Date(Date.now() - 86400000).toISOString().slice(0, 10), notes: 'Quoted $689', estimate: 689 });
  put('leads', { name: 'Tom Ruiz', phone: '(555) 302-8812', email: '', source: 'Facebook', vehicleDesc: '2011 Jeep Wrangler', interest: 'Death wobble', status: 'contacted', followUp, notes: 'Wants Saturday appointment', estimate: 0 });
}
