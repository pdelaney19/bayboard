// Vehicle data from the free NHTSA vPIC database (every make/model sold in the US).
// https://vpic.nhtsa.dot.gov/api/
const API = 'https://vpic.nhtsa.dot.gov/api/vehicles';

export const COMMON_MAKES = ['Acura', 'Alfa Romeo', 'Audi', 'BMW', 'Buick', 'Cadillac', 'Chevrolet', 'Chrysler', 'Dodge', 'Fiat', 'Ford', 'Genesis', 'GMC', 'Honda', 'Hyundai', 'Infiniti', 'Jaguar', 'Jeep', 'Kia', 'Land Rover', 'Lexus', 'Lincoln', 'Mazda', 'Mercedes-Benz', 'Mini', 'Mitsubishi', 'Nissan', 'Pontiac', 'Porsche', 'Ram', 'Saturn', 'Scion', 'Subaru', 'Tesla', 'Toyota', 'Volkswagen', 'Volvo'];

const mem = new Map();
function cacheGet(key) {
  if (mem.has(key)) return mem.get(key);
  try { const v = localStorage.getItem('vpic:' + key); if (v) { const p = JSON.parse(v); mem.set(key, p); return p; } } catch {}
  return null;
}
function cacheSet(key, val) {
  mem.set(key, val);
  try { localStorage.setItem('vpic:' + key, JSON.stringify(val)); } catch {}
}

async function getJSON(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error('Vehicle database error ' + r.status);
  return r.json();
}

const titleCase = s => s.toLowerCase().replace(/(^|[\s-])\w/g, m => m.toUpperCase());

export const years = () => {
  const out = [];
  for (let y = new Date().getFullYear() + 1; y >= 1981; y--) out.push(y);
  return out;
};

// All passenger car, truck and SUV/van makes.
export async function getMakes() {
  const cached = cacheGet('makes');
  if (cached) return cached;
  try {
    const types = ['car', 'truck', 'multipurpose passenger vehicle (mpv)'];
    const results = await Promise.all(types.map(t => getJSON(`${API}/GetMakesForVehicleType/${encodeURIComponent(t)}?format=json`)));
    const set = new Set(COMMON_MAKES);
    for (const r of results) for (const m of r.Results) set.add(titleCase(m.MakeName.trim()));
    const list = [...set].sort((a, b) => a.localeCompare(b));
    cacheSet('makes', list);
    return list;
  } catch (e) {
    console.warn('Using offline make list', e);
    return COMMON_MAKES;
  }
}

export async function getModels(make, year) {
  if (!make) return [];
  const key = `models:${make}:${year || 'any'}`;
  const cached = cacheGet(key);
  if (cached) return cached;
  const url = year
    ? `${API}/GetModelsForMakeYear/make/${encodeURIComponent(make)}/modelyear/${year}?format=json`
    : `${API}/GetModelsForMake/${encodeURIComponent(make)}?format=json`;
  const data = await getJSON(url);
  const list = [...new Set(data.Results.map(m => m.Model_Name.trim()))].sort((a, b) => a.localeCompare(b));
  cacheSet(key, list);
  return list;
}

export async function decodeVin(vin) {
  vin = (vin || '').trim().toUpperCase();
  if (vin.length !== 17) throw new Error('A VIN is 17 characters');
  const data = await getJSON(`${API}/DecodeVinValuesExtended/${vin}?format=json`);
  const r = data.Results[0] || {};
  if (!r.Make) throw new Error('VIN not recognized');
  const engine = [
    r.DisplacementL ? Number(r.DisplacementL).toFixed(1) + 'L' : '',
    r.EngineCylinders ? (r.EngineConfiguration?.startsWith('V') ? 'V' : 'I') + r.EngineCylinders : '',
    r.FuelTypePrimary && r.FuelTypePrimary !== 'Gasoline' ? r.FuelTypePrimary : '',
  ].filter(Boolean).join(' ');
  return {
    vin,
    year: r.ModelYear,
    make: titleCase(r.Make),
    model: r.Model,
    trim: [r.Trim, r.Series].filter(Boolean).join(' '),
    engine,
    drive: r.DriveType || '',
    body: r.BodyClass || '',
  };
}
