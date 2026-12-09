// Cuentas de usuario y "Mis lugares" (Supabase).
// Sin configuración de Supabase la app funciona igual y guarda los lugares en este navegador.
const URL_ = import.meta.env.VITE_SUPABASE_URL;
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;
export const AUTH_ENABLED = Boolean(URL_ && KEY);
export const GOOGLE_ENABLED = import.meta.env.VITE_AUTH_GOOGLE === '1';

const LOCAL_KEY = 'deepr.places.v1';
let sb = null;
let user = null;
const listeners = new Set();

async function client() {
  if (!AUTH_ENABLED) return null;
  if (!sb) {
    const { createClient } = await import('@supabase/supabase-js');
    sb = createClient(URL_, KEY, { auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
  }
  return sb;
}

export function currentUser() { return user; }
export function onAuthChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
const emit = () => listeners.forEach((fn) => fn(user));

export async function initAuth() {
  const c = await client();
  if (!c) { emit(); return null; }
  const { data } = await c.auth.getSession();
  user = data.session?.user ?? null;
  // limpia ?code= de la URL tras volver del enlace mágico u OAuth
  if (new URLSearchParams(location.search).has('code')) history.replaceState(null, '', location.pathname + location.hash);
  c.auth.onAuthStateChange((event, session) => {
    const prev = user?.id;
    user = session?.user ?? null;
    if (user && user.id !== prev) migrateLocalPlaces().finally(emit);
    else if (!user && prev) emit();
  });
  if (user) await migrateLocalPlaces();
  emit();
  return user;
}

const redirectTo = () => location.origin + location.pathname;

export async function signInWithEmail(email) {
  const c = await client();
  const { error } = await c.auth.signInWithOtp({ email, options: { emailRedirectTo: redirectTo() } });
  if (error) throw error;
}

export async function signInWithGoogle() {
  const c = await client();
  const { error } = await c.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: redirectTo() } });
  if (error) throw error;
}

export async function signOut() {
  const c = await client();
  await c?.auth.signOut();
  user = null;
  emit();
}

// ---------- Mis lugares ----------
const readLocal = () => { try { return JSON.parse(localStorage.getItem(LOCAL_KEY)) || []; } catch { return []; } };
const writeLocal = (arr) => localStorage.setItem(LOCAL_KEY, JSON.stringify(arr));
const same = (a, b) => Math.abs(a.lat - b.lat) < 1e-3 && Math.abs(a.lng - b.lng) < 1e-3;

export async function listPlaces() {
  if (!user) return readLocal();
  const { data, error } = await sb.from('places').select('id,name,department,lat,lng,crops,notes').order('position').order('created_at');
  if (error) throw error;
  return data.map((p) => ({ ...p, dep: p.department || '' }));
}

export async function savePlace(p) {
  const row = { name: (p.name || 'Mi lugar').slice(0, 80), department: p.dep || null, lat: +p.lat.toFixed(5), lng: +p.lng.toFixed(5) };
  if (!user) {
    const arr = readLocal();
    if (arr.some((x) => same(x, row))) return;
    arr.push({ ...row, id: crypto.randomUUID(), dep: row.department || '' });
    writeLocal(arr);
    return;
  }
  const existing = await listPlaces();
  if (existing.some((x) => same(x, row))) return;
  const { error } = await sb.from('places').insert({ ...row, position: existing.length });
  if (error) throw error;
}

export async function deletePlace(id) {
  if (!user) { writeLocal(readLocal().filter((p) => p.id !== id)); return; }
  const { error } = await sb.from('places').delete().eq('id', id);
  if (error) throw error;
}

export async function findPlace(p) {
  const arr = await listPlaces();
  return arr.find((x) => same(x, p)) || null;
}

// Al iniciar sesión, los lugares guardados sin cuenta pasan a la cuenta.
let migrating = null;
function migrateLocalPlaces() {
  migrating = migrating || (async () => {
    const local = readLocal();
    if (!local.length || !user) return;
    try {
      for (const p of local) await savePlace(p);
      writeLocal([]);
    } catch (e) {
      console.warn('No se pudieron migrar los lugares locales', e);
    }
  })().finally(() => { migrating = null; });
  return migrating;
}
