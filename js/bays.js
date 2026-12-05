// Bays: which car is in which bay, which bays are down, and auto-assigning a bay
// when a tech claims a job.
import { all, get, update, settings, saveSettings } from './db.js';

// A car occupies its bay while the RO is being worked on (not once it's ready for pickup).
const IN_BAY = ['estimate', 'waiting_approval', 'approved', 'in_progress', 'waiting_parts'];

export const bayIds = () => Array.from({ length: Math.max(0, Number(settings().bays) || 0) }, (_, i) => String(i + 1));
export const bayInfo = id => (settings().bayInfo || {})[id] || {};
export const isDown = id => !!bayInfo(id).down;
export const bayCar = id => all('ros').find(r => r.bay === id && IN_BAY.includes(r.status));
export const isFree = id => !isDown(id) && !bayCar(id);

export function setBayDown(id, down, note = '') {
  const info = { ...(settings().bayInfo || {}) };
  info[id] = down ? { down: true, note, since: new Date().toISOString() } : {};
  saveSettings({ bayInfo: info });
}

// The tech's own bay if it's free, otherwise the first free bay.
export function openBayFor(techId) {
  const home = settings().staff.find(p => p.id === techId)?.bay;
  if (home && isFree(home)) return home;
  return bayIds().find(isFree) || '';
}

// Tech takes a job: the job (and the RO, if nobody has it yet) goes to them, and the
// car goes into their open bay if it isn't in one already.
export function claimJob(roId, jobId, techId) {
  const ro = get('ros', roId);
  if (!ro || !techId) return;
  const bay = ro.bay && !isDown(ro.bay) ? ro.bay : openBayFor(techId);
  update('ros', roId, cur => ({
    jobs: cur.jobs.map(j => j.id === jobId ? { ...j, techId } : j),
    techId: cur.techId || techId,
    bay: bay || cur.bay || '',
  }));
  return bay;
}

// Options for a bay dropdown (down bays are shown but can't be picked).
export function bayOptions() {
  return bayIds().map(id => {
    const car = bayCar(id);
    return { id, down: isDown(id), label: 'Bay ' + id + (isDown(id) ? ' (down)' : car ? ' (in use)' : '') };
  });
}
