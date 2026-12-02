#!/usr/bin/env python3
"""Genera data/sealed.json: catálogo de productos sellados de Pokémon TCG (ETB, blisters, displays, bundles…).
Fuente: tcgcsv.com (copia pública de datos de TCGplayer, precios en USD). Tipo de cambio: frankfurter.dev (BCE).
Uso:  python3 tools/build-sealed.py     (sin dependencias, solo Python 3)
"""
import json, re, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

BASE = "https://tcgcsv.com/tcgplayer/3"
UA = {"User-Agent": "tcg-precios-catalog-builder/1.0"}

def get(url, tries=4):
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=40) as r:
                return json.load(r)
        except Exception as e:
            if i == tries - 1:
                print("FALLO", url, e, file=sys.stderr); return None
            time.sleep(1.5 * (i + 1))

TYPES = [  # (patrón en el nombre en inglés, tipo en la app)
    (r"\bcase\b|set of \d+|\d+-pack bundle", "Otro"),                  # cajas de cartón (case) y lotes
    (r"elite trainer box", "ETB (Caja de Entrenador Élite)"),
    (r"ultra[- ]premium collection", "Colección Ultra Premium"),
    (r"booster box|display", "Display (caja de sobres)"),
    (r"booster bundle", "Booster Bundle"),
    (r"blister", "Blister"),
    (r"booster pack|sleeved booster|booster\b", "Sobre"),
    (r"\btin\b", "Lata (Tin)"),
    (r"\bdeck\b|battle deck|starter", "Mazo"),
    (r"collection|\bbox\b|binder|poster|league battle|premium", "Colección especial / Box"),
]
def kind(name):
    n = name.lower()
    for pat, t in TYPES:
        if re.search(pat, n): return t
    return "Otro"

def main():
    rate = (get("https://api.frankfurter.dev/v1/latest?base=USD&symbols=EUR") or {}).get("rates", {}).get("EUR")
    if not rate:
        print("Sin tipo de cambio; abortando", file=sys.stderr); sys.exit(1)
    groups = (get(f"{BASE}/groups") or {}).get("results", [])
    print("grupos:", len(groups), "USD->EUR:", rate)
    def work(g):
        gid = g["groupId"]
        prods = (get(f"{BASE}/{gid}/products") or {}).get("results", [])
        prices = (get(f"{BASE}/{gid}/prices") or {}).get("results", [])
        pm = {}
        for p in prices:
            if p["productId"] not in pm or p.get("subTypeName") == "Normal":
                pm[p["productId"]] = p
        out = []
        for p in prods:
            if any(e["name"] == "Number" for e in p.get("extendedData", [])): continue   # es una carta suelta
            if re.search(r"code card|sample|pack art|oversize", p["name"], re.I) and not re.search(r"box|bundle|tin|blister|collection", p["name"], re.I): continue
            pr = pm.get(p["productId"])
            price = (pr or {}).get("marketPrice") or (pr or {}).get("midPrice")
            if price is None: continue
            out.append({"i": p["productId"], "n": p["name"], "g": g["name"], "t": kind(p["name"]), "p": round(price, 2),
                        "l": (pr or {}).get("lowPrice"), "d": (g.get("publishedOn") or "")[:10]})
        return out
    items = []
    with ThreadPoolExecutor(max_workers=6) as ex:
        for res in ex.map(work, groups): items += res
    items.sort(key=lambda x: (x["d"], x["n"]), reverse=True)
    doc = {"updated": datetime.now(timezone.utc).isoformat(timespec="seconds"), "usdEur": rate, "source": "TCGplayer vía tcgcsv.com (USD)", "count": len(items), "items": items}
    with open("data/sealed.json", "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))
    print("productos sellados:", len(items))

main()
