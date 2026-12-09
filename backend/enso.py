"""
Estado de El Niño / La Niña (ENSO) desde NOAA CPC, publicado como data/enso.json.

- ONI (Oceanic Niño Index): media móvil de 3 meses de la anomalía de temperatura del mar
  en la región Niño 3.4. Es el índice oficial para declarar El Niño / La Niña.
- Niño 3.4 semanal: anomalía más reciente (indica hacia dónde va).

Umbrales NOAA: ≥ +0.5 °C El Niño, ≤ −0.5 °C La Niña; intensidad débil < 1.0, moderada < 1.5, fuerte ≥ 1.5.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import urllib.request
from datetime import datetime, timezone

ONI_URL = "https://www.cpc.ncep.noaa.gov/data/indices/oni.ascii.txt"
WEEKLY_URL = "https://www.cpc.ncep.noaa.gov/data/indices/wksst9120.for"


def get(url: str) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": "deepr-forecast/1.0"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read().decode("utf-8", "replace")


def parse_oni(txt: str):
    rows = []
    for line in txt.splitlines():
        p = line.split()
        if len(p) == 4 and re.fullmatch(r"[A-Z]{3}", p[0]) and p[1].isdigit():
            rows.append({"season": p[0], "year": int(p[1]), "anom": float(p[3])})
    return rows


def parse_weekly(txt: str):
    rows = []
    for line in txt.splitlines():
        m = re.match(r"\s*(\d{2}[A-Z]{3}\d{4})(.*)", line)
        if not m:
            continue
        nums = re.findall(r"-?\d+\.\d", m.group(2))
        if len(nums) >= 8:
            rows.append({"week": datetime.strptime(m.group(1), "%d%b%Y").strftime("%Y-%m-%d"), "nino34": float(nums[5])})
    return rows


def classify(a: float):
    phase = "nino" if a >= 0.5 else "nina" if a <= -0.5 else "neutral"
    x = abs(a)
    strength = None if phase == "neutral" else ("débil" if x < 1.0 else "moderado" if x < 1.5 else "fuerte" if x < 2.0 else "muy fuerte")
    return phase, strength


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="dist-data/enso.json")
    args = ap.parse_args(argv)

    out = {"updated_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "source": "NOAA CPC"}
    try:
        oni = parse_oni(get(ONI_URL))
        if oni:
            last = oni[-1]
            out["oni"] = {**last, "recent": oni[-6:]}
    except Exception as e:  # noqa: BLE001
        print("ONI no disponible:", e)
    try:
        raw = get(WEEKLY_URL)
        print("Semanal (últimas líneas):", *raw.strip().splitlines()[-3:], sep="\n  ")
        wk = parse_weekly(raw)
        if wk:
            out["weekly"] = {**wk[-1], "recent": wk[-8:]}
    except Exception as e:  # noqa: BLE001
        print("Niño 3.4 semanal no disponible:", e)

    ref = out.get("weekly", {}).get("nino34", out.get("oni", {}).get("anom"))
    if ref is None:
        print("Sin datos ENSO; no se escribe el archivo.")
        return 1
    phase, strength = classify(ref)
    out.update({"phase": phase, "strength": strength, "anom": ref})
    if "oni" in out:
        out["oni_phase"], out["oni_strength"] = classify(out["oni"]["anom"])
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    print(json.dumps({k: out[k] for k in ("phase", "strength", "anom")}, ensure_ascii=False))
    print("ONI:", out.get("oni", {}).get("recent"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
