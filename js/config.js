// Cloud connection. Fill these in from Supabase → Project Settings → API
// ("Project URL" and the "anon public" key). The anon key is meant to be public:
// the database's access rules (supabase/schema.sql) are what protect the data.
// Leave blank to run in single-device mode.
export const SUPABASE_URL = 'https://fmqcreluhhubyjxofozh.supabase.co';
export const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZtcWNyZWx1aGh1YnlqeG9mb3poIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY0MTE3MDMsImV4cCI6MjExMTk4NzcwM30.hftdCsnL2IPpXqiaGdNPO8jmQwRKrK4ak3j6KKrp5pM';

// A connection typed into Settings on this device overrides the values above
// (handy for testing before the site is published).
export function cloudConfig() {
  try {
    const o = JSON.parse(localStorage.getItem('bayboard.cloud') || 'null');
    if (o && o.url) return o;
  } catch {}
  return SUPABASE_URL ? { url: SUPABASE_URL, key: SUPABASE_ANON_KEY } : null;
}
export function saveCloudConfig(cfg) {
  if (cfg) localStorage.setItem('bayboard.cloud', JSON.stringify(cfg));
  else localStorage.removeItem('bayboard.cloud');
}
