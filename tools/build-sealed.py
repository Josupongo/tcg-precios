#!/usr/bin/env python3
"""Genera data/sealed.json: catálogo de productos sellados de Pokémon TCG (ETB, blisters, displays, bundles…).
- Fuente: tcgcsv.com (copia pública de datos de TCGplayer, precios en USD). Categoría 3 = inglés, 85 = japonés.
- Un producto = una entrada. Sus versiones (edición Pokémon Center, Sam's Club, etc.) van dentro como variantes.
- Se omiten: cartas sueltas, "Code Card", cajas de cartón ("Case") y lotes.
- Tipo de cambio: frankfurter.dev (BCE).
Uso:  python3 tools/build-sealed.py     (sin dependencias, solo Python 3)
"""
import json, re, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

CATS = [("en", 3), ("ja", 85)]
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
    (r"elite trainer box|trainer'?s? box", "ETB (Caja de Entrenador Élite)"),
    (r"ultra[- ]premium collection", "Colección Ultra Premium"),
    (r"booster box|display", "Display (caja de sobres)"),
    (r"booster bundle", "Booster Bundle"),
    (r"blister", "Blister"),
    (r"booster pack|sleeved booster|booster\b", "Sobre"),
    (r"\btin\b", "Lata (Tin)"),
    (r"\bdeck\b|battle deck|starter", "Mazo"),
    (r"collection|\bbox\b|binder|poster|league battle|premium|toolkit|\bkit\b|chest|tournament|gift|\bbag\b|pouch|portfolio|album|promo pack|\bset\b|\bpack\b|special|battle academy|build & battle|build and battle", "Colección especial / Box"),
]
def kind(name):
    n = name.lower()
    for pat, t in TYPES:
        if re.search(pat, n): return t
    return "Otro"

SKIP = re.compile(r"code card|\bcase\b|set of \d+|\d+-pack bundle|\bsample\b|oversize", re.I)
YEARISH = re.compile(r"^(q[1-4]\s*)?\d{4}$|^q[1-4]\s*\d{4}$", re.I)

def split_edition(name):
    """Devuelve (nombre base, edición). Edición: 'Normal', 'Pokémon Center', "Sam's Club"…"""
    ed = "Normal"
    base = name
    m = re.search(r"\(([^()]*)\)\s*$", base)
    if m and not YEARISH.match(m.group(1).strip()):
        t = m.group(1).strip()
        base = base[:m.start()].strip()
        t2 = re.sub(r"\bexclusive\b", "", t, flags=re.I).strip(" -,")
        if re.search(r"pokemon center", t2, re.I):
            ed = "Pokémon Center" + (" Japón" if re.search(r"\bjp\b|japan", t2, re.I) else "")
        elif t2:
            ed = t2
    if re.search(r"pokemon center", base, re.I):
        base = re.sub(r"pokemon center\s*", "", base, flags=re.I)
        if ed == "Normal": ed = "Pokémon Center"
    base = re.sub(r"\s+", " ", base).strip(" -")
    return base, ed

def main():
    rate = (get("https://api.frankfurter.dev/v1/latest?base=USD&symbols=EUR") or {}).get("rates", {}).get("EUR")
    if not rate:
        print("Sin tipo de cambio; abortando", file=sys.stderr); sys.exit(1)
    jobs = []
    for lang, cat in CATS:
        groups = (get(f"https://tcgcsv.com/tcgplayer/{cat}/groups") or {}).get("results", [])
        print(lang, "grupos:", len(groups))
        jobs += [(lang, cat, g) for g in groups]
    def work(job):
        lang, cat, g = job
        base_url = f"https://tcgcsv.com/tcgplayer/{cat}/{g['groupId']}"
        prods = (get(base_url + "/products") or {}).get("results", [])
        prices = (get(base_url + "/prices") or {}).get("results", [])
        pm = {}
        for p in prices:
            if p["productId"] not in pm or p.get("subTypeName") == "Normal":
                pm[p["productId"]] = p
        out = []
        for p in prods:
            if any(e["name"] == "Number" for e in p.get("extendedData", [])): continue   # carta suelta
            if SKIP.search(p["name"]): continue
            if kind(p["name"]) == "Otro": continue                                   # solo productos sellados reconocibles (evita cartas sueltas)
            pr = pm.get(p["productId"])
            price = (pr or {}).get("marketPrice") or (pr or {}).get("midPrice")
            if price is None: continue
            base, ed = split_edition(p["name"])
            out.append((lang, g["name"], (g.get("publishedOn") or "")[:10], base, ed, p["productId"], round(price, 2), (pr or {}).get("lowPrice"), p["name"]))
        return out
    groups = {}
    with ThreadPoolExecutor(max_workers=6) as ex:
        for res in ex.map(work, jobs):
            for lang, gname, date, base, ed, pid, price, low, orig in res:
                key = (lang, gname, base.lower())
                grp = groups.setdefault(key, {"n": base, "g": gname, "t": kind(base), "d": date, "l": lang, "v": []})
                grp["v"].append([pid, ed, price, low, orig])
    items = []
    for grp in groups.values():
        grp["v"].sort(key=lambda v: (v[1] != "Normal", v[1] != "Pokémon Center", v[2]))   # Normal, Pokémon Center, el resto por precio
        items.append(grp)
    items.sort(key=lambda x: (x["d"], x["n"]), reverse=True)
    doc = {"v": 2, "updated": datetime.now(timezone.utc).isoformat(timespec="seconds"), "usdEur": rate,
           "source": "TCGplayer vía tcgcsv.com (USD)", "count": len(items), "items": items}
    with open("data/sealed.json", "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))
    print("productos (agrupados):", len(items), "| variantes:", sum(len(x["v"]) for x in items))

main()
