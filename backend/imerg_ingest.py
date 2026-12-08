"""
Backend de Deepr Forecast: ingesta de lluvia satelital NASA GPM IMERG para Colombia.

Corre en GitHub Actions cada hora (ver .github/workflows/deploy.yml) y genera archivos
estáticos que se publican junto a la página en GitHub Pages:

  data/imerg/meta.json            metadatos (rejillas, fechas, unidades)
  data/imerg/cells/{i}_{j}.bin    serie HORARIA de IMERG Late (≈14 h de retraso, mejor calidad)
                                  en celdas de 0.25°, últimos ~100 días. Es la "verdad" con la
                                  que el navegador entrena el modelo de IA de cada ubicación.
  data/imerg/early_latest.bin     última media hora de IMERG Early (≈4 h de retraso), 0.1°
  data/imerg/early_24h.bin        lluvia acumulada en las últimas 24 h (IMERG Early), 0.1°

Formato binario: enteros uint16 little-endian, valor = mm × 10 (o mm/h × 10); 65535 = sin dato.

Credenciales: variables de entorno EARTHDATA_USERNAME / EARTHDATA_PASSWORD (o EARTHDATA_TOKEN),
guardadas como *secrets* del repositorio. Sin credenciales el script termina sin hacer nada.

El estado (series acumuladas) se guarda en STATE_DIR entre ejecuciones (actions/cache).
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np

# --- Dominio: Colombia (incluye San Andrés y fronteras) -------------------------------------
LAT_MIN, LAT_MAX = -4.5, 13.5
LON_MIN, LON_MAX = -82.0, -66.5

# Rejilla de entrenamiento 0.25° (alineada con ECMWF/ERA5)
H_RES = 0.25
H_NLAT = round((LAT_MAX - LAT_MIN) / H_RES)  # 72
H_NLON = round((LON_MAX - LON_MIN) / H_RES)  # 62
HIST_HOURS = 24 * 100

# Rejilla nativa IMERG 0.1° (centros en -179.95 … 179.95, -89.95 … 89.95)
I_RES = 0.1
I_LON0 = round((LON_MIN + 180) / I_RES)  # índice del primer centro dentro del dominio
I_LON1 = round((LON_MAX + 180) / I_RES)
I_LAT0 = round((LAT_MIN + 90) / I_RES)
I_LAT1 = round((LAT_MAX + 90) / I_RES)
I_NLON = I_LON1 - I_LON0  # 155
I_NLAT = I_LAT1 - I_LAT0  # 180

LATE = ("GPM_3IMERGHHL", "07")
EARLY = ("GPM_3IMERGHHE", "07")
MISSING = 65535
EPOCH = datetime(1970, 1, 1, tzinfo=timezone.utc)


def log(*a):
    print(time.strftime("%H:%M:%S"), *a, flush=True)


def halfhour_index(dt: datetime) -> int:
    """Número de medias horas desde 1970 (inicio del intervalo)."""
    return int((dt - EPOCH).total_seconds() // 1800)


def hh_to_dt(k: int) -> datetime:
    return EPOCH + timedelta(seconds=k * 1800)


# --- Lectura de un gránulo ------------------------------------------------------------------

def read_subset(fobj) -> np.ndarray:
    """Devuelve la tasa de lluvia (mm/h) en el dominio como array (lat, lon) float32, NaN = sin dato."""
    import h5py

    with h5py.File(fobj, "r") as h:
        g = h["Grid"]
        name = "precipitation" if "precipitation" in g else "precipitationCal"
        ds = g[name]
        lon = g["lon"][:] if "lon" in g else None
        lat = g["lat"][:] if "lat" in g else None
        # índices a partir de los ejes reales del archivo cuando existen
        if lon is not None and lat is not None:
            x0 = int(np.searchsorted(lon, LON_MIN + I_RES / 2 - 1e-6))
            y0 = int(np.searchsorted(lat, LAT_MIN + I_RES / 2 - 1e-6))
        else:
            x0, y0 = I_LON0, I_LAT0
        # V07: (time, lon, lat)
        if ds.ndim == 3:
            sub = ds[0, x0:x0 + I_NLON, y0:y0 + I_NLAT]
        else:
            sub = ds[x0:x0 + I_NLON, y0:y0 + I_NLAT]
    arr = np.asarray(sub, dtype=np.float32).T  # -> (lat, lon), lat ascendente
    arr[arr < 0] = np.nan
    return arr


_CELL_IDS = None


def to_hist_grid(a: np.ndarray) -> np.ndarray:
    """Promedia la rejilla 0.1° a celdas de 0.25° (media de los centros 0.1° dentro de cada celda)."""
    global _CELL_IDS
    if _CELL_IDS is None:
        lat_c = LAT_MIN + I_RES / 2 + np.arange(I_NLAT) * I_RES
        lon_c = LON_MIN + I_RES / 2 + np.arange(I_NLON) * I_RES
        iy = np.clip(((lat_c - LAT_MIN) / H_RES).astype(int), 0, H_NLAT - 1)
        ix = np.clip(((lon_c - LON_MIN) / H_RES).astype(int), 0, H_NLON - 1)
        _CELL_IDS = (iy[:, None] * H_NLON + ix[None, :]).ravel()
    v = a.ravel()
    ok = np.isfinite(v)
    n = H_NLAT * H_NLON
    sums = np.bincount(_CELL_IDS[ok], weights=v[ok], minlength=n)
    cnt = np.bincount(_CELL_IDS[ok], minlength=n)
    out = np.full(n, np.nan, dtype=np.float32)
    out[cnt > 0] = (sums[cnt > 0] / cnt[cnt > 0]).astype(np.float32)
    return out.reshape(H_NLAT, H_NLON)


# --- Estado persistente ---------------------------------------------------------------------

class State:
    def __init__(self, path: Path):
        self.path = path
        self.hist_t0 = None  # índice de media hora del primer slot (inicio de la ventana)
        self.hist = None     # (HIST_HOURS*2, H_NLAT, H_NLON) float32, tasa mm/h por media hora
        self.early = {}      # índice media hora -> (I_NLAT, I_NLON) float32

    def load(self):
        f = self.path / "state.npz"
        if not f.exists():
            return False
        z = np.load(f)
        self.hist_t0 = int(z["hist_t0"])
        self.hist = z["hist"]
        for k, a in zip(z["early_idx"], z["early"]):
            self.early[int(k)] = a
        log(f"estado cargado: ventana desde {hh_to_dt(self.hist_t0):%Y-%m-%d %H:%M}, "
            f"{int(np.isfinite(self.hist[:, 0, 0]).sum())} medias horas Late, {len(self.early)} Early")
        return True

    def save(self):
        self.path.mkdir(parents=True, exist_ok=True)
        keys = sorted(self.early)
        np.savez_compressed(
            self.path / "state.npz", hist_t0=self.hist_t0, hist=self.hist,
            early_idx=np.array(keys, dtype=np.int64),
            early=np.stack([self.early[k] for k in keys]) if keys else np.zeros((0, I_NLAT, I_NLON), np.float32),
        )

    def ensure_window(self, now_hh: int):
        """Ventana deslizante de HIST_HOURS horas que termina en la media hora actual."""
        n = HIST_HOURS * 2
        t0 = now_hh - n + 1
        if self.hist is None:
            self.hist_t0 = t0
            self.hist = np.full((n, H_NLAT, H_NLON), np.nan, dtype=np.float32)
            return
        shift = t0 - self.hist_t0
        if shift <= 0:
            return
        if shift >= n:
            self.hist[:] = np.nan
        else:
            self.hist[:-shift] = self.hist[shift:]
            self.hist[-shift:] = np.nan
        self.hist_t0 = t0

    def missing_late(self, upto_hh: int):
        filled = np.isfinite(self.hist).any(axis=(1, 2))
        return [self.hist_t0 + i for i in range(len(filled)) if not filled[i] and self.hist_t0 + i <= upto_hh]


# --- Acceso a NASA (earthaccess) -------------------------------------------------------------

GRANULE_RE = re.compile(r"(\d{8})-S(\d{6})-E\d{6}")


def granule_start(g) -> datetime | None:
    try:
        s = g["umm"]["TemporalExtent"]["RangeDateTime"]["BeginningDateTime"]
        return datetime.fromisoformat(s.replace("Z", "+00:00"))
    except Exception:  # noqa: BLE001
        pass
    for link in g.data_links():
        m = GRANULE_RE.search(link)
        if m:
            return datetime.strptime(m.group(1) + m.group(2), "%Y%m%d%H%M%S").replace(tzinfo=timezone.utc)
    return None


def search(product, start: datetime, end: datetime):
    import earthaccess

    short_name, version = product
    res = earthaccess.search_data(
        short_name=short_name, version=version,
        temporal=(start.strftime("%Y-%m-%dT%H:%M:%SZ"), end.strftime("%Y-%m-%dT%H:%M:%SZ")),
        bounding_box=(LON_MIN, LAT_MIN, LON_MAX, LAT_MAX),
    )
    out = {}
    for g in res:
        t = granule_start(g)
        if t is not None:
            out[halfhour_index(t)] = g
    return out


def fetch(granules: dict, deadline: float, workers: int = 8):
    """Abre y recorta gránulos en paralelo. Generador de (indice_media_hora, array)."""
    import earthaccess

    items = sorted(granules.items(), reverse=True)  # lo más reciente primero
    batch = 64
    for b in range(0, len(items), batch):
        if time.time() > deadline:
            log("presupuesto de tiempo agotado; se continúa en la próxima ejecución")
            return
        chunk = items[b:b + batch]
        files = earthaccess.open([g for _, g in chunk], show_progress=False)
        with ThreadPoolExecutor(workers) as ex:
            futs = {ex.submit(read_subset, f): k for (k, _), f in zip(chunk, files)}
            for fu in as_completed(futs):
                k = futs[fu]
                try:
                    yield k, fu.result()
                except Exception as e:  # noqa: BLE001
                    log(f"  error leyendo {hh_to_dt(k):%Y-%m-%d %H:%M}: {e}")
        for f in files:
            try:
                f.close()
            except Exception:  # noqa: BLE001
                pass


# --- Salidas --------------------------------------------------------------------------------

def q(a: np.ndarray) -> np.ndarray:
    out = np.where(np.isfinite(a), np.clip(np.round(a * 10), 0, MISSING - 1), MISSING)
    return out.astype("<u2")


def write_outputs(st: State, out: Path):
    out.mkdir(parents=True, exist_ok=True)
    (out / "cells").mkdir(exist_ok=True)
    n = st.hist.shape[0]
    # horas completas: hora que TERMINA en t contiene las medias horas que empiezan en t-60 y t-30 min
    first_hour_start = st.hist_t0 + (st.hist_t0 % 2)  # alinear a hora en punto
    pairs = (n - (first_hour_start - st.hist_t0)) // 2
    a = st.hist[first_hour_start - st.hist_t0: first_hour_start - st.hist_t0 + pairs * 2]
    hourly = 0.5 * (a[0::2] + a[1::2])  # mm en la hora (NaN si falta alguna media hora)
    valid = np.isfinite(hourly).any(axis=(1, 2))
    if not valid.any():
        log("sin horas Late completas todavía")
        hist_meta = None
    else:
        last = int(np.nonzero(valid)[0].max())
        first = int(np.nonzero(valid)[0].min())
        hourly = hourly[first:last + 1]
        start_dt = hh_to_dt(first_hour_start) + timedelta(hours=first + 1)  # fin de la primera hora
        Q = q(hourly)
        for i in range(H_NLAT):
            for j in range(H_NLON):
                (out / "cells" / f"{i}_{j}.bin").write_bytes(Q[:, i, j].tobytes())
        hist_meta = {
            "product": "GPM_3IMERGHHL v07 (Late Run)",
            "first_hour_end_utc": start_dt.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "hours": int(hourly.shape[0]),
            "valid_hours": int(np.isfinite(hourly).any(axis=(1, 2)).sum()),
            "grid": {"lat_min": LAT_MIN, "lon_min": LON_MIN, "res": H_RES, "nlat": H_NLAT, "nlon": H_NLON},
            "file": "cells/{i}_{j}.bin", "units": "mm por hora x10 (hora que termina en t)",
        }
        log(f"cells: {hourly.shape[0]} horas desde {start_dt:%Y-%m-%d %H:%M} UTC")

    early_meta = None
    if st.early:
        keys = sorted(st.early)
        latest = keys[-1]
        (out / "early_latest.bin").write_bytes(q(st.early[latest]).tobytes())
        win = [k for k in keys if k > latest - 48]
        stack = np.stack([st.early[k] for k in win])
        total = np.nansum(stack, axis=0) * 0.5  # mm en el periodo
        total[~np.isfinite(stack).any(axis=0)] = np.nan
        (out / "early_24h.bin").write_bytes(q(total).tobytes())
        early_meta = {
            "product": "GPM_3IMERGHHE v07 (Early Run)",
            "latest_start_utc": hh_to_dt(latest).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "window_halfhours": len(win),
            "grid": {"lat_min": LAT_MIN, "lon_min": LON_MIN, "res": I_RES, "nlat": I_NLAT, "nlon": I_NLON},
            "latest_file": "early_latest.bin", "sum24_file": "early_24h.bin",
            "units": {"latest": "mm/h x10", "sum24": "mm x10"},
        }
    meta = {"updated_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "history": hist_meta, "early": early_meta, "missing": MISSING, "dtype": "uint16-le"}
    (out / "meta.json").write_text(json.dumps(meta, indent=1))
    log("meta.json escrito")


# --- Programa principal ---------------------------------------------------------------------

def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--state", default=os.environ.get("STATE_DIR", ".imerg-state"))
    ap.add_argument("--out", default="dist-data/imerg")
    ap.add_argument("--budget-min", type=float, default=float(os.environ.get("BUDGET_MIN", 40)))
    ap.add_argument("--backfill-budget-min", type=float, default=float(os.environ.get("BACKFILL_BUDGET_MIN", 300)))
    args = ap.parse_args(argv)

    # GitHub Actions pasa los secretos no definidos como cadenas vacías: earthaccess intentaría
    # usar un token vacío en lugar de usuario/contraseña. Se eliminan las variables vacías.
    for var in ("EARTHDATA_TOKEN", "EARTHDATA_USERNAME", "EARTHDATA_PASSWORD"):
        if var in os.environ and not os.environ[var].strip():
            del os.environ[var]

    if not (os.environ.get("EARTHDATA_TOKEN") or (os.environ.get("EARTHDATA_USERNAME") and os.environ.get("EARTHDATA_PASSWORD"))):
        log("No hay credenciales de NASA Earthdata (EARTHDATA_USERNAME/PASSWORD). Se omite la ingesta.")
        return 0

    st = State(Path(args.state))
    st.load()
    # "relleno inicial" mientras falte más de la mitad de la historia (presupuesto de tiempo largo)
    fresh = st.hist is None or np.isfinite(st.hist).any(axis=(1, 2)).mean() < 0.5
    status = 0
    try:
        status = ingest(st, fresh, args)
    except Exception as e:  # noqa: BLE001 — si NASA falla, se publica lo que ya había
        log(f"ERROR en la ingesta: {e!r}")
        status = 1
    if st.hist is not None:
        st.save()
        write_outputs(st, Path(args.out))
    return status


def ingest(st: "State", fresh: bool, args) -> int:
    import earthaccess

    auth = earthaccess.login(strategy="environment")
    if not getattr(auth, "authenticated", True):
        log("ERROR: NASA Earthdata rechazó las credenciales.")
        return 1

    budget = args.backfill_budget_min if fresh else args.budget_min
    deadline = time.time() + budget * 60
    log(f"presupuesto: {budget:.0f} min ({'relleno inicial' if fresh else 'incremental'})")

    now = datetime.now(timezone.utc)
    now_hh = halfhour_index(now)
    st.ensure_window(now_hh)

    # 1) Early: últimas 30 h (para mostrar en la app)
    t_early = now - timedelta(hours=30)
    early = search(EARLY, t_early, now)
    todo = {k: g for k, g in early.items() if k not in st.early}
    log(f"Early: {len(early)} gránulos, {len(todo)} nuevos")
    for k, a in fetch(todo, deadline):
        st.early[k] = a
    for k in [k for k in st.early if k < halfhour_index(t_early)]:
        del st.early[k]

    # 2) Late: rellenar huecos de la ventana histórica (lo más reciente primero)
    missing = st.missing_late(now_hh)
    if missing:
        t0 = hh_to_dt(missing[0])
        late = search(LATE, t0, now)
        miss = set(missing)
        todo = {k: g for k, g in late.items() if k in miss}
        log(f"Late: faltan {len(missing)} medias horas, {len(todo)} disponibles en NASA")
        n = 0
        for k, a in fetch(todo, deadline):
            st.hist[k - st.hist_t0] = to_hist_grid(a)
            n += 1
            if n % 200 == 0:
                log(f"  {n}/{len(todo)} …")
                st.save()  # guardar avance durante el relleno inicial
        log(f"Late: {n} gránulos incorporados")

    return 0



if __name__ == "__main__":
    sys.exit(main())
