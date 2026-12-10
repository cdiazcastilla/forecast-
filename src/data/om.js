// Acceso tolerante a Open-Meteo (y otros servicios de datos).
// · Si el servicio pide esperar («Minutely API request limit exceeded»), espera y reintenta solo.
// · Un corte de red pasajero se reintenta una vez.
// · Peticiones idénticas en curso se comparten (no se piden dos veces a la vez).
// · Caché persistente en el navegador para datos que casi no cambian.

let onWait = null;
/** Registra quién avisa al usuario mientras se espera (hilo principal o worker). */
export const setWaitHandler = (fn) => { onWait = fn; };

export class LimitError extends Error {
  constructor(kind) {
    super('Hay demasiadas consultas en este momento. Intenta de nuevo más tarde.');
    this.kind = kind; this.status = 429;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const inflight = new Map();

async function once(url, signal) {
  const res = await fetch(url, { signal });
  let body = null;
  try { body = await res.json(); } catch { /* sin cuerpo */ }
  if (!res.ok || (body && body.error)) {
    const reason = (body && (body.reason || body.detail)) || `HTTP ${res.status}`;
    const err = new Error(typeof reason === 'string' ? reason : `HTTP ${res.status}`);
    err.status = res.status;
    err.limit = res.status === 429 || /limit exceeded/i.test(err.message)
      ? (/minute|minutely/i.test(err.message) ? 'minute' : /hour/i.test(err.message) ? 'hour' : /dai|day/i.test(err.message) ? 'day' : 'minute')
      : null;
    throw err;
  }
  return body;
}

async function withRetry(url, signal) {
  let netTries = 0, waits = 0;
  for (;;) {
    try {
      return await once(url, signal);
    } catch (e) {
      if (signal?.aborted) throw e;
      if (e.limit === 'minute' && waits < 3) {
        waits++;
        const ms = 62000 + Math.random() * 6000;
        onWait?.(ms);
        await sleep(ms);
        continue;
      }
      if (e.limit) throw new LimitError(e.limit);
      if (!e.status && netTries < 1) { netTries++; await sleep(2500); continue; } // corte de red
      throw e;
    }
  }
}

/** GET de JSON con reintentos; comparte la petición si ya hay una igual en curso. */
export function omFetch(url, { signal } = {}) {
  if (signal) return withRetry(url, signal);
  if (inflight.has(url)) return inflight.get(url);
  const p = withRetry(url).finally(() => inflight.delete(url));
  inflight.set(url, p);
  return p;
}

// ---------- caché persistente (localStorage) ----------
const hasLS = (() => { try { return typeof localStorage !== 'undefined'; } catch { return false; } })();
export function lsGet(key, ttlMs) {
  if (!hasLS) return null;
  try { const v = JSON.parse(localStorage.getItem(key)); if (v && Date.now() - v.t < ttlMs) return v.d; } catch { /* nada */ }
  return null;
}
export function lsSet(key, d) {
  if (!hasLS) return;
  try { localStorage.setItem(key, JSON.stringify({ t: Date.now(), d })); } catch { /* lleno */ }
}
