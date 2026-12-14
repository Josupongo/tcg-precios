'use strict';
const APP_VERSION = 'v38';
// Datos: API pública TCGdex (https://tcgdex.dev). Precios de Cardmarket en EUR.
const API = 'https://api.tcgdex.net/v2';
const PAGE_SIZE = 24;
const STORE_KEY = 'tcg-collection-v1';
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const eur = n => (n == null ? '—' : n.toLocaleString('es-ES', { style: 'currency', currency: 'EUR' }));
const LANGS = { es: 'ES', en: 'EN', ja: 'JA' };

// ---------- Almacenamiento ----------
let coll = [];
try { coll = JSON.parse(localStorage.getItem(STORE_KEY)) || []; } catch { coll = []; }
const PROD_KEY = 'tcg-products-v1';
let prods = [];
try { prods = JSON.parse(localStorage.getItem(PROD_KEY)) || []; } catch { prods = []; }
const PCT_KEY = 'tcg-pcts';
let pcts = [90, 85, 80, 75, 70, 60, 50];
try { const v = JSON.parse(localStorage.getItem(PCT_KEY)); if (Array.isArray(v) && v.length) pcts = v; } catch {}
const WISH_KEY = 'tcg-wish-v1', GRADED_KEY = 'tcg-graded-v1';
let wish = [], graded = [];
try { wish = JSON.parse(localStorage.getItem(WISH_KEY)) || []; } catch { wish = []; }
try { graded = JSON.parse(localStorage.getItem(GRADED_KEY)) || []; } catch { graded = []; }
let applyingSync = false;
const save = () => {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(coll));
    localStorage.setItem(PROD_KEY, JSON.stringify(prods));
    localStorage.setItem(WISH_KEY, JSON.stringify(wish));
    localStorage.setItem(GRADED_KEY, JSON.stringify(graded));
  } catch { alert('No hay espacio para guardar. Pulsa Exportar para tener una copia y quita fotos de productos.'); }
  if (!applyingSync) scheduleSync();
};
const today = () => new Date().toISOString().slice(0, 10);
const parseNum = t => { const n = parseFloat(String(t ?? '').replace(',', '.')); return Number.isFinite(n) && n >= 0 ? n : null; };
const unitCost = it => (it.costQty > 0 ? it.costTotal / it.costQty : null);
// Sin precio pagado = salió de un sobre (coste 0 €), así que el beneficio es todo el valor.
const paidTotal = it => it.costTotal || 0;
const profitOf = (it, unitVal) => (unitVal != null ? unitVal * it.qty - paidTotal(it) : null);
const plHtml = v => (v == null ? '' : `<span class="${v > 0 ? 'up' : v < 0 ? 'down' : 'flat'}">${v > 0 ? '+' : v < 0 ? '−' : ''}${eur(Math.abs(v))}</span>`);
const numStr = n => String(Math.round(n * 100) / 100).replace('.', ',');
const PROD_TYPES = ['ETB (Caja de Entrenador Élite)', 'Colección Ultra Premium', 'Blister', 'Sobre', 'Display (caja de sobres)', 'Booster Bundle', 'Lata (Tin)', 'Colección especial / Box', 'Mazo', 'Otro'];

// ---------- API ----------
async function api(path) {
  const r = await fetch(API + path);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
const imgUrl = (c, q = 'low') => (c.image ? `${c.image}/${q}.webp` : null);
// Muchas cartas nuevas no tienen foto en TCGdex. TCGplayer sí, y su id viene en la ficha.
const tcgpId = card => (card.variants_detailed || []).map(v => v.thirdParty?.tcgplayer).find(Boolean);
const tcgpImg = id => (id ? `https://product-images.tcgplayer.com/fit-in/437x610/${encodeURIComponent(id)}.jpg` : null);
const cardImage = (card, q = 'low') => imgUrl(card, q) || tcgpImg(tcgpId(card));
const norm = t => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Precio justo sugerido: media ponderada de las medias de ventas recientes de Cardmarket
// (1 día, 7 días, 30 días). Pesos: 30d=1, 7d=2, 1d=1,5. Si la media de 1 día se aleja >25% de la de
// 7 días (suele ser una sola venta rara), su peso baja a 0,5.
function suggestPrice(cm) {
  const pts = [];
  if (cm.avg30 != null) pts.push([cm.avg30, 1]);
  if (cm.avg7 != null) pts.push([cm.avg7, 2]);
  if (cm.avg1 != null) pts.push([cm.avg1, cm.avg7 != null && cm.avg7 > 0 && Math.abs(cm.avg1 - cm.avg7) / cm.avg7 > 0.25 ? 0.5 : 1.5]);
  if (!pts.length) return cm.trend ?? cm.avg ?? cm.low ?? null;
  const w = pts.reduce((a, p) => a + p[1], 0);
  return Math.round((pts.reduce((a, p) => a + p[0] * p[1], 0) / w) * 100) / 100;
}
// Devuelve el precio de una variante (o de la carta si no hay detalle por variante).
function priceOf(card, variantId) {
  const v = (card.variants_detailed || []).find(x => x.variantId === variantId);
  const stamped = !!(v?.stamp && v.stamp.length); // una variante con sello NO hereda el precio de la carta normal
  const cm = v?.pricing?.cardmarket ?? (stamped ? null : card.pricing?.cardmarket);
  if (!cm) return null;
  return { value: cm.trend ?? cm.avg ?? cm.low ?? null, sugg: suggestPrice(cm), low: cm.low, trend: cm.trend, avg: cm.avg, avg1: cm.avg1, avg7: cm.avg7, avg30: cm.avg30, idProduct: v?.thirdParty?.cardmarket ?? cm.idProduct, updated: cm.updated };
}
const STAMP_NAMES = { 'player-rewards-program': 'Play! Pokémon', 'regional-championships': 'Campeonato Regional', '30th-anniversary': '30.º aniversario', Personal: 'personalizado' };
const stampsOf = v => (v.stamp || []).map(x => STAMP_NAMES[x] || String(x).replace(/[-_]/g, ' '));
const variantLabel = v => [v.type, v.foil, v.size && v.size !== 'standard' && v.size !== 'estándar' ? v.size : null, stampsOf(v).length ? 'Sello: ' + stampsOf(v).join(' + ') : null].filter(Boolean).join(' · ');
const priceTxt = (card, vid) => { const p = priceOf(card, vid); return p?.sugg != null ? eur(p.sugg) : 'sin precio'; };

// ---------- Navegación ----------
function showTab(name) {
  $('viewSearch').hidden = name !== 'search';
  $('viewColl').hidden = name !== 'coll';
  $('viewWish').hidden = name !== 'wish';
  $('tabSearch').classList.toggle('active', name === 'search');
  $('tabColl').classList.toggle('active', name === 'coll');
  $('tabWish').classList.toggle('active', name === 'wish');
  if (name === 'coll') renderColl();
  if (name === 'wish') { renderWish(); refreshWish(); }
}
$('tabSearch').onclick = () => showTab('search');
$('tabColl').onclick = () => showTab('coll');
$('tabWish').onclick = () => showTab('wish');

// ---------- Búsqueda ----------
let searchState = { q: '', lang: 'es', setId: '', page: 1 };
let setCards = [], setShown = 0, searchToken = 0;
const cardCache = new Map();
const getCard = (lang, id) => {
  const k = lang + ':' + id;
  if (!cardCache.has(k)) cardCache.set(k, api(`/${lang}/cards/${encodeURIComponent(id)}`).catch(e => { cardCache.delete(k); throw e; }));
  return cardCache.get(k);
};

const setList = {};
// Desplegable con todas las colecciones del idioma elegido (las más nuevas primero).
async function loadSets() {
  const lang = $('lang').value;
  const sel = $('setSel');
  sel.innerHTML = '<option value="">Todas las colecciones</option>';
  try {
    const sets = (await api(`/${lang}/sets`)).reverse();
    setList[lang] = sets;
    if (lang !== $('lang').value) return;
    for (const st of sets) {
      const o = document.createElement('option');
      o.value = st.id;
      o.textContent = `${st.name} (${st.cardCount?.total ?? '?'})`;
      sel.appendChild(o);
    }
  } catch { /* se queda solo "Todas" */ }
}
$('lang').onchange = () => { hideSug(); loadSets(); if (searchMode === 'prods') runProdSearch($('q').value.trim()); };
$('setSel').onchange = () => { hideSug(); $('searchForm').requestSubmit(); };

$('searchForm').onsubmit = e => {
  e.preventDefault();
  hideSug();
  if (searchMode === 'prods') { runProdSearch($('q').value.trim()); return; }
  searchState = { q: $('q').value.trim(), lang: $('lang').value, setId: $('setSel').value, page: 1 };
  resetResults();
  if (searchState.setId) openSet();
  else if (searchState.q) runSearch();
};

// ---------- Sugerencias mientras escribes ----------
let sugToken = 0, sugTimer = null;
const setNamesCache = new Map();
function hideSug() { sugToken++; $('sugList').hidden = true; }
async function fetchSuggestions(q) {
  let lang = $('lang').value;
  const setId = $('setSel').value;
  if (lang === 'ja' && !hasJa(q)) lang = 'es';   // en japonés puedes escribir en castellano: sugiero nombres de Pokémon
  let names;
  if (setId) {
    const k = lang + ':' + setId;
    if (!setNamesCache.has(k)) setNamesCache.set(k, api(`/${lang}/sets/${encodeURIComponent(setId)}`).then(d => (d.cards || []).map(c => c.name)));
    names = (await setNamesCache.get(k)).filter(n => norm(n).includes(norm(q)));
  } else {
    names = (await api(`/${lang}/cards?name=${encodeURIComponent(q)}&pagination:page=1&pagination:itemsPerPage=60`)).map(c => c.name);
  }
  const nq = norm(q), seen = new Set(), out = [];
  for (const n of names) { const k = norm(n); if (!seen.has(k)) { seen.add(k); out.push(n); } }
  out.sort((a, b) => (norm(b).startsWith(nq) - norm(a).startsWith(nq)) || a.length - b.length);
  return out.slice(0, 8);
}
$('q').addEventListener('input', () => {
  if (searchMode === 'prods') { prodSuggest(); return; }
  clearTimeout(sugTimer);
  const q = $('q').value.trim();
  if (q.length < 2) { hideSug(); return; }
  sugTimer = setTimeout(async () => {
    const tok = ++sugToken;
    try {
      if (/\d/.test(q) && parseCode(q)) { hideSug(); return; }   // es un código: sin sugerencias de nombre
      const names = await fetchSuggestions(q);
      if (tok !== sugToken) return;
      const ul = $('sugList');
      ul.innerHTML = '';
      for (const n of names) {
        const li = document.createElement('li');
        const b = document.createElement('button');
        b.type = 'button'; b.textContent = n;
        b.onpointerdown = e => { e.preventDefault(); $('q').value = n; hideSug(); $('searchForm').requestSubmit(); };
        li.appendChild(b); ul.appendChild(li);
      }
      ul.hidden = !names.length;
    } catch { hideSug(); }
  }, 250);
});
// sugerencias en el modo productos: nombres de producto del catálogo
function prodSuggest() {
  clearTimeout(sugTimer);
  const q = $('q').value.trim();
  if (q.length < 2) { hideSug(); return; }
  sugTimer = setTimeout(async () => {
    const tok = ++sugToken;
    try {
      const r = await prodSearch(q);
      if (tok !== sugToken) return;
      const ul = $('sugList');
      ul.innerHTML = '';
      for (const g of r.results.slice(0, 8)) {
        const li = document.createElement('li'), b = document.createElement('button');
        b.type = 'button'; b.textContent = `${g.n}${g.vs.length > 1 ? ` · ${g.vs.length} ediciones` : ''}`;
        b.onpointerdown = e => { e.preventDefault(); $('q').value = g.n; hideSug(); $('searchForm').requestSubmit(); };
        li.appendChild(b); ul.appendChild(li);
      }
      ul.hidden = !r.results.length;
    } catch { hideSug(); }
  }, 250);
}
$('q').addEventListener('blur', () => setTimeout(hideSug, 200));
$('moreBtn').onclick = () => {
  if (searchMode === 'prods') { showMoreProds(); return; }
  if (searchState.setId) showSetCards();
  else showMoreCards();
};
function resetResults() {
  searchToken++;
  $('results').innerHTML = '';
  $('moreBtn').hidden = true;
  $('searchMsg').textContent = '';
}

const noImgEl = () => { const d = document.createElement('div'); d.className = 'noimg'; d.textContent = 'Sin imagen'; return d; };

// Dibuja tarjetas y rellena precio y foto que falte en segundo plano.
function renderCardTiles(list, lang0) {
  const tiles = [];
  for (const c of list) {
    const lang = c._lang || lang0;
    const el = document.createElement('div');
    el.className = 'card resCard';
    el.setAttribute('role', 'button');
    const img = imgUrl(c);
    el.innerHTML = `${img ? `<img loading="lazy" src="${esc(img)}" alt="">` : '<div class="noimg">Cargando…</div>'}
      <div class="nm">${esc(c.name)}${c._enOnly ? ' <span class="badge" title="Solo existe en inglés en la base de datos">EN</span>' : ''}</div><div class="sub">${esc(c.id)}</div><div class="pr">…</div>
      <button type="button" class="addq" aria-label="Añadir a mi colección">+</button>
      <button type="button" class="addw" aria-label="Añadir a mi lista de deseos">♡</button>`;
    el.onclick = () => openCard(c.id, lang);
    const aq = el.querySelector('.addq');
    aq.onclick = e => { e.stopPropagation(); quickAdd(lang, c.id, aq); };
    const aw = el.querySelector('.addw');
    aw.onclick = e => { e.stopPropagation(); quickWish(lang, c.id, aw); };
    $('results').appendChild(el);
    tiles.push({ el, id: c.id, lang });
  }
  loadPrices(tiles, lang0, searchToken);
}
async function loadPrices(tiles, lang, token) {
  const queue = [...tiles];
  const worker = async () => {
    while (queue.length && token === searchToken) {
      const t = queue.shift();
      const pr = t.el.querySelector('.pr');
      try {
        const card = await getCard(t.lang || lang, t.id);
        const sub = t.el.querySelector('.sub');
        if (card.set?.name) sub.innerHTML = `<b class="setname">${esc(card.set.name)}</b><br>${esc(card.localId)}${card.set.cardCount?.official ? '/' + esc(card.set.cardCount.official) : ''}${card.rarity ? ' · ' + esc(card.rarity) : ''}`;
        const p = priceOf(card, card.variants_detailed?.[0]?.variantId);
        pr.innerHTML = p?.value != null
          ? `<div class="pl"><span>Desde</span><b>${eur(p.low)}</b></div><div class="pl"><span>Tendencia</span><b>${eur(p.trend)}</b></div><div class="pl sg"><span>Media ventas</span><b>${eur(p.sugg)}</b></div>`
          : 'Sin precio';
        if (p?.value == null) pr.style.color = 'var(--mut)';
        // foto: si TCGdex no la tiene, usa la de TCGplayer; si la suya falla, también
        const fb = tcgpImg(tcgpId(card));
        const im = t.el.querySelector('img');
        if (im) { if (fb) im.onerror = () => { im.onerror = null; im.src = fb; }; }
        else {
          const ph = t.el.querySelector('.noimg');
          if (fb) { const n = document.createElement('img'); n.alt = ''; n.src = fb; n.onerror = () => n.replaceWith(noImgEl()); ph.replaceWith(n); }
          else ph.textContent = 'Sin imagen';
        }
      } catch { pr.textContent = '—'; }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
}

// ---------- Buscar por el código impreso en la carta ----------
// "119/132" (número/total de la colección), "MEP 093" (siglas de la colección + número) o "mep-093" (código completo).
function parseCode(q) {
  const t = q.trim();
  let m;
  if ((m = t.match(/^0*(\d{1,3})\s*[\/\\]\s*0*(\d{2,3})$/))) return { kind: 'numTotal', num: +m[1], total: +m[2] };
  if (/^[A-Za-z0-9][A-Za-z0-9.]*(?:-[A-Za-z0-9.]+)+$/.test(t) && /\d/.test(t.split('-').pop())) return { kind: 'id', id: t };
  if ((m = t.match(/^([A-Za-z][A-Za-z0-9.]{0,5})\s+0*(\d{1,3})(?:\s*[\/\\]\s*0*(\d{2,3}))?$/))) return { kind: 'codeNum', alts: [{ code: m[1], num: +m[2] }], total: m[3] ? +m[3] : null };
  if ((m = t.match(/^([A-Za-z][A-Za-z0-9.]{0,5}?)(\d{1,3})(?:\s*[\/\\]\s*0*(\d{2,3}))?$/))) {   // pegado: mep093, sv3027… se prueban varios cortes
    const all = m[1] + m[2], alts = [];
    for (const n of [3, 2, 1]) { const num = all.slice(-n), code = all.slice(0, -n); if (code.length >= 1 && /^\d+$/.test(num) && /^[A-Za-z]/.test(code)) alts.push({ code, num: +num }); }
    if (alts.length) return { kind: 'codeNum', alts, total: m[3] ? +m[3] : null };
  }
  if (/^0*\d{1,3}$/.test(t)) return { kind: 'num', num: parseInt(t, 10) };
  return null;
}
async function ensureSets(l) { if (!setList[l]) setList[l] = (await api(`/${l}/sets`)).reverse(); return setList[l]; }
// Busca la carta número `num` en cada colección indicada; si no está en tu idioma, la busca en inglés
async function cardsInSets(ids, num, lang) {
  const found = [], order = new Map(ids.map((id, i) => [id, i]));
  await Promise.all(ids.slice(0, 12).map(async id => {
    for (const l of lang === 'en' ? ['en'] : [lang, 'en']) {
      const d = await api(`/${l}/sets/${encodeURIComponent(id)}`).catch(() => null);
      const c = d?.cards?.find(x => parseInt(x.localId, 10) === num);
      if (c) { found.push({ ...c, _lang: l, _enOnly: l !== lang, _set: d.name, _o: order.get(id) }); return; }
      if (d && l === lang) { /* la colección existe en tu idioma pero esa carta no: prueba en inglés */ }
    }
  }));
  return found.sort((a, b) => a._o - b._o);
}
async function findByCode(p, lang) {
  if (p.kind === 'num') return null;
  if (p.kind === 'id') {
    for (const l of lang === 'en' ? ['en'] : [lang, 'en']) {
      for (const id of [...new Set([p.id, p.id.toLowerCase(), p.id.toUpperCase()])]) {
        const c = await api(`/${l}/cards/${encodeURIComponent(id)}`).catch(() => null);
        if (c?.id) return { list: [{ id: c.id, localId: c.localId, name: c.name, image: c.image, _lang: l, _enOnly: l !== lang }], note: `Código ${c.id}${l !== lang ? ' (solo existe en inglés)' : ''}.` };
      }
    }
    return { list: [], note: `No encuentro ninguna carta con el código ${p.id}.` };
  }
  let ids = [], via = '';
  if (p.kind === 'numTotal') {
    const all = [...(await ensureSets(lang)), ...(lang === 'en' ? [] : await ensureSets('en').catch(() => []))];
    ids = [...new Set(all.filter(st => st.cardCount?.official === p.total).map(st => st.id))];
    via = `${p.num}/${p.total}`;
    if (!ids.length) return { list: [], note: `Ninguna colección tiene ${p.total} cartas numeradas: revisa el número de abajo a la izquierda de la carta.` };
  } else {   // codeNum: siglas de la colección + número
    let sets = [], hit = null;
    for (const alt of p.alts) {
      for (const l of lang === 'en' ? ['en'] : [lang, 'en']) {
        for (const c of [...new Set([alt.code.toUpperCase(), alt.code, alt.code.toLowerCase()])]) {
          sets = await api(`/${l}/sets?abbreviation.official=eq:${encodeURIComponent(c)}`).catch(() => []);
          if (!sets.length) { const d = await api(`/${l}/sets/${encodeURIComponent(c)}`).catch(() => null); if (d?.id) sets = [d]; }   // o el código de la colección (SV2a, mep…)
          if (sets.length) break;
        }
        if (sets.length) break;
      }
      if (sets.length) { hit = alt; break; }
    }
    if (!sets.length) return null;   // no son siglas de ninguna colección: que siga la búsqueda por nombre
    p = { ...p, num: hit.num, code: hit.code };
    if (p.total) { const f = sets.filter(st => st.cardCount?.official === p.total); if (f.length) sets = f; }
    ids = sets.map(st => st.id);
    via = `${p.code.toUpperCase()} ${String(p.num).padStart(3, '0')}`;
  }
  const list = await cardsInSets(ids, p.num, lang);
  if (!list.length) return { list: [], note: `No encuentro la carta ${via}. Si es muy nueva, puede que la base de datos aún no la tenga.` };
  return { list, note: `Código ${via}: ${list.map(c => `${c._set || ''}`).filter(Boolean).join(', ')}${list.some(c => c._enOnly) ? ' (las marcadas EN solo existen en inglés)' : ''}.` };
}

const hasJa = t => /[\u3040-\u30ff\u3400-\u9fff]/.test(t);
let cardResults = [], cardShown = 0;
// Búsqueda en japonés escribiendo en castellano/inglés: se averigua el número de Pokédex (p. ej. Pikachu = 25) y se buscan las cartas japonesas con ese número.
async function jaViaDex(q) {
  const qs = encodeURIComponent(q);
  let dex = null, shown = '';
  for (const l of ['es', 'en']) {
    const hits = await api(`/${l}/cards?name=${qs}&pagination:page=1&pagination:itemsPerPage=12`).catch(() => []);
    for (const h of hits.slice(0, 6)) {
      const d = await getCard(l, h.id).catch(() => null);
      if (d?.dexId?.length) { dex = d.dexId; shown = d.name; break; }
    }
    if (dex) break;
  }
  if (!dex) return { list: [], note: 'No encuentro ese nombre. En japonés, las cartas de Entrenador y las Energías solo se pueden buscar escribiendo el nombre en japonés (o eligiendo la colección).' };
  const sfx = (norm(q).match(/\b(ex|gx|vmax|vstar|v|break)\b/) || [])[1];
  const re = sfx ? ({ ex: /ex/i, gx: /gx/i, vmax: /vmax/i, vstar: /vstar/i, v: /v(?!max|star)/i, break: /break/i })[sfx] : null;
  let list = await api(`/ja/cards?dexId=eq:${dex[0]}&pagination:page=1&pagination:itemsPerPage=500`).catch(() => []);
  if (re) list = list.filter(c => re.test(c.name));
  return { list, note: `${shown} → Pokédex n.º ${dex[0]}: cartas japonesas de ese Pokémon${sfx ? ` (solo "${sfx}")` : ''}.` };
}
async function runSearch() {
  const { q, lang } = searchState;
  const token = searchToken;
  $('searchMsg').textContent = 'Buscando…';
  $('moreBtn').hidden = true;
  try {
    let list, note = '';
    const pc = parseCode(q), byCode = pc ? await findByCode(pc, lang) : null;
    if (byCode) { list = byCode.list; note = byCode.note; }
    else if (lang === 'ja' && !hasJa(q)) {
      const r = await jaViaDex(q);
      list = r.list.map(c => ({ ...c, _lang: 'ja' })); note = r.note;
    } else {
      const own = await api(`/${lang}/cards?name=${encodeURIComponent(q)}&pagination:page=1&pagination:itemsPerPage=500`);
      list = own.map(c => ({ ...c, _lang: lang }));
      if (lang !== 'en' && lang !== 'ja') {   // cartas nuevas que en la base de datos solo existen en inglés (promos MEP…)
        const en = await api(`/en/cards?name=${encodeURIComponent(q)}&pagination:page=1&pagination:itemsPerPage=500`).catch(() => []);
        const ids = new Set(own.map(c => c.id));
        const extra = en.filter(c => !ids.has(c.id)).map(c => ({ ...c, _lang: 'en', _enOnly: true }));
        list = list.concat(extra);
        if (extra.length) note = `${extra.length} carta${extra.length > 1 ? 's' : ''} que en la base de datos solo existe${extra.length > 1 ? 'n' : ''} en inglés (marcadas EN), al final de la lista.`;
      }
    }
    if (token !== searchToken) return;
    cardResults = list; cardShown = 0;
    if (!list.length) { $('searchMsg').textContent = note || (pc?.kind === 'num' ? 'Sin resultados. Para buscar por número escribe también la colección o el total: 093/132, MEP 093 o mep-093.' : pc?.kind === 'codeNum' ? 'Sin resultados. Si es un código, comprueba las siglas de la colección (ej. MEP 093) o usa el número y el total (093/132).' : 'Sin resultados.'); return; }
    $('searchMsg').textContent = `${list.length} resultado${list.length > 1 ? 's' : ''}. ${note}`.trim();
    showMoreCards();
  } catch (err) {
    $('searchMsg').textContent = 'Error de red. Inténtalo de nuevo.';
  }
}
function showMoreCards() {
  const chunk = cardResults.slice(cardShown, cardShown + PAGE_SIZE);
  cardShown += chunk.length;
  renderCardTiles(chunk, searchState.lang);
  $('moreBtn').hidden = cardShown >= cardResults.length;
}

// ---------- Cartas de una colección (con filtro opcional por nombre) ----------
async function openSet() {
  const { lang, setId, q } = searchState;
  const token = searchToken;
  $('searchMsg').textContent = 'Cargando cartas…';
  try {
    const set = await api(`/${lang}/sets/${encodeURIComponent(setId)}`);
    if (token !== searchToken) return;
    let pass = c => !q || norm(c.name).includes(norm(q));
    const pq = q ? parseCode(q) : null;
    if (pq && pq.kind !== 'id' && (pq.kind !== 'codeNum' || true) && pq.num != null) pass = c => parseInt(c.localId, 10) === pq.num;
    else if (pq?.kind === 'id') pass = c => c.id.toLowerCase() === q.toLowerCase();
    if (lang === 'ja' && q && !hasJa(q)) { const ids = new Set((await jaViaDex(q)).list.map(c => c.id)); pass = c => ids.has(c.id); }
    setCards = (set.cards || []).filter(pass);
    setShown = 0;
    $('searchMsg').textContent = setCards.length
      ? `${set.name}: ${setCards.length} carta${setCards.length > 1 ? 's' : ''}${q ? ` con "${q}"` : ''}.`
      : 'Ninguna carta de esta colección coincide.';
    showSetCards();
  } catch {
    $('searchMsg').textContent = 'Error de red. Inténtalo de nuevo.';
  }
}
function showSetCards() {
  const chunk = setCards.slice(setShown, setShown + PAGE_SIZE);
  setShown += chunk.length;
  renderCardTiles(chunk, searchState.lang);
  $('moreBtn').hidden = setShown >= setCards.length;
}

// ---------- Añadir a la colección (compartido) ----------
const cardVariants = card => (card.variants_detailed?.length ? card.variants_detailed : [{ variantId: 'default', type: 'normal' }]);
function addCardToColl(card, lang, variantId, qty = 1, cost = null, date = today(), manual = null) {
  const variants = cardVariants(card);
  const v = variants.find(x => x.variantId === variantId) || variants[0];
  const key = `${lang}:${card.id}:${v.variantId}`;
  const p2 = priceOf(card, v.variantId);
  let it = coll.find(x => x.key === key);
  if (it) { it.qty += qty; if (manual != null) it.manual = manual; }
  else {
    it = {
      key, id: card.id, lang, variantId: v.variantId, manual, photo: null, variant: variantLabel(v) || 'normal', qty,
      name: card.name, set: card.set?.name || '', image: cardImage(card),
      price: p2?.value ?? null, prevPrice: null, low: p2?.low ?? null, trend: p2?.trend ?? null, sugg: p2?.sugg ?? null, prevSugg: null, updated: Date.now(),
      history: p2?.value != null ? [[Date.now(), p2.value]] : [], costTotal: 0, costQty: 0, buys: []
    };
    coll.push(it);
  }
  if (cost != null) { it.costTotal = (it.costTotal || 0) + cost * qty; it.costQty = (it.costQty || 0) + qty; }
  (it.buys = it.buys || []).push({ date, qty, cost });
  save(); renderTotals();
  if (!$('viewColl').hidden) renderColl();
  return it;
}
let toastTimer = null;
function toast(msg) {
  let t = document.getElementById('toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; document.body.appendChild(t); }
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 1800);
}
// "+" de los resultados: añade 1 unidad sin entrar en la carta; si hay varias variantes, deja elegir.
async function quickAdd(lang, id, btn) {
  btn.disabled = true;
  try {
    const card = await getCard(lang, id);
    const vs = cardVariants(card);
    if (vs.length === 1) {
      addCardToColl(card, lang, vs[0].variantId);
      toast(`Añadida: ${card.name}`);
      btn.textContent = '✓'; setTimeout(() => { btn.textContent = '+'; }, 1200);
    } else openVariantPicker(card, lang);
  } catch { toast('No se pudo añadir. Inténtalo de nuevo.'); }
  btn.disabled = false;
}
function openVariantPicker(card, lang) {
  const vs = cardVariants(card);
  const owned = v => coll.find(x => x.key === `${lang}:${card.id}:${v.variantId}`)?.qty || 0;
  const draw = () => {
    $('sheetContent').innerHTML = `<h2>${esc(card.name)}</h2>
      <p class="stats">${esc(card.set?.name)} · ${esc(card.localId)}<br>Elige la variante que quieres añadir.</p>
      <div class="vlist">${vs.map(v => `<div class="vopt"><span>${esc(variantLabel(v) || 'normal')}${owned(v) ? ` <small class="stats">(tienes ×${owned(v)})</small>` : ''}</span>
        <span><b>${priceTxt(card, v.variantId)}</b> <button type="button" class="addv wv" data-w="${esc(v.variantId)}" aria-label="Lista de deseos">♡</button> <button type="button" class="addv" data-v="${esc(v.variantId)}">+</button></span></div>`).join('')}</div>
      <button class="ghost" id="vpMore" type="button">Ver ficha completa (precio pagado, cantidad…)</button>`;
    document.querySelectorAll('.addv[data-v]').forEach(b => b.onclick = () => {
      addCardToColl(card, lang, b.dataset.v);
      toast(`Añadida: ${card.name}`);
      draw();
    });
    document.querySelectorAll('.addv[data-w]').forEach(b => b.onclick = () => addWishCard(card, lang, b.dataset.w));
    $('vpMore').onclick = () => openCard(card.id, lang);
  };
  openSheet('');
  draw();
}

// ---------- Ficha de carta ----------
function suggestBox(p) {
  const vals = [p.avg1, p.avg7, p.avg30].filter(v => v != null);
  const lo = vals.length ? Math.min(...vals) : p.sugg, hi = vals.length ? Math.max(...vals) : p.sugg;
  const spread = p.sugg ? (hi - lo) / p.sugg : 0;
  const conf = !vals.length ? 'Sin ventas recientes: uso la tendencia.' : spread <= 0.1 ? 'Precio estable.' : spread <= 0.25 ? 'Algo variable.' : 'Muy variable: negocia con cuidado.';
  const dir = p.avg1 != null && p.avg30 ? (p.avg1 - p.avg30) / p.avg30 * 100 : null;
  const trendTxt = dir == null ? '' : Math.abs(dir) < 3 ? ' · plano vs 30 días' : ` · ${dir > 0 ? '▲ sube' : '▼ baja'} ${Math.abs(dir).toFixed(0)}% vs 30 días`;
  return `<div class="sugbox"><div class="stats">Media de ventas · todos los idiomas (Cardmarket)</div>
    <div class="big">${eur(p.sugg)}</div>
    <div class="stats">Rango de ventas recientes: ${eur(lo)} – ${eur(hi)}${trendTxt}<br>${conf}</div></div>`;
}

async function openCard(id, lang) {
  openSheet('<p class="msg">Cargando…</p>');
  try {
    const card = await getCard(lang, id);
    const variants = card.variants_detailed?.length
      ? card.variants_detailed
      : [{ variantId: 'default', type: 'normal' }];
    let sel = variants[0].variantId;
    const form = { qty: '1', cost: '', date: today(), manual: '' };
    const draw = () => {
      const p = priceOf(card, sel);
      $('sheetContent').innerHTML = `
        <div class="detail">
          ${cardImage(card, 'high') ? `<img src="${esc(cardImage(card, 'high'))}" alt="" ${tcgpImg(tcgpId(card)) ? `onerror="this.onerror=null;this.src='${esc(tcgpImg(tcgpId(card)))}'"` : ''}>` : ''}
          <div>
            <h2>${esc(card.name)}</h2>
            <div class="stats">${esc(card.set?.name)} · ${esc(card.localId)}/${esc(card.set?.cardCount?.official)}<br>${esc(card.rarity)} · ${LANGS[lang]}</div>
          </div>
        </div>
        ${cmButton(p?.idProduct, lang, 'NM')}
        ${(() => { const sv = variants.find(x => x.variantId === sel); return sv?.stamp?.length ? `<p class="stampnote">Variante con sello (${esc(stampsOf(sv).join(' + '))}). No hay foto oficial de esta variante: la imagen es la de la carta sin sello. Puedes añadir tu foto cuando la tengas en tu colección.</p>` : ''; })()}
        ${p ? '' : '<p class="stampnote">Esta variante no tiene precio automático. Al añadirla puedes escribir tu valor.</p>'}
        ${p?.sugg != null ? suggestBox(p) : ''}
        ${pctBox(p, coll.find(x => x.key === `${lang}:${card.id}:${sel}`) || null)}
        ${p ? `<table class="ptable">
          <tr><td>Desde (oferta más barata)</td><td>${eur(p?.low)}</td></tr>
          <tr class="main"><td>Tendencia de precio</td><td>${eur(p?.trend)}</td></tr>
          <tr><td>Precio medio de venta</td><td>${eur(p?.avg)}</td></tr>
          <tr><td>Media 30 días</td><td>${eur(p?.avg30)}</td></tr>
          <tr><td>Media 7 días</td><td>${eur(p?.avg7)}</td></tr>
          <tr><td>Media 1 día</td><td>${eur(p?.avg1)}</td></tr>
        </table>` : ''}
        <p class="stats">Variante elegida (toca otra para cambiar).${p?.updated ? ' Actualizado: ' + new Date(p.updated).toLocaleDateString('es-ES') : ''}</p>
        ${gradedBox(lang, card.id, card.name, card.set?.name, card.localId)}
        ${buyLinks(`${card.name} ${card.localId} pokemon`)}
        <div class="vlist">${variants.map(v => `<button class="vopt ${v.variantId === sel ? 'sel' : ''}" data-v="${esc(v.variantId)}"><span>${esc(variantLabel(v) || 'normal')}</span><b>${priceTxt(card, v.variantId)}</b></button>`).join('')}</div>
        <div class="form">
          <p class="stats">Si salió de un sobre, déjalo vacío (cuenta 0 €). Si quieres, pon lo que te costó el sobre repartido entre sus cartas.</p>
          <label>Cantidad<input id="buyQty" type="number" min="1" inputmode="numeric" value="${esc(form.qty)}"></label>
          <label>Precio pagado por carta (€)<input id="buyCost" type="text" inputmode="decimal" placeholder="vacío = salió de un sobre (0 €)" value="${esc(form.cost)}"></label>
          <label>Fecha de compra<input id="buyDate" type="date" value="${esc(form.date)}"></label>
          ${p?.sugg != null ? `<button type="button" class="ghost" id="useSugg">Usar la media de ventas (${eur(p.sugg)})</button>` : `<label>Valor actual por carta (€) · sin precio automático<input id="buyManual" type="text" inputmode="decimal" placeholder="ej. 5" value="${esc(form.manual)}"></label>`}
        </div>
        <button class="primary" id="addBtn">Añadir a mi colección</button>
        <button class="ghost" id="wishBtn" type="button">♡ Añadir a mi lista de deseos</button>
        <p class="msg">Precios de Cardmarket en EUR, vía TCGdex, sin distinguir estado ni vendedor. La <b>media de ventas</b> pondera las medias de 1, 7 y 30 días (más peso a 7 días) y mezcla todos los idiomas; para el precio en tu idioma, ábrela en Cardmarket. Es una estimación, no el precio de una venta concreta.</p>`;
      document.querySelectorAll('.vopt').forEach(b => b.onclick = () => { sel = b.dataset.v; draw(); });
      for (const [id, k] of [['buyQty', 'qty'], ['buyCost', 'cost'], ['buyDate', 'date'], ['buyManual', 'manual']]) {
        if ($(id)) $(id).oninput = $(id).onchange = () => { form[k] = $(id).value; };
      }
      if ($('useSugg')) $('useSugg').onclick = () => { form.cost = numStr(p.sugg); $('buyCost').value = form.cost; };
      $('addBtn').onclick = () => {
        const qty = Math.max(1, parseInt(form.qty, 10) || 1), cost = parseNum(form.cost), date = form.date || today();
        addCardToColl(card, lang, sel, qty, cost, date, parseNum(form.manual));
        $('addBtn').textContent = 'Añadida ✓';
      };
      $('wishBtn').onclick = () => addWishCard(card, lang, sel);
      bindGraded(lang, card.id);
      bindPctBox(coll.find(x => x.key === `${lang}:${card.id}:${sel}`) || null);
      const bigImg = document.querySelector('.detail img');
      if (bigImg) { bigImg.style.cursor = 'zoom-in'; bigImg.onclick = () => openLightbox(bigImg.currentSrc || bigImg.src); }
    };
    draw();
  } catch (e) {
    console.error(e);
    $('sheetContent').innerHTML = '<p class="msg">No se pudo cargar la carta.</p>';
  }
}
function openSheet(html) { buyQOwner = null; $('sheetContent').innerHTML = html; $('sheet').hidden = false; }
$('sheetClose').onclick = () => { $('sheet').hidden = true; if (saveTimer) { clearTimeout(saveTimer); save(); } if (!$('viewColl').hidden) renderColl(); };
$('sheet').onclick = e => { if (e.target === $('sheet')) $('sheetClose').onclick(); };


// ---------- Gráficos ----------
const TOTAL_KEY = 'tcg-total-history-v1';
let totalHist = [];
try { totalHist = JSON.parse(localStorage.getItem(TOTAL_KEY)) || []; } catch { totalHist = []; }
let valMode = localStorage.getItem('tcg-valmode') || 'sugg'; // 'sugg' | 'trend' | 'low' | 'ref'
let condMult = COND_DEFAULT_MULT_INIT();
try { Object.assign(condMult, JSON.parse(localStorage.getItem('tcg-cond-mult')) || {}); } catch {}
let condAdjust = localStorage.getItem('tcg-cond-adjust') === '1';
function COND_DEFAULT_MULT_INIT() { return { MT: 1, NM: 1, EX: 0.9, GD: 0.8, LP: 0.7, PL: 0.5, PO: 0.3 }; }
const cur = c => {
  const base = baseVal(c);
  return condAdjust && c.cond && base != null ? Math.round(base * (condMult[c.cond] ?? 1) * 100) / 100 : base;   // opcional: ajustar por estado
};
// Precio base de una carta según el modo elegido. "ref" = el precio que miras tú en Cardmarket (filtrado por idioma).
function baseVal(c) {
  const auto = valMode === 'trend' ? c.price : valMode === 'low' ? (c.low ?? c.sugg ?? c.price) : (c.sugg ?? c.price);
  return (valMode === 'ref' && c.ref != null ? c.ref : auto) ?? c.ref ?? c.manual ?? null;
}
const prv = c => (valMode === 'sugg' ? c.prevSugg : valMode === 'trend' ? c.prevPrice : null);
function collTotal() { return coll.reduce((a, c) => a + (cur(c) ?? 0) * c.qty, 0) + prods.reduce((a, p) => a + (p.value ?? 0) * p.qty, 0); }
function pushTotalHistory() {
  const now = Date.now(), t = Math.round(collTotal() * 100) / 100;
  const last = totalHist[totalHist.length - 1];
  const sameDay = last && new Date(last[0]).toDateString() === new Date(now).toDateString();
  if (sameDay) totalHist[totalHist.length - 1] = [now, t]; else totalHist.push([now, t]);
  totalHist = totalHist.slice(-365);
  localStorage.setItem(TOTAL_KEY, JSON.stringify(totalHist));
}
// points: [[etiqueta, valor], ...]
function lineChart(points) {
  const pts = points.filter(p => p[1] != null);
  if (pts.length < 2) return '<p class="msg">Aún no hay datos suficientes. Se irá rellenando cada vez que abras la app.</p>';
  const W = 320, H = 150, P = 28;
  const vals = pts.map(p => p[1]);
  let min = Math.min(...vals), max = Math.max(...vals);
  if (min === max) { min -= 1; max += 1; }
  const x = i => P + (i * (W - 2 * P)) / (pts.length - 1);
  const y = v => H - P - ((v - min) / (max - min)) * (H - 2 * P);
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p[1]).toFixed(1)}`).join(' ');
  const up = vals[vals.length - 1] >= vals[0];
  const col = up ? '#3ddc84' : '#ff5d5d';
  const dots = pts.map((p, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(p[1]).toFixed(1)}" r="3" fill="${col}"/>`).join('');
  const first = pts[0], lastp = pts[pts.length - 1];
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Gráfico de precios">
    <text x="${P}" y="12" fill="#8f9ab0" font-size="10">máx ${eur(max)}</text>
    <text x="${P}" y="${H - 14}" fill="#8f9ab0" font-size="10">mín ${eur(min)}</text>
    <path d="${path}" fill="none" stroke="${col}" stroke-width="2.5" stroke-linejoin="round"/>${dots}
    <text x="${P}" y="${H - 2}" fill="#8f9ab0" font-size="10">${esc(first[0])}</text>
    <text x="${W - P}" y="${H - 2}" fill="#8f9ab0" font-size="10" text-anchor="end">${esc(lastp[0])}</text></svg>`;
}
const dayLabel = t => new Date(t).toLocaleDateString('es-ES', { day: '2-digit', month: 'short' });

function openTotalChart() {
  openSheet(`<h2>Evolución de mi colección</h2>${lineChart(totalHist.map(p => [dayLabel(p[0]), p[1]]))}
    <p class="msg">Un punto por día en que abres la app.</p>`);
}
function purchaseHtml(c) {   // precio de compra (lo que pagaste)
  const u = unitCost(c), pl = profitOf(c, cur(c)), noMkt = c.sugg == null && c.price == null;
  return `<div class="sugbox"><div class="stats"><b>Precio de compra</b> · ${c.qty} ud.</div>
    <div class="form"><label>Lo que pagaste por carta (€)<input id="ecCost" type="text" inputmode="decimal" value="${u != null ? numStr(u) : ''}" placeholder="vacío = salió de un sobre (0 €)"></label></div>
    ${noMkt ? `<div class="form"><label>Valor actual por carta (€) · sin precio automático<input id="ecManual" type="text" inputmode="decimal" value="${c.manual != null ? numStr(c.manual) : ''}" placeholder="ej. 5"></label></div>` : ''}
    ${pl != null ? `<div class="stats">Beneficio / pérdida actual: ${plHtml(pl)}</div>` : ''}
    <button class="primary" id="ecSave">Guardar</button></div>`;
}
function sellHtml() {
  return `<div class="sugbox"><div class="stats"><b>📸 Fotos de tu carta (para vender)</b></div><div id="ecPhotos"></div></div>
    <div class="sugbox"><div class="stats"><b>Vender la carta</b> · prepara el anuncio (título, descripción y precio)</div>
    <div class="copyrow"><button class="ghost" data-sell="wallapop" type="button">Wallapop</button><button class="ghost" data-sell="vinted" type="button">Vinted</button><button class="ghost" data-sell="ebay" type="button">eBay</button></div></div>`;
}
function moreHtml(c) {   // el resto, plegado al final
  return `<details class="backup"><summary>Más opciones (estado, mi foto, compras, quitar)</summary>
    <button class="ghost" id="ecCond">🔎 Estado: ${c.cond ? esc(COND_LABEL[c.cond]) : 'sin evaluar'} · evaluar</button>
    <div class="form"><label>Mi foto de esta carta<input id="ecPhoto" type="file" accept="image/*"></label></div>
    ${c.photo ? `<img class="prodPrev" src="${esc(c.photo)}" alt=""><button class="ghost" id="ecPhotoDel">Quitar mi foto</button>` : ''}
    ${(c.buys || []).length ? `<div class="stats" style="margin-top:8px">Registro de compras:<br>${c.buys.map(b => `${esc(b.date)} · ${esc(b.qty)} ud · ${b.cost != null ? eur(b.cost) : 'sin precio'}`).join('<br>')}</div>` : ''}
    <button class="danger" id="ecDel" style="margin-top:8px">Quitar de mi colección</button></details>`;
}
async function openCardChart(c) {
  const head0 = `<h2>${esc(c.name)}</h2><p class="stats">${esc(c.set)} · ${LANGS[c.lang]} · ${esc(c.variant)}</p>`;
  openSheet(head0 + '<p class="msg">Cargando…</p>');
  let card = null;
  try { card = await getCard(c.lang, c.id); } catch {}
  const bigSrc = c.photo || (card ? cardImage(card, 'high') : null) || c.image;
  const fb = card ? tcgpImg(tcgpId(card)) : null;
  const photo = bigSrc ? `<img class="sheetImg" src="${esc(bigSrc)}" alt="" ${fb ? `onerror="this.onerror=null;this.src='${esc(fb)}'"` : ''}>` : '';
  const vs = card ? cardVariants(card) : [];
  const owned = v => coll.find(x => x.key === `${c.lang}:${c.id}:${v.variantId}`)?.qty || 0;
  const p = card ? priceOf(card, c.variantId) : { low: c.low, sugg: c.sugg, trend: c.trend };
  const cmBtn = cmButton(p?.idProduct, c.lang, c.cond);
  const q = c.buyQ || `${c.name} ${String(c.id).split('-').pop()} pokemon`;
  buyQOwner = c;
  $('sheetContent').innerHTML = `${photo}
    ${cmBtn}
    ${head0}
    ${purchaseHtml(c)}
    ${pctBox(p, c)}
    ${gradedBox(c.lang, c.id, c.name, c.set, String(c.id).split('-').pop())}
    ${buyLinks(q, 'Buscar la carta')}
    ${sellHtml()}
    ${vs.length > 1 ? `<h3>Variantes de esta carta</h3><div class="vlist">${vs.map(v => `<div class="vopt"><span>${esc(variantLabel(v) || 'normal')}${owned(v) ? ` <small class="stats">(tienes ×${owned(v)})</small>` : ''}</span>
      <span><b>${priceTxt(card, v.variantId)}</b> <button type="button" class="addv" data-v="${esc(v.variantId)}">+</button></span></div>`).join('')}</div>` : ''}
    ${moreHtml(c)}`;
  document.querySelectorAll('.addv').forEach(b => b.onclick = () => {
    addCardToColl(card, c.lang, b.dataset.v);
    toast(`Añadida: ${card.name}`);
    openCardChart(c);
  });
  bindGraded(c.lang, c.id);
  bindPctBox(c);
  const si = document.querySelector('.sheetImg');
  if (si) si.onclick = () => openLightbox(si.currentSrc || si.src);
  const storeBuy = () => {
    const v = parseNum($('ecCost').value);
    if (v == null) { c.costQty = 0; c.costTotal = 0; } else { c.costQty = c.qty; c.costTotal = v * c.qty; }
    if ($('ecManual')) c.manual = parseNum($('ecManual').value);
  };
  $('ecCost').oninput = () => { storeBuy(); saveSoon(); };
  if ($('ecManual')) $('ecManual').oninput = () => { storeBuy(); saveSoon(); };
  $('ecSave').onclick = () => { storeBuy(); save(); renderColl(); $('ecSave').textContent = 'Guardado ✓'; };
  $('ecPhoto').onchange = async e => {
    const f = e.target.files[0];
    if (!f) return;
    try { c.photo = await resizeImage(f, 500); save(); renderColl(); openCardChart(c); } catch { alert('No se pudo leer la foto.'); }
  };
  if ($('ecPhotoDel')) $('ecPhotoDel').onclick = () => { c.photo = null; save(); renderColl(); openCardChart(c); };
  $('ecCond').onclick = () => openCondition(c);
  document.querySelectorAll('[data-sell]').forEach(b => b.onclick = () => openSell(c, 'card', b.dataset.sell));
  mountPhotos($('ecPhotos'), c.key, c.name);
  $('ecDel').onclick = () => {
    if (confirm('¿Quitar esta carta de tu colección?')) { coll = coll.filter(x => x !== c); phDelAll(c.key); save(); renderColl(); $('sheet').hidden = true; }
  };
}


// ---------- Fotos de tu carta para vender (se guardan en el móvil, no en la nube) ----------
// Se guardan en la memoria del navegador (IndexedDB), que admite muchas más fotos que el resto de datos de la app.
const PH_DB = 'tcg-photos', PH_STORE = 'photos', PH_MAX = 8;
function phDB() {
  return new Promise((res, rej) => {
    if (typeof indexedDB === 'undefined') return rej(new Error('sin IndexedDB'));
    const r = indexedDB.open(PH_DB, 1);
    r.onupgradeneeded = () => { const s = r.result.createObjectStore(PH_STORE, { keyPath: 'id' }); s.createIndex('item', 'item'); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
const idbReq = rq => new Promise((res, rej) => { rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error); });
async function phList(item) { const db = await phDB(); const l = await idbReq(db.transaction(PH_STORE).objectStore(PH_STORE).index('item').getAll(item)); return l.sort((a, b) => a.t - b.t); }
async function phAdd(item, blob) { const db = await phDB(); await idbReq(db.transaction(PH_STORE, 'readwrite').objectStore(PH_STORE).put({ id: item + '#' + Date.now() + Math.random().toString(36).slice(2, 5), item, blob, t: Date.now() })); }
async function phDel(id) { const db = await phDB(); await idbReq(db.transaction(PH_STORE, 'readwrite').objectStore(PH_STORE).delete(id)); }
async function phDelAll(item) { try { for (const p of await phList(item)) await phDel(p.id); } catch {} }
function resizeToBlob(file, max = 1600, q = 0.85) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      c.toBlob(b => (b ? res(b) : rej(new Error('No se pudo procesar la foto'))), 'image/jpeg', q);
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('No se pudo leer la foto')); };
    img.src = url;
  });
}
function openGallery(urls) {   // por si el móvil no deja compartir archivos: se ven las fotos y se guardan manteniendo pulsado
  const d = document.createElement('div'); d.className = 'lightbox gallery';
  d.innerHTML = `<div class="galIn"><p>Mantén pulsada cada foto y elige <b>Guardar en Fotos</b>. Toca fuera para cerrar.</p>${urls.map(u => `<img src="${esc(u)}" alt="">`).join('')}</div>`;
  d.onclick = e => { if (e.target === d) d.remove(); };
  document.body.appendChild(d);
}
async function mountPhotos(box, item, name) {
  const slug = String(name || 'carta').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'carta';
  const draw = async () => {
    let list;
    try { list = await phList(item); } catch { box.innerHTML = '<p class="stats">Este navegador no permite guardar fotos aquí.</p>'; return; }
    const urls = list.map(p => URL.createObjectURL(p.blob));
    box.innerHTML = `<div class="photoRow">${list.map((p, i) => `<div class="ph"><img src="${urls[i]}" alt="" data-i="${i}"><button class="phDel" data-id="${esc(p.id)}" type="button" aria-label="Quitar foto">✕</button></div>`).join('') || '<p class="stats">Aún no hay fotos.</p>'}</div>
      <div class="copyrow" style="grid-template-columns:1fr 1fr"><label class="ghost phBtn">📷 Hacer foto<input class="phCam" type="file" accept="image/*" capture="environment" hidden></label><label class="ghost phBtn">🖼 Elegir fotos<input class="phGal" type="file" accept="image/*" multiple hidden></label></div>
      ${list.length ? '<button class="ghost phShare" type="button">📤 Pasar estas fotos al móvil / enviar</button>' : ''}
      <p class="stats phMsg">${list.length ? `${list.length} de ${PH_MAX} fotos. ` : ''}Se guardan solo en este dispositivo (no se sincronizan).</p>`;
    box.querySelectorAll('.ph img').forEach(im => { im.onclick = () => openLightbox(im.src); });
    box.querySelectorAll('.phDel').forEach(b => { b.onclick = async () => { if (confirm('¿Quitar esta foto?')) { await phDel(b.dataset.id); draw(); } }; });
    const add = async files => {
      const room = PH_MAX - list.length;
      if (!files.length) return;
      if (room <= 0) { toast(`Máximo ${PH_MAX} fotos`); return; }
      const msg = box.querySelector('.phMsg'); if (msg) msg.textContent = 'Guardando fotos…';
      try { for (const f of [...files].slice(0, room)) await phAdd(item, await resizeToBlob(f)); if (files.length > room) toast(`Solo caben ${PH_MAX} fotos`); }
      catch (e) { toast(e.message || 'No se pudo guardar la foto'); }
      draw();
    };
    box.querySelector('.phCam').onchange = e => { add(e.target.files); e.target.value = ''; };
    box.querySelector('.phGal').onchange = e => { add(e.target.files); e.target.value = ''; };
    const sh = box.querySelector('.phShare');
    if (sh) sh.onclick = async () => {   // se usan las fotos ya cargadas para que iPhone acepte el gesto
      const files = list.map((p, i) => new File([p.blob], `${slug}-${i + 1}.jpg`, { type: 'image/jpeg' }));
      try { if (navigator.canShare?.({ files })) { await navigator.share({ files, title: name }); return; } }
      catch (e) { if (e && e.name === 'AbortError') return; }
      openGallery(urls);
    };
  };
  await draw();
}

// ---------- Vender en Wallapop (prepara el anuncio; tú subes fotos y publicas) ----------
const COND_CARD = ['Near Mint (NM)', 'Mint (MT)', 'Excelente (EX)', 'Buena (GD)', 'Poco jugada (LP)', 'Jugada (PL)', 'Mala (PO)'];
const COND_PROD = ['Nuevo, sellado', 'Abierto', 'Sellado con daños leves en la caja'];
const LANG_NAME = { es: 'Español', en: 'Inglés', ja: 'Japonés', fr: 'Francés', de: 'Alemán', it: 'Italiano', pt: 'Portugués', otro: '' };
const WALLA_MARGINS = [0, 5, 10, 15, 20, 25, 30, 35, 40, 50];
const SALE_LINES_KEY = 'tcg-sale-lines';
let saleLines = ['Precio negociable.', 'Envío bien protegido.'];
try { const v = JSON.parse(localStorage.getItem(SALE_LINES_KEY)); if (Array.isArray(v)) saleLines = v; } catch {}
function copyNow(text) { // copia sin esperar, para no perder el permiso del toque antes de abrir otra página
  const legacy = () => {
    const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select();
    try { document.execCommand('copy'); } catch {} t.remove();
  };
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).catch(legacy); else legacy();
}
async function copyText(text, btn) {
  const old = btn.textContent;
  try { await navigator.clipboard.writeText(text); }
  catch {
    const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select();
    try { document.execCommand('copy'); } catch {} t.remove();
  }
  btn.textContent = '✓ Copiado';
  setTimeout(() => { btn.textContent = old; }, 1500);
}
const SELL_SITES = {
  wallapop: ['Wallapop', 'https://es.wallapop.com/app/catalog/upload'],
  vinted: ['Vinted', 'https://www.vinted.es/items/new'],
  ebay: ['eBay', 'https://www.ebay.es/sl/prelist/suggest']
};
function openSell(it, kind, site = 'wallapop') {
  const [siteName, siteUrl] = SELL_SITES[site] || SELL_SITES.wallapop;
  const isCard = kind === 'card';
  const base = isCard ? (it.ref ?? it.sugg ?? it.price ?? it.manual) : it.value;
  const conds = isCard ? COND_CARD : COND_PROD;
  const st = { cond: (isCard && it.cond && COND_LABEL[it.cond]) || conds[0], margin: 25 }; // siempre +25 % por defecto; se puede cambiar en cada anuncio
  const num = isCard ? String(it.id).split('-').pop() : '';
  const calcPrice = () => (base != null ? Math.max(0.5, Math.round(base * (1 + st.margin / 100) * 2) / 2) : null);
  const mkTitle = () => (isCard
    ? `${it.name} ${num} ${it.set} Pokémon TCG ${LANGS[it.lang]}`
    : `${it.name} Pokémon TCG ${LANG_NAME[it.lang] || ''}`.trim());
  const mkDesc = () => (isCard
    ? [`Carta Pokémon TCG: ${it.name}`, `Colección: ${it.set}`, `Número: ${num}`, `Idioma: ${LANG_NAME[it.lang]}`, `Variante: ${it.variant}`, `Estado: ${st.cond}`,
        it.qty > 1 ? `Unidades disponibles: ${it.qty}` : null, ...saleLines]
    : [`Producto Pokémon TCG: ${it.name}`, `Tipo: ${it.type}`, it.lang && it.lang !== 'otro' ? `Idioma: ${LANG_NAME[it.lang]}` : null, `Estado: ${st.cond}`,
        it.qty > 1 ? `Unidades disponibles: ${it.qty}` : null, it.note || null, ...saleLines]
  ).filter(Boolean).join('\n');
  openSheet(`<h2>Vender en ${siteName}</h2>
    <p class="stats">${siteName} no deja publicar desde otra app. Aquí tienes el anuncio preparado: pasas las fotos al móvil, copias cada campo y publicas.</p>
    <div class="sugbox"><div class="stats"><b>1 · Fotos de tu carta</b></div><div id="wPhotos"></div></div>
    <div class="form">
      <label>Estado<select id="wCond">${conds.map(c => `<option>${esc(c)}</option>`).join('')}</select></label>
      <label>Margen de negociación sobre el ${isCard ? (it.ref != null ? 'precio de Cardmarket que apuntaste' : 'la media de ventas') : 'valor que pusiste'}<select id="wMargin">${WALLA_MARGINS.map(m => `<option value="${m}" ${m === st.margin ? 'selected' : ''}>+${m}%</option>`).join('')}</select></label>
      <div class="stats" id="wBase"></div>
      <label>Precio del anuncio (€)<input id="wPrice" type="text" inputmode="decimal"></label>
      <label>Título <span id="wTLen" class="stats"></span><input id="wTitle" type="text"></label>
      <label>Descripción<textarea id="wDesc" rows="9"></textarea></label>
      <label>Mis frases fijas (una por línea; se guardan para todos tus anuncios)<textarea id="wLines" rows="3">${esc(saleLines.join('\n'))}</textarea></label>
    </div>
    <div class="copyrow"><button class="ghost" id="wCopyT">Copiar título</button><button class="ghost" id="wCopyD">Copiar descripción</button><button class="ghost" id="wCopyP">Copiar precio</button></div>
    <button class="primary" id="wOpen">Copiar título y abrir ${siteName} ↗</button>
    <p class="msg">Al abrir ${siteName}, pega el título y rellena el resto. Vuelve aquí para copiar la descripción y el precio. Sube fotos reales de tu carta, no las de internet. Cambiar el estado vuelve a generar el título y la descripción. El enlace puede abrirse en el navegador en vez de en su app.</p>`);
  const fill = (what) => {
    const pr = calcPrice();
    $('wBase').textContent = base != null ? `Base: ${eur(base)} + ${st.margin}% = ${eur(pr)}` : 'Sin precio base: escribe tú el precio.';
    if (what.price) $('wPrice').value = pr != null ? numStr(pr) : '';
    if (what.text) { $('wTitle').value = mkTitle(); $('wDesc').value = mkDesc(); }
    $('wTLen').textContent = `(${$('wTitle').value.length} caracteres)`;
  };
  fill({ price: true, text: true });
  $('wLines').onchange = () => { saleLines = $('wLines').value.split('\n').map(x => x.trim()).filter(Boolean); localStorage.setItem(SALE_LINES_KEY, JSON.stringify(saleLines)); fill({ text: true }); };
  mountPhotos($('wPhotos'), isCard ? it.key : 'p:' + it.id, it.name);
  $('wCond').onchange = () => { st.cond = $('wCond').value; fill({ text: true }); };
  $('wMargin').onchange = () => { st.margin = parseInt($('wMargin').value, 10); fill({ price: true }); };
  $('wTitle').oninput = () => { $('wTLen').textContent = `(${$('wTitle').value.length} caracteres)`; };
  $('wCopyT').onclick = e => copyText($('wTitle').value, e.target);
  $('wCopyD').onclick = e => copyText($('wDesc').value, e.target);
  $('wCopyP').onclick = e => copyText($('wPrice').value, e.target);
  $('wOpen').onclick = () => {
    copyNow($('wTitle').value);
    $('wOpen').textContent = `✓ Título copiado. Abriendo ${siteName}…`;
    window.open(siteUrl, '_blank', 'noopener');
  };
}

// ---------- Colección ----------
function deltaHtml(cur, prev) {
  if (cur == null || prev == null || cur === prev) return '<span class="flat">—</span>';
  const d = cur - prev, pct = prev ? (d / prev) * 100 : 0;
  return `<span class="${d > 0 ? 'up' : 'down'}">${d > 0 ? '▲' : '▼'} ${eur(Math.abs(d))} (${pct.toFixed(1)}%)</span>`;
}
function renderTotals() {
  let tot = 0, prev = 0, anyPrev = false;
  for (const c of coll) {
    tot += (cur(c) ?? 0) * c.qty;
    if (prv(c) != null) anyPrev = true;
    prev += (prv(c) ?? cur(c) ?? 0) * c.qty;
  }
  $('totalValue').textContent = eur(tot + prodTotal());
  $('totalDelta').innerHTML = anyPrev && tot !== prev ? deltaHtml(tot, prev) + ' (cartas) desde la última actualización' : '';
  const n = coll.reduce((a, c) => a + c.qty, 0) + prods.reduce((a, p) => a + p.qty, 0);
  $('collCount').textContent = n ? `(${n})` : '';
}
function renderSummary() {
  let invested = 0, valueBought = 0;
  for (const c of coll) { invested += paidTotal(c); valueBought += (cur(c) ?? 0) * c.qty; }
  for (const p of prods) { invested += paidTotal(p); valueBought += (p.value ?? 0) * p.qty; }
  if (!coll.length && !prods.length) { $('summary').innerHTML = ''; return; }
  const pl = valueBought - invested, pct = invested > 0 ? (pl / invested) * 100 : null;
  $('summary').innerHTML = `<div class="sugbox"><div class="stats">Lo que no tiene precio pagado cuenta como salido de un sobre (0 €).</div>
    <div class="pl"><span>Invertido</span><b>${eur(invested)}</b></div>
    <div class="pl"><span>Valor actual</span><b>${eur(valueBought)}</b></div>
    <div class="pl"><span>Beneficio / pérdida</span><b>${plHtml(pl)}${pct == null ? '' : ` (${pct > 0 ? '+' : ''}${pct.toFixed(1)}%)`}</b></div></div>`;
}
const costLine = (it, unitVal) => `<br><small>${paidTotal(it) > 0 ? `Pagado ${eur(paidTotal(it) / it.qty)} c/u` : 'De sobre (0 €)'} · ${plHtml(profitOf(it, unitVal))}</small>`;
function shrinkQty(it, delta) {
  const avg = unitCost(it);
  it.qty += delta;
  if (it.qty > 0 && it.costQty > it.qty) { it.costQty = it.qty; it.costTotal = avg * it.qty; }
}
let collTab = 'cards';
const collFilter = () => norm($('collQ').value.trim());
function setCollTab(t) {
  collTab = t;
  if (typeof shareSel !== 'undefined' && shareSel.size) { shareSel.clear(); updateShareBar(); }
  $('cTabCards').classList.toggle('on', t === 'cards'); $('cTabProds').classList.toggle('on', t === 'prods');
  $('collCards').hidden = t !== 'cards'; $('collProds').hidden = t !== 'prods';
  $('collQ').placeholder = t === 'cards' ? 'Buscar en mis cartas (nombre, colección, estado…)' : 'Buscar en mis productos sellados…';
  renderColl();
}
function renderColl() {
  renderTotals();
  renderSummary();
  $('cCountCards').textContent = coll.length ? `(${coll.reduce((a, c) => a + c.qty, 0)})` : '';
  $('cCountProds').textContent = prods.length ? `(${prods.reduce((a, p) => a + p.qty, 0)})` : '';
  const fq = collFilter();
  const cardMatch = c => !fq || norm([c.name, c.set, c.variant, c.id, c.cond, LANG_NAME[c.lang], c.note].filter(Boolean).join(' ')).includes(fq);
  const box = $('collList');
  box.className = 'grid';
  const shownCards = coll.filter(cardMatch);
  if (!coll.length) { box.className = ''; box.innerHTML = '<p class="msg">Aún no tienes cartas. Búscalas y añádelas.</p>'; }
  else if (!shownCards.length) { box.className = ''; box.innerHTML = `<p class="msg">Ninguna carta coincide con "${esc($('collQ').value.trim())}".</p>`; }
  else {
    box.innerHTML = '';
    for (const c of [...shownCards].sort((a, b) => (cur(b) ?? 0) * b.qty - (cur(a) ?? 0) * a.qty)) {
      const el = document.createElement('div');
      el.className = 'card collcard';
      const pl = profitOf(c, cur(c));
      const pct = pl != null && paidTotal(c) > 0 ? (pl / paidTotal(c)) * 100 : null;
      const d = cur(c) != null && prv(c) != null && cur(c) !== prv(c) ? ((cur(c) - prv(c)) / prv(c)) * 100 : null;
      const paid = paidTotal(c) > 0;
      const costBlock = `<div class="pl sep"><span>Pagado c/u</span><b>${paid ? eur(paidTotal(c) / c.qty) : 'de sobre (0 €)'}</b></div>
           <div class="pl"><span>Beneficio</span><b>${plHtml(pl)}</b></div>
           <div class="pl"><span>Rentabilidad</span><b>${pct == null ? '—' : `<span class="${pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat'}">${pct > 0 ? '+' : ''}${pct.toFixed(1)}%</span>`}</b></div>`;
      const hasMkt = c.sugg != null || c.price != null;
      const imgSrc = c.photo || c.image;
      el.innerHTML = `${imgSrc ? `<img loading="lazy" src="${esc(imgSrc)}" alt="">` : '<div class="noimg">Sin imagen</div>'}
        <div class="nm">${esc(c.name)} <span class="badge">×${c.qty}</span></div>
        <div class="sub"><b class="setname">${esc(c.set)}</b><br>${esc(String(c.id).split('-').pop())} · ${LANGS[c.lang]} · ${esc(c.variant)}</div>
        <div class="pr">
          ${hasMkt ? `<div class="pl"><span>Desde</span><b>${eur(c.low)}</b></div>
          <div class="pl"><span>Tendencia</span><b>${eur(c.trend ?? c.price)}</b></div>
          <div class="pl sg"><span>Media ventas</span><b>${eur(c.sugg ?? c.price)}</b></div>`
          : `<div class="pl sg"><span>Valor (tú)</span><b>${c.manual != null ? eur(c.manual) : 'sin valor'}</b></div><div class="pl"><span>Sin precio automático</span></div>`}
          ${d != null ? `<div class="pl"><span>Cambio</span><b><span class="${d > 0 ? 'up' : 'down'}">${d > 0 ? '▲' : '▼'} ${Math.abs(d).toFixed(1)}%</span></b></div>` : ''}
          ${c.ref != null ? `<div class="pl sg"><span>Mi Cardmarket</span><b>${eur(c.ref)}</b></div>` : ''}
          ${c.cond ? `<div class="pl sep"><span>Estado</span><b>${esc(c.cond)}${condAdjust ? ` · ×${(condMult[c.cond] ?? 1).toFixed(2)}` : ''}</b></div>` : ''}
          ${costBlock}
          ${(() => { const g = gradedItem(c.lang, c.id); return g && (g.v10 != null || g.v9 != null) ? `<div class="pl sep"><span>PSA 10 · 9</span><b>${g.v10 != null ? eur(g.v10) : '—'} · ${g.v9 != null ? eur(g.v9) : '—'}</b></div>` : ''; })()}
          <div class="pl tot"><span>Total</span><b>${eur((cur(c) ?? 0) * c.qty)}</b></div>
        </div>
        <div class="qty" style="justify-content:center"><button data-a="-">−</button><span>${c.qty}</span><button data-a="+">+</button></div>`;
      const picked = shareMode && shareSel.has(shareKey(c, false));
      if (shareMode) { el.classList.add('selectable'); if (picked) el.classList.add('picked'); el.insertAdjacentHTML('afterbegin', `<span class="tick">${picked ? '✓' : ''}</span>`); const q = el.querySelector('.qty'); if (q) q.hidden = true; }
      const open = () => (shareMode ? toggleShare(c, false) : openCardChart(c));
      el.querySelector('.nm').onclick = open;
      const im = el.querySelector('img, .noimg'); if (im) im.onclick = open;
      el.querySelector('.sub').onclick = open;
      el.querySelector('.pr').onclick = open;
      el.querySelectorAll('.qty button').forEach(b => b.onclick = () => {
        shrinkQty(c, b.dataset.a === '+' ? 1 : -1);
        if (c.qty <= 0) coll = coll.filter(x => x !== c);
        save(); renderColl();
      });
      box.appendChild(el);
    }
  }
  renderProds();
}

// ---------- Productos sellados (ETB, blisters…) ----------
const prodTotal = () => prods.reduce((a, p) => a + (p.value ?? 0) * p.qty, 0);
function renderProds() {
  const box = $('prodList');
  const fq = collFilter(), list = prods.filter(p => !fq || norm([p.name, p.type, LANG_NAME[p.lang] || p.lang, p.note].filter(Boolean).join(' ')).includes(fq));
  if (!prods.length) { box.innerHTML = '<p class="msg">Sin productos. Pulsa "+ Producto" para añadir un ETB, blister, etc.</p>'; return; }
  if (!list.length) { box.innerHTML = `<p class="msg">Ningún producto coincide con "${esc($('collQ').value.trim())}".</p>`; return; }
  box.innerHTML = '';
  for (const p of list) {
    const row = document.createElement('div');
    row.className = 'row';
    row.innerHTML = `${p.photo ? `<img src="${esc(p.photo)}" alt="">` : '<div class="noimg">📦</div>'}
      <div class="info"><b>${esc(p.name)}</b><small>${esc(p.type)} · ${esc(p.lang)}</small><br>
        <small>${p.value != null ? `${eur(p.value)} c/u (valor puesto por ti)` : 'Sin valor actual: toca para ponerlo'}</small>${costLine(p, p.value)}</div>
      <div class="right"><b>${eur((p.value ?? 0) * p.qty)}</b>
        <div class="qty"><button data-a="-">−</button><span>${p.qty}</span><button data-a="+">+</button></div></div>`;
    const picked = shareMode && shareSel.has(shareKey(p, true));
    if (shareMode) { row.classList.add('selectable'); if (picked) row.classList.add('picked'); row.insertAdjacentHTML('afterbegin', `<span class="tick">${picked ? '✓' : ''}</span>`); const q = row.querySelector('.qty'); if (q) q.hidden = true; }
    const openP = () => (shareMode ? toggleShare(p, true) : openProduct(p));
    row.querySelector('.info').onclick = openP;
    const im = row.querySelector('img'); if (im) im.onclick = openP;
    row.querySelectorAll('.qty button').forEach(b => b.onclick = () => {
      shrinkQty(p, b.dataset.a === '+' ? 1 : -1);
      if (p.qty <= 0) prods = prods.filter(x => x !== p);
      save(); renderColl();
    });
    box.appendChild(row);
  }
}
function resizeImage(file, max = 420) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => {
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        res(c.toDataURL('image/jpeg', 0.75));
      };
      img.onerror = rej; img.src = r.result;
    };
    r.onerror = rej; r.readAsDataURL(file);
  });
}
function openProduct(p) {
  const isNew = !p;
  const d = p ? { ...p } : { id: 'p' + Date.now().toString(36), name: '', type: PROD_TYPES[0], lang: 'es', qty: 1, costTotal: 0, costQty: 0, value: null, date: today(), note: '', photo: null, buys: [] };
  const uc = unitCost(d);
  const langs = ['es', 'en', 'ja', 'fr', 'de', 'it', 'pt', 'otro'];
  openSheet(`<h2>${isNew ? 'Nuevo producto' : esc(d.name)}</h2>
    <div class="form">
      <label>Nombre<input id="pName" type="text" value="${esc(d.name)}" placeholder="ej. ETB Fuegos Embrasados"></label>
      <label>Tipo<select id="pType">${PROD_TYPES.map(t => `<option ${t === d.type ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
      <label>Idioma<select id="pLang">${langs.map(l => `<option ${l === d.lang ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label>Cantidad<input id="pQty" type="number" min="1" inputmode="numeric" value="${d.qty}"></label>
      <label>Precio pagado por unidad (€)<input id="pCost" type="text" inputmode="decimal" value="${uc != null ? numStr(uc) : ''}" placeholder="vacío = regalo / de sobre (0 €)"></label>
      ${d.autoValue ? '<p class="stats">Este valor se actualiza solo desde el catálogo (precio de TCGplayer en USD convertido a euros). Si lo cambias a mano, dejará de actualizarse.</p>' : ''}
      <label>Valor actual por unidad (€) · ${d.autoValue ? 'automático' : 'lo pones tú'}<input id="pValue" type="text" inputmode="decimal" value="${d.value != null ? numStr(d.value) : ''}" placeholder="ej. 70"></label>
      <label>Fecha de compra<input id="pDate" type="date" value="${esc(d.date || today())}"></label>
      <label>Notas<input id="pNote" type="text" value="${esc(d.note)}" placeholder="sellado, dónde lo compré…"></label>
      <label>Foto<input id="pPhoto" type="file" accept="image/*"></label>
      <img id="pPrev" class="prodPrev" ${d.photo ? `src="${esc(d.photo)}"` : 'hidden'} alt="">
    </div>
    <button type="button" class="ghost" id="pCm">Buscar precio en Cardmarket ↗</button>
    ${isNew ? '' : '<div class="sugbox"><div class="stats"><b>📸 Fotos de tu producto (para vender)</b></div><div id="pPhotos"></div></div>'}
    <button class="primary" id="pSave">Guardar</button>
    ${isNew ? '' : '<button class="ghost" id="pSell">Vender en Wallapop</button><button class="danger" id="pDel" style="margin-top:8px">Eliminar producto</button>'}
    <p class="msg">Si lo añades desde la búsqueda de productos, el valor sale del catálogo; si lo creas a mano, lo actualizas tú mirando Cardmarket.</p>`);
  $('pPhoto').onchange = async e => {
    const f = e.target.files[0];
    if (!f) return;
    try { d.photo = await resizeImage(f); $('pPrev').src = d.photo; $('pPrev').hidden = false; } catch { alert('No se pudo leer la foto.'); }
  };
  $('pCm').onclick = () => window.open(`https://www.cardmarket.com/es/Pokemon/Products/Search?searchString=${encodeURIComponent($('pName').value.trim())}`, '_blank', 'noopener');
  $('pSave').onclick = () => {
    const name = $('pName').value.trim();
    if (!name) { alert('Ponle un nombre al producto.'); return; }
    const qty = Math.max(1, parseInt($('pQty').value, 10) || 1), cost = parseNum($('pCost').value), val = parseNum($('pValue').value);
    if (d.autoValue && val !== (p ? p.value : null)) d.autoValue = false;   // si tú cambias el valor, deja de ser automático
    Object.assign(d, { name, type: $('pType').value, lang: $('pLang').value, qty, value: val, date: $('pDate').value || today(), note: $('pNote').value.trim() });
    if (cost == null) { d.costQty = 0; d.costTotal = 0; } else { d.costQty = qty; d.costTotal = cost * qty; }
    if (isNew) prods.push(d); else Object.assign(p, d);
    save(); renderColl(); $('sheet').hidden = true;
  };
  if (!isNew) $('pSell').onclick = () => openSell(p, 'prod');
  if (!isNew) mountPhotos($('pPhotos'), 'p:' + p.id, p.name);
  if (!isNew) $('pDel').onclick = () => {
    if (confirm('¿Eliminar este producto?')) { prods = prods.filter(x => x !== p); phDelAll('p:' + p.id); save(); renderColl(); $('sheet').hidden = true; }
  };
}
$('addProdBtn').onclick = () => openProduct(null);
$('cTabCards').onclick = () => setCollTab('cards');
$('cTabProds').onclick = () => setCollTab('prods');
$('collQ').oninput = () => renderColl();

// ---------- Actualización de precios (al abrir la app) ----------
let refreshing = false;
async function refreshPrices() {
  if (refreshing || !coll.length) return;
  refreshing = true;
  const todo = [...coll];
  let done = 0, failed = 0;
  $('refreshMsg').textContent = `Actualizando 0/${todo.length}…`;
  const cache = new Map(); // id+lang -> carta (varias variantes comparten ficha)
  const worker = async () => {
    while (todo.length) {
      const c = todo.shift();
      try {
        const k = c.lang + ':' + c.id;
        if (!cache.has(k)) cache.set(k, api(`/${c.lang}/cards/${encodeURIComponent(c.id)}`));
        const full = await cache.get(k);
        if (!c.image) { const im = cardImage(full); if (im) c.image = im; }
        const p = priceOf(full, c.variantId);
        if (p?.value != null) {
          if (p.value !== c.price) c.prevPrice = c.price;
          if (p.sugg != null && p.sugg !== c.sugg) c.prevSugg = c.sugg ?? null;
          c.price = p.value;
          c.low = p.low ?? null;
          c.trend = p.trend ?? null;
          c.sugg = p.sugg;
          c.updated = Date.now();
          c.history = [...(c.history || []), [Date.now(), p.value]].slice(-60);
        }
      } catch { failed++; }
      $('refreshMsg').textContent = `Actualizando ${++done}/${coll.length}…`;
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  save(); pushTotalHistory(); renderTotals();
  if (!$('viewColl').hidden) renderColl();
  $('refreshMsg').textContent = failed ? `Actualizado con ${failed} errores.` : 'Precios actualizados.';
  refreshing = false;
}
$('refreshBtn').onclick = refreshPrices;
$('valMode').value = valMode;
$('valMode').onchange = () => { valMode = $('valMode').value; localStorage.setItem('tcg-valmode', valMode); renderColl(); };
$('chartBtn').onclick = openTotalChart;

// ---------- Exportar / importar (copia y paso entre dispositivos) ----------
$('pctSave').onclick = () => {
  const v = $('pctList').value.split(/[^0-9.,]+/).map(x => parseNum(x)).filter(x => x != null && x > 0 && x <= 200).map(x => Math.round(x));
  if (!v.length) { $('pctMsg').textContent = 'Escribe al menos un porcentaje, ej. 90, 85, 80, 70.'; return; }
  pcts = [...new Set(v)].sort((a, b) => b - a); localStorage.setItem(PCT_KEY, JSON.stringify(pcts));
  $('pctList').value = pcts.join(', '); $('pctMsg').textContent = 'Guardado ✓';
};
$('pctList').value = pcts.join(', ');
$('exportBtn').onclick = () => {
  const blob = new Blob([JSON.stringify({ app: 'tcg-precios', version: 3, cards: coll, products: prods, wishes: wish, graded }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'coleccion-tcg.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};
$('importFile').onchange = async e => {
  const f = e.target.files[0];
  if (!f) return;
  try {
    const raw = JSON.parse(await f.text());
    const cards = Array.isArray(raw) ? raw : raw.cards, products = Array.isArray(raw) ? [] : (raw.products || []);
    if (!Array.isArray(cards) || cards.some(x => !x.key || !x.id || !x.lang) || products.some(x => !x.id || !x.name)) throw new Error();
    for (const it of cards) {
      const ex = coll.find(x => x.key === it.key);
      if (ex) ex.qty = Math.max(ex.qty, it.qty); else coll.push(it);
    }
    for (const it of products) if (!prods.find(x => x.id === it.id)) prods.push(it);
    for (const it of (Array.isArray(raw) ? [] : (raw.wishes || []))) if (it.key && !wish.find(x => x.key === it.key)) wish.push(it);
    for (const it of (Array.isArray(raw) ? [] : (raw.graded || []))) if (it.key && !graded.find(x => x.key === it.key)) graded.push(it);
    save(); renderColl(); wishCount();
    $('refreshMsg').textContent = 'Colección importada.';
  } catch { $('refreshMsg').textContent = 'Archivo no válido.'; }
  e.target.value = '';
};


// ---------- Cuenta y sincronización entre dispositivos (Supabase) ----------
// La colección se guarda en el móvil y, si has iniciado sesión, también en tu cuenta.
// Al sincronizar se FUSIONAN los cambios de todos tus dispositivos (no se pisan).
const CFG = window.TCG_CONFIG || {};
const CLOUD_ON = !!(CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY);
const SESSION_KEY = 'tcg-session', META_KEY = 'tcg-sync-meta';
const readJSON = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const SKIP_KEY = 'tcg-skip-login';
let session = readJSON(SESSION_KEY, null);
if (!session) { try { session = JSON.parse(sessionStorage.getItem(SESSION_KEY)); if (session) session.persist = false; } catch { session = null; } }
else session.persist = true;
function storeSession() {
  const keep = session.persist !== false;
  (keep ? sessionStorage : localStorage).removeItem(SESSION_KEY);
  (keep ? localStorage : sessionStorage).setItem(SESSION_KEY, JSON.stringify(session));
}
function clearSession() { session = null; localStorage.removeItem(SESSION_KEY); try { sessionStorage.removeItem(SESSION_KEY); } catch {} }
let syncing = false, syncAgain = false, syncTimer = null, lastSync = null;

const CARD_USER = ['key', 'id', 'lang', 'variantId', 'variant', 'qty', 'name', 'set', 'costTotal', 'costQty', 'buys', 'manual', 'photo', 'cond', 'condCheck', 'ref', 'refDate', 'pctSel', 'buyQ'];
const CARD_MARKET = ['image', 'price', 'prevPrice', 'low', 'trend', 'sugg', 'prevSugg', 'updated', 'history'];
const pick = (o, fs) => { const r = {}; for (const f of fs) if (f in o) r[f] = o[f]; return r; };
function hashOf(o) {
  const s = JSON.stringify(o); let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return h + ':' + s.length;
}
const cardHash = c => hashOf(pick(c, CARD_USER));
const prodHash = p => hashOf(Object.fromEntries(Object.keys(p).sort().map(k => [k, p[k]])));

// Fusión de dos copias (función pura, la misma lógica en todos los dispositivos).
const mergeSplit = (userF, marketF) => (L, R) => {
  const base = (R._m || 0) >= (L._m || 0) ? R : L;       // lo que tú editas: gana la edición más reciente
  const mk = (R.updated || 0) > (L.updated || 0) ? R : L; // precios: gana el dato más reciente
  return { ...pick(base, userF), ...pick(mk, marketF), _m: Math.max(L._m || 0, R._m || 0) };
};
const mergeCard = mergeSplit(CARD_USER, CARD_MARKET);
const WISH_USER = ['key', 'kind', 'id', 'lang', 'variantId', 'variant', 'name', 'set', 'catId', 'type', 'group', 'target', 'note', 'added'];
const WISH_MARKET = ['image', 'price', 'sugg', 'low', 'trend', 'updated'];
const mergeWish = mergeSplit(WISH_USER, WISH_MARKET);
const wishHash = w => hashOf(pick(w, WISH_USER));
const mergeProd = (L, R) => ({ ...((R._m || 0) >= (L._m || 0) ? R : L), _m: Math.max(L._m || 0, R._m || 0) });
function mergeLists(L, R, keyFn, mergeItem, prefix, tombs) {
  const map = new Map();
  for (const it of R) map.set(keyFn(it), { r: it });
  for (const it of L) { const k = keyFn(it), e = map.get(k) || {}; e.l = it; map.set(k, e); }
  const out = [];
  for (const [k, e] of map) {
    const item = e.l && e.r ? mergeItem(e.l, e.r) : (e.l || e.r);
    const t = tombs[prefix + k] || 0;
    if (t && t >= (item._m || 0)) continue;   // se borró después de la última edición
    out.push(item);
    if (t) delete tombs[prefix + k];          // se volvió a añadir después: ya no vale el borrado
  }
  return out;
}
function mergeHist(a, b) {
  const m = new Map();
  for (const p of [...(a || []), ...(b || [])]) { const k = new Date(p[0]).toDateString(), e = m.get(k); if (!e || p[0] > e[0]) m.set(k, p); }
  return [...m.values()].sort((x, y) => x[0] - y[0]).slice(-365);
}
function mergeDocs(local, remote) {
  const tombs = { ...(remote.tombs || {}) };
  for (const k of Object.keys(local.tombs || {})) tombs[k] = Math.max(tombs[k] || 0, local.tombs[k]);
  const cards = mergeLists(local.cards, remote.cards || [], c => c.key, mergeCard, 'c:', tombs);
  const products = mergeLists(local.products, remote.products || [], p => p.id, mergeProd, 'p:', tombs);
  const wishes = mergeLists(local.wishes || [], remote.wishes || [], w => w.key, mergeWish, 'w:', tombs);
  const gradedL = mergeLists(local.graded || [], remote.graded || [], g => g.key, mergeProd, 'g:', tombs);
  const limit = Date.now() - 90 * 86400000;
  for (const k of Object.keys(tombs)) if (tombs[k] < limit) delete tombs[k];
  return { v: 3, cards, products, wishes, graded: gradedL, tombs, totalHist: mergeHist(local.totalHist, remote.totalHist) };
}

// Detecta qué ha cambiado en este dispositivo desde la última sincronización.
function stamp(meta) {
  const now = Date.now();
  const seenC = new Set(), seenP = new Set();
  for (const c of coll) { seenC.add(c.key); const h = cardHash(c); if (!meta.c[c.key] || meta.c[c.key].h !== h) meta.c[c.key] = { h, m: now }; }
  for (const p of prods) { seenP.add(p.id); const h = prodHash(p); if (!meta.p[p.id] || meta.p[p.id].h !== h) meta.p[p.id] = { h, m: now }; }
  for (const k of Object.keys(meta.c)) if (!seenC.has(k)) { meta.tomb['c:' + k] = now; delete meta.c[k]; }
  for (const k of Object.keys(meta.p)) if (!seenP.has(k)) { meta.tomb['p:' + k] = now; delete meta.p[k]; }
  const seenW = new Set(), seenG = new Set();
  for (const w of wish) { seenW.add(w.key); const h = wishHash(w); if (!meta.w[w.key] || meta.w[w.key].h !== h) meta.w[w.key] = { h, m: now }; }
  for (const g of graded) { seenG.add(g.key); const h = prodHash(g); if (!meta.g[g.key] || meta.g[g.key].h !== h) meta.g[g.key] = { h, m: now }; }
  for (const k of Object.keys(meta.w)) if (!seenW.has(k)) { meta.tomb['w:' + k] = now; delete meta.w[k]; }
  for (const k of Object.keys(meta.g)) if (!seenG.has(k)) { meta.tomb['g:' + k] = now; delete meta.g[k]; }
}
const emptyMeta = () => ({ uid: session?.uid || null, c: {}, p: {}, w: {}, g: {}, tomb: {} });
function loadMeta() {
  const m = readJSON(META_KEY, null);
  if (!m || m.uid !== (session?.uid || null)) return emptyMeta();
  return { c: m.c || {}, p: m.p || {}, w: m.w || {}, g: m.g || {}, tomb: m.tomb || {}, uid: m.uid };
}

// --- llamadas a Supabase ---
// Aunque en config.js se pegue la dirección con "/rest/v1/" o una barra al final, se usa solo https://xxxx.supabase.co
function cloudBase() {
  try { return new URL(String(CFG.SUPABASE_URL).trim().replace(/^['"]|['"]$/g, '')).origin; }
  catch { throw new Error('La dirección de config.js (SUPABASE_URL) no es válida. Debe ser como https://abcdefgh.supabase.co'); }
}
async function cloudFetch(path, opts = {}) {
  const r = await fetch(cloudBase() + path, {
    ...opts, headers: { apikey: String(CFG.SUPABASE_ANON_KEY).trim(), 'Content-Type': 'application/json', ...(opts.headers || {}) }
  });
  const text = await r.text();
  let body = null; try { body = text ? JSON.parse(text) : null; } catch {}
  if (!r.ok) { const e = new Error(body?.error_description || body?.msg || body?.message || 'HTTP ' + r.status); e.status = r.status; throw e; }
  return body;
}
function setSession(b, keep) {
  const persist = keep ?? session?.persist ?? true;
  session = { persist, access_token: b.access_token, refresh_token: b.refresh_token, expires_at: Math.floor(Date.now() / 1000) + (b.expires_in || 3600), uid: b.user?.id || session?.uid, email: b.user?.email || session?.email };
  storeSession();
}
async function accessToken() {
  if (!session) throw new Error('Sin sesión');
  if (session.expires_at - 60 < Date.now() / 1000) {
    try { setSession(await cloudFetch('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: JSON.stringify({ refresh_token: session.refresh_token }) })); }
    catch (e) { if (e.status === 400 || e.status === 401) clearSession(); throw e; }
  }
  return session.access_token;
}
const cloudRest = async (path, opts = {}) => cloudFetch('/rest/v1/' + path, { ...opts, headers: { Authorization: 'Bearer ' + await accessToken(), ...(opts.headers || {}) } });

async function syncNow() {
  if (!CLOUD_ON || !session) return false;
  if (syncing) { syncAgain = true; return false; }
  syncing = true; setSyncStatus('Sincronizando…');
  try {
    for (let attempt = 0; attempt < 4; attempt++) {
      const fresh = !readJSON(META_KEY, null) || readJSON(META_KEY, null).uid !== session.uid; // primera vez en este dispositivo
      const meta = loadMeta();
      stamp(meta);
      const rows = await cloudRest(`user_data?select=data,version&user_id=eq.${encodeURIComponent(session.uid)}`);
      const row = rows[0] || null;
      // En la primera sincronización, lo que ya está en la nube manda sobre una copia local antigua.
      const inCloudC = new Set((row?.data?.cards || []).map(c => c.key)), inCloudP = new Set((row?.data?.products || []).map(p => p.id));
      const inCloudW = new Set((row?.data?.wishes || []).map(w => w.key)), inCloudG = new Set((row?.data?.graded || []).map(g => g.key));
      const local = {
        cards: coll.map(c => ({ ...c, _m: fresh && inCloudC.has(c.key) ? 0 : meta.c[c.key].m })),
        products: prods.map(p => ({ ...p, _m: fresh && inCloudP.has(p.id) ? 0 : meta.p[p.id].m })),
        wishes: wish.map(w => ({ ...w, _m: fresh && inCloudW.has(w.key) ? 0 : meta.w[w.key].m })),
        graded: graded.map(g => ({ ...g, _m: fresh && inCloudG.has(g.key) ? 0 : meta.g[g.key].m })),
        tombs: meta.tomb, totalHist
      };
      const merged = mergeDocs(local, row?.data || {});
      // aplica lo fusionado en este dispositivo
      meta.c = {}; meta.p = {}; meta.w = {}; meta.g = {};
      coll = merged.cards.map(c => { const { _m, ...it } = c; meta.c[it.key] = { h: cardHash(it), m: _m || 0 }; return it; });
      prods = merged.products.map(p => { const { _m, ...it } = p; meta.p[it.id] = { h: prodHash(it), m: _m || 0 }; return it; });
      wish = merged.wishes.map(w => { const { _m, ...it } = w; meta.w[it.key] = { h: wishHash(it), m: _m || 0 }; return it; });
      graded = merged.graded.map(g => { const { _m, ...it } = g; meta.g[it.key] = { h: prodHash(it), m: _m || 0 }; return it; });
      meta.tomb = merged.tombs; meta.uid = session.uid;
      totalHist = merged.totalHist;
      localStorage.setItem(META_KEY, JSON.stringify(meta));
      localStorage.setItem(TOTAL_KEY, JSON.stringify(totalHist));
      applyingSync = true; save(); applyingSync = false;
      renderTotals(); if (!$('viewColl').hidden) renderColl(); if (!$('viewWish').hidden) renderWish();
      // sube; si otro dispositivo se ha adelantado, repite
      const body = { data: merged, updated_at: new Date().toISOString() };
      let ok;
      if (row) {
        const res = await cloudRest(`user_data?user_id=eq.${encodeURIComponent(session.uid)}&version=eq.${row.version}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ ...body, version: row.version + 1 }) });
        ok = Array.isArray(res) && res.length > 0;
      } else {
        try { await cloudRest('user_data', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ ...body, user_id: session.uid, version: 1 }) }); ok = true; }
        catch (e) { if (e.status === 409) ok = false; else throw e; }
      }
      if (ok) { lastSync = Date.now(); setSyncStatus('☁ Sincronizado ' + new Date(lastSync).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })); return true; }
    }
    setSyncStatus('☁ Hubo cambios a la vez en otro dispositivo. Reintentando más tarde…');
    return false;
  } catch (e) {
    const noNet = e instanceof TypeError;   // fallo de red real
    setSyncStatus(!session ? '☁ Sesión caducada: entra de nuevo en Cuenta'
      : noNet ? '☁ Sin conexión con la nube. Tus datos están a salvo en este móvil.'
      : (e.status === 401 || e.status === 403) ? `☁ La nube rechazó el acceso (${e.message}). Revisa la clave de config.js y las reglas de supabase.sql.`
      : (e.status === 404 || /schema cache|does not exist/i.test(e.message)) ? '☁ Falta crear la tabla en Supabase: ejecuta nube/supabase.sql (SQL Editor > Run). Tus datos están a salvo en este móvil.'
      : `☁ Error de la nube: ${e.message}. Tus datos están a salvo en este móvil.`);
    return false;
  } finally {
    syncing = false;
    if (syncAgain) { syncAgain = false; scheduleSync(); }
  }
}
function scheduleSync() {
  if (!CLOUD_ON || !session) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(syncNow, 2500);
}
function setSyncStatus(msg) { const el = $('syncStatus'); if (el) el.textContent = msg; }
function idleStatus() {
  if (!CLOUD_ON) setSyncStatus('');
  else if (!session) setSyncStatus('☁ Sin cuenta: tus datos solo están en este móvil. Pulsa Cuenta para sincronizar.');
}

// --- pantalla de cuenta ---
const AUTH_ERRORS = { 'Invalid login credentials': 'Email o contraseña incorrectos.', 'User already registered': 'Ese email ya tiene cuenta: pulsa Entrar.', 'Email not confirmed': 'Confirma tu email (te llegó un correo) y vuelve a pulsar Entrar.' };
function openAccount() {
  if (!CLOUD_ON) {
    const why = !window.TCG_CONFIG ? 'La app no ha encontrado el archivo config.js. Comprueba que está subido a GitHub junto a index.html.'
      : !String(CFG.SUPABASE_URL || '').trim() ? 'En config.js, SUPABASE_URL está vacía. Pega entre las comillas la dirección de tu proyecto (https://xxxx.supabase.co).'
      : 'En config.js, SUPABASE_ANON_KEY está vacía. Pega entre las comillas la clave publishable.';
    openSheet(`<h2>Cuenta</h2><p class="msg">La nube aún no está configurada.</p><p class="stampnote">${esc(why)}</p>
      <p class="stats">Para comprobarlo, abre <b>${esc(location.origin + location.pathname.replace(/[^/]*$/, ''))}config.js</b> en el navegador: deben verse tu dirección y tu clave.</p>`);
    return;
  }
  if (session) {
    openSheet(`<h2>Cuenta</h2><p class="stats">Sesión iniciada: <b>${esc(session.email)}</b></p>
      <p class="stats" id="accStat">${esc($('syncStatus').textContent)}</p>
      <button class="primary" id="accSync">Sincronizar ahora</button>
      <button class="danger" id="accOut" style="margin-top:8px">Cerrar sesión (los datos se quedan en este móvil)</button>
      <button class="ghost" id="accDel" style="margin-top:16px;border-color:var(--down);color:var(--down)">Eliminar mi cuenta y mis datos de la nube</button>
      <p class="msg"><a href="privacidad.html" target="_blank" rel="noopener">Privacidad</a> · <a href="terminos.html" target="_blank" rel="noopener">Términos</a></p>`);
    $('accSync').onclick = async () => { $('accSync').textContent = 'Sincronizando…'; await syncNow(); $('accSync').textContent = 'Sincronizar ahora'; $('accStat').textContent = $('syncStatus').textContent; };
    $('accDel').onclick = async () => {
      if (!confirm('¿Eliminar tu cuenta y todos tus datos de la nube? No se puede deshacer.')) return;
      try { await cloudRest('rpc/delete_my_account', { method: 'POST', body: '{}' }); }
      catch (e) { $('accStat').textContent = 'No se pudo eliminar la cuenta: ' + e.message + ' (¿has ejecutado nube/supabase-borrar-cuenta.sql?)'; return; }
      const wipe = confirm('Tu cuenta de la nube se ha eliminado.\n\n¿Borrar también la colección guardada en ESTE dispositivo?\nAceptar = borrar · Cancelar = conservar');
      clearSession(); localStorage.removeItem(META_KEY); localStorage.removeItem(SKIP_KEY);
      if (wipe) { coll = []; prods = []; totalHist = []; localStorage.removeItem(TOTAL_KEY); applyingSync = true; save(); applyingSync = false; renderColl(); }
      idleStatus(); $('sheet').hidden = true; toast('Cuenta eliminada');
    };
    $('accOut').onclick = async () => {
      try { await cloudFetch('/auth/v1/logout', { method: 'POST', headers: { Authorization: 'Bearer ' + session.access_token } }); } catch {}
      clearSession(); localStorage.removeItem(SKIP_KEY); idleStatus(); $('sheet').hidden = true; toast('Sesión cerrada');
    };
    return;
  }
  openSheet(`<h2>Cuenta</h2>
    <p class="stats">Con una cuenta ves la misma colección en todos tus dispositivos. Usa el mismo email y contraseña en cada uno.</p><div id="authBox"></div>`);
  renderAuthForm($('authBox'), async () => { $('sheet').hidden = true; toast('Sesión iniciada'); localStorage.removeItem(SKIP_KEY); await startFlow(); });
}
// Formulario de entrada. La contraseña NUNCA se guarda en la app: se guarda una sesión (un permiso que
// se renueva solo). Para recordar usuario y contraseña, el móvil ofrece guardarlas en su llavero.
function renderAuthForm(box, onDone) {
  box.innerHTML = `<form id="authForm" class="form" autocomplete="on">
    <label>Email<input id="accEmail" name="username" type="email" autocomplete="username" inputmode="email" autocapitalize="none" autocorrect="off"></label>
    <label>Contraseña (mínimo 6 caracteres)<input id="accPass" name="password" type="password" autocomplete="current-password"></label>
    <label class="chk"><input id="accKeep" type="checkbox" checked> Mantener la sesión iniciada en este dispositivo</label>
    <label class="chk"><input id="accTerms" type="checkbox"> <span>He leído la <a href="privacidad.html" target="_blank" rel="noopener">política de privacidad</a> y los <a href="terminos.html" target="_blank" rel="noopener">términos de uso</a> (necesario para crear cuenta)</span></label>
    <p class="msg" id="accMsg"></p>
    <button class="primary" id="accIn" type="submit">Entrar</button>
    <button class="ghost" id="accUp" type="button">Crear cuenta</button></form>`;
  const go = async kind => {
    const email = $('accEmail').value.trim(), password = $('accPass').value, keep = $('accKeep').checked;
    if (!email || password.length < 6) { $('accMsg').textContent = 'Pon un email y una contraseña de al menos 6 caracteres.'; return; }
    $('accMsg').textContent = 'Un momento…';
    try {
      const b = await cloudFetch(kind === 'up' ? '/auth/v1/signup' : '/auth/v1/token?grant_type=password', { method: 'POST', body: JSON.stringify({ email, password }) });
      if (!b?.access_token) { $('accMsg').textContent = 'Cuenta creada. Confirma el email que te hemos enviado y luego pulsa Entrar.'; return; }
      setSession(b, keep);
      await onDone();
    } catch (e) {
      $('accMsg').textContent = AUTH_ERRORS[e.message] || (/Invalid path/i.test(e.message) ? 'La dirección de Supabase en config.js no está bien. Debe ser solo https://TU-PROYECTO.supabase.co, sin nada después.' : /Invalid API key|apikey/i.test(e.message) ? 'La clave de config.js no es correcta. Copia la "publishable key" entera.' : 'No se pudo: ' + e.message);
    }
  };
  $('authForm').onsubmit = e => { e.preventDefault(); go('in'); };
  $('accUp').onclick = () => {
    if (!$('accTerms').checked) { $('accMsg').textContent = 'Para crear la cuenta marca que has leído la política de privacidad y los términos.'; return; }
    $('accPass').setAttribute('autocomplete', 'new-password'); go('up');
  };
}
// Pantalla de entrada al abrir la app (si la nube está configurada y no hay sesión)
function showGate() {
  const g = document.createElement('div');
  g.id = 'gate'; g.className = 'gate';
  g.innerHTML = `<div class="gateBox"><h1>TCG Precios</h1><p class="stats">Entra para ver tu colección en todos tus dispositivos.</p><div id="gateForm"></div>
    <button class="linkbtn" id="gateSkip" type="button">Usar sin cuenta (solo en este dispositivo)</button></div>`;
  document.body.appendChild(g);
  renderAuthForm($('gateForm'), async () => { g.remove(); toast('Sesión iniciada'); await startFlow(); });
  $('gateSkip').onclick = () => { localStorage.setItem(SKIP_KEY, '1'); g.remove(); startFlow(); };
}
// Aviso de colecciones nuevas: compara con las que ya conocías (solo avisa a partir de la segunda vez)
async function checkNewSets() {
  try {
    const seen = JSON.parse(localStorage.getItem('tcg-seen-sets') || 'null');
    const out = {}, news = [];
    for (const l of ['es', 'en']) {
      const sets = setList[l] || (setList[l] = (await api(`/${l}/sets`)).reverse());
      out[l] = sets.map(x => x.id);
      if (seen?.[l]) { const old = new Set(seen[l]); sets.filter(x => !old.has(x.id)).forEach(x => news.push(`${x.name} (${l === 'es' ? 'ES' : 'EN'})`)); }
    }
    localStorage.setItem('tcg-seen-sets', JSON.stringify(out));
    if (news.length) { toast(`Colecciones nuevas: ${news.slice(0, 3).join(', ')}${news.length > 3 ? '…' : ''}`); $('refreshMsg').textContent = `Colecciones nuevas desde la última vez: ${news.join(', ')}.`; }
  } catch {}
}
async function startFlow() {
  if (session) await syncNow();   // primero trae lo de tus otros dispositivos
  idleStatus();
  wishCount();
  if (coll.length || prods.length) { if ($('viewColl').hidden && $('viewWish').hidden) showTab('coll'); refreshPrices(); }
  refreshCatalogValues(); if (wish.length) refreshWish();
  checkNewSets();
}
$('accBtn').onclick = openAccount;
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') scheduleSync(); });
window.addEventListener('online', scheduleSync);


// ---------- Escáner de cartas (foto -> lectura de texto -> candidatas) ----------
// Lee con OCR el nombre (arriba) y el número "119/132" (abajo) y busca candidatas.
// Es una ayuda: puede fallar con reflejos o poca luz; siempre eliges tú la correcta.
const STOP_WORDS = new Set(['basico', 'basic', 'fase', 'stage', 'entrenador', 'trainer', 'partidario', 'supporter', 'objeto', 'item', 'herramienta', 'tool', 'estadio', 'stadium', 'energia', 'energy', 'pokemon', 'evoluciona', 'evolves', 'from', 'de', 'ps', 'hp', 'tera', 'mega']);
const lev = (a, b) => {
  const m = a.length, n = b.length; if (!m) return n; if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
};
const nameSim = (a, b) => { a = a.replace(/\s/g, ''); b = b.replace(/\s/g, ''); if (!a || !b) return 0; return 1 - lev(a, b) / Math.max(a.length, b.length); };
function ocrNameCandidates(lines) {
  const out = [];
  for (const l of lines.slice(0, 8)) {
    const words = norm(l).replace(/[^a-z\s'-]/g, ' ').split(/\s+/).filter(w => w.length >= 2 && !STOP_WORDS.has(w));
    const cand = words.join(' ').trim();
    if (cand.replace(/\s/g, '').length >= 4 && !out.includes(cand)) out.push(cand);
    if (out.length >= 4) break;
  }
  return out;
}
// Número de la carta "119/132". La lectura falla a veces (la barra sale como 7, sobran cifras), así que
// devolvemos el número y los totales posibles.
function ocrNumber(lines) {
  for (const l of [...lines].reverse().slice(0, 8)) {
    let m = String(l).match(/(\d{1,3})\s*[\/|\\]\s*(\d{2,4})/);
    if (!m) m = String(l).match(/\b(\d{3})7(\d{3})\b/);
    if (m) {
      const totals = [parseInt(m[2], 10)];
      if (m[2].length === 4) totals.push(parseInt(m[2].slice(0, 3), 10));
      return { num: parseInt(m[1], 10), total: totals[0], totals };
    }
  }
  return null;
}
const closeCount = (c, t) => { const a = String(c), b = String(t); return a === b || (a.length === b.length && lev(a, b) <= 1); };
// lines = { name: [líneas de arriba], num: [líneas de abajo] }
async function scanLookup(input, lang) {
  const nameLines = Array.isArray(input) ? input : input.name, numLines = Array.isArray(input) ? input : input.num;
  const names = ocrNameCandidates(nameLines), nn = ocrNumber(numLines);
  const pool = new Map();
  const add = (c, extra = {}) => { const e = pool.get(c.id) || { c, score: 0 }; Object.assign(e, extra); pool.set(c.id, e); };
  // 1) por número y total de la colección (con tolerancia a una cifra mal leída)
  if (nn) {
    if (!setList[lang]) { try { setList[lang] = (await api(`/${lang}/sets`)).reverse(); } catch {} }
    const sets = (setList[lang] || []).filter(st => nn.totals.some(t => closeCount(st.cardCount?.official, t))).slice(0, 14);
    await Promise.all(sets.map(async st => {
      try {
        const d = await api(`/${lang}/sets/${encodeURIComponent(st.id)}`);
        const c = (d.cards || []).find(x => parseInt(x.localId, 10) === nn.num);
        if (c) add(c, { byNum: nn.totals.includes(st.cardCount?.official) ? 0.5 : 0.25 });
      } catch {}
    }));
  }
  // 2) por nombre (con tolerancia a errores de lectura)
  const tokens = [];
  for (const cand of names.slice(0, 3)) {
    const ws = cand.split(' ').filter(w => w.length >= 4).sort((x, y) => y.length - x.length).slice(0, 2);
    for (const w of ws) if (!tokens.includes(w)) tokens.push(w);
  }
  await Promise.all(tokens.slice(0, 5).map(async t => {
    for (const q of [t, t.slice(0, 4)]) {
      try {
        const list = await api(`/${lang}/cards?name=${encodeURIComponent(q)}&pagination:page=1&pagination:itemsPerPage=100`);
        for (const c of list) add(c);
        if (list.length >= 3) break;
      } catch {}
    }
  }));
  // puntuación: parecido del nombre + coincidencia de número
  const ranked = [];
  for (const e of pool.values()) {
    const cn = norm(e.c.name);
    const sim = names.length ? Math.max(0, ...names.map(n => nameSim(cn, n))) : 0;
    const numHit = nn && parseInt(e.c.localId, 10) === nn.num;
    if (e.byNum && names.length && sim < 0.4) e.byNum = 0;   // el número solo vale si el nombre se parece algo
    e.sim = sim; e.numHit = !!numHit;
    e.score = sim + (e.byNum || 0) + (numHit ? 0.25 : 0);
    ranked.push(e);
  }
  ranked.sort((x, y) => y.score - x.score);
  return { cards: ranked.slice(0, 8).map(e => e.c), names, nn, top: ranked.slice(0, 3).map(e => ({ c: e.c, sim: e.sim, numHit: e.numHit, byNum: e.byNum || 0, score: e.score })) };
}

async function loadTesseract() {
  if (window.Tesseract) return;
  await new Promise((res, rej) => {
    const sc = document.createElement('script');
    sc.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
    sc.onload = res; sc.onerror = () => rej(new Error('No se pudo cargar el lector de texto. Comprueba tu conexión.'));
    document.head.appendChild(sc);
  });
}
const ocrWorkers = {};
async function getOcrWorker(code, onProgress) {
  await loadTesseract();
  if (!ocrWorkers[code]) {
    ocrWorkers[code] = await window.Tesseract.createWorker(code, 1, {
      langPath: `https://cdn.jsdelivr.net/npm/@tesseract.js-data/${code}/4.0.0_best_int`,
      logger: m => { if (m.status && onProgress) onProgress(m); }
    });
  }
  return ocrWorkers[code];
}
function fileToCanvas(file, maxSide = 1600) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const k = Math.min(1, maxSide / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url); res(c);
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('No se pudo leer la foto.')); };
    img.src = url;
  });
}
// Recorta una franja de la foto, la amplía y mejora el contraste (ayuda mucho a leer letra pequeña).
function bandCanvas(src, y0, y1) {
  const sy = Math.round(src.height * y0), sh = Math.max(1, Math.round(src.height * (y1 - y0)));
  const k = Math.min(2, 2200 / src.width);
  const c = document.createElement('canvas');
  c.width = Math.round(src.width * k); c.height = Math.round(sh * k);
  const ctx = c.getContext('2d');
  ctx.drawImage(src, 0, sy, src.width, sh, 0, 0, c.width, c.height);
  const im = ctx.getImageData(0, 0, c.width, c.height), d = im.data, hist = new Uint32Array(256);
  for (let i = 0; i < d.length; i += 4) { const g = (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) | 0; d[i] = d[i + 1] = d[i + 2] = g; hist[g]++; }
  const total = d.length / 4; let lo = 0, hi = 255, acc = 0;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc > total * 0.01) { lo = v; break; } }
  acc = 0;
  for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc > total * 0.01) { hi = v; break; } }
  const span = Math.max(30, hi - lo);
  for (let i = 0; i < d.length; i += 4) { const g = Math.max(0, Math.min(255, ((d[i] - lo) * 255) / span)); d[i] = d[i + 1] = d[i + 2] = g; }
  ctx.putImageData(im, 0, 0);
  return c;
}
const ocrLines = data => (data.blocks ? data.blocks.flatMap(b => b.paragraphs.flatMap(p => p.lines)).map(l => l.text) : String(data.text || '').split('\n')).map(t => t.trim()).filter(Boolean);
async function scanFile(file) {
  const lang = $('lang').value;
  const msg = t => { const el = $('scanMsg'); if (el) el.textContent = t; };
  if (lang === 'ja') { msg('El escáner funciona de momento en español e inglés. Cambia el idioma y repite.'); return; }
  try {
    msg('Preparando la foto…');
    const canvas = await fileToCanvas(file, 2000);
    msg('Cargando el lector de texto (la primera vez tarda un poco)…');
    const r = await recognizeFrame(canvas, lang, msg, true);
    showScanResults(r, lang, false);
  } catch (e) {
    msg(e.message || 'No se pudo leer la carta. Inténtalo de nuevo.');
  }
}
function openScanner() {
  openSheet(`<h2>Escanear carta</h2>
    <p class="stats"><b>Escáner en vivo:</b> apunta la cámara a <b>una sola carta</b>, derecha (en vertical), dentro del marco y con buena luz, sin reflejos. La app lee el nombre y el número y te enseña la carta. O haz una foto. Usa el idioma que tengas elegido arriba.</p>
    <button class="primary" id="scanLive" type="button">🎥 Escáner en vivo (cámara)</button>
    <label class="fileBtn scanOpt alt">📷 Hacer foto<input id="scanCam" type="file" accept="image/*" capture="environment" hidden></label>
    <label class="fileBtn scanOpt alt">🖼 Elegir de la galería<input id="scanGal" type="file" accept="image/*" hidden></label>
    <p class="msg" id="scanMsg"></p>
    <p class="msg">La primera vez se descarga el lector de texto (unos 6 MB) y necesita internet.</p>`);
  $('scanLive').onclick = openLiveScanner;
  for (const id of ['scanCam', 'scanGal']) $(id).onchange = e => { const f = e.target.files[0]; if (f) scanFile(f); e.target.value = ''; };
}
$('scanBtn').onclick = openScanner;

// ---------- Precio de referencia y porcentajes (compra / venta) ----------
// TCGdex solo trae el "Desde" de Cardmarket de TODOS los idiomas y estados. El precio más barato en tu idioma
// lo ves tú en Cardmarket filtrando: apúntalo aquí y la app lo usa como referencia.
function pctBox(p, it) {   // p = precios de mercado; it = carta de tu colección (o null en la búsqueda)
  const opts = [];
  if (p?.low != null) opts.push(['low', `Desde · todos los idiomas (${eur(p.low)})`, p.low]);
  if (p?.sugg != null) opts.push(['sugg', `Media de ventas · todos los idiomas (${eur(p.sugg)})`, p.sugg]);
  if (p?.trend != null) opts.push(['trend', `Tendencia (${eur(p.trend)})`, p.trend]);
  if (it?.manual != null && !opts.length) opts.push(['manual', `Mi valor (${eur(it.manual)})`, it.manual]);
  opts.unshift(['other', `Precio de Cardmarket en mi idioma${it?.ref != null ? ` (${eur(it.ref)})` : ' (escríbelo)'}`, it?.ref ?? '']);
  const sel = it?.pctSel && opts.some(o => o[0] === it.pctSel) ? it.pctSel : (it?.ref != null ? 'other' : (opts[1]?.[0] || 'other'));
  return `<div class="sugbox pctBox"><div class="stats"><b>Cuánto pagar o pedir</b> · porcentajes sobre un precio de referencia</div>
    <div class="form"><label>Precio de referencia<select class="pctBase">${opts.map(o => `<option value="${o[0]}" data-v="${o[2]}" ${o[0] === sel ? 'selected' : ''}>${esc(o[1])}</option>`).join('')}</select></label>
      <label class="pctOtherL" ${sel === 'other' ? '' : 'hidden'}>Precio de Cardmarket en tu idioma (€)${it ? ' · se guarda en tu carta' : ''}<input class="pctOther" type="text" inputmode="decimal" enterkeyhint="done" autocomplete="off" placeholder="ej. 100" value="${it?.ref != null ? numStr(it.ref) : ''}"></label></div>
    <table class="ptable pctTable"></table>
    ${it?.refDate ? `<p class="stats">Precio de Cardmarket apuntado el ${new Date(it.refDate).toLocaleDateString('es-ES')}.</p>` : ''}
    <p class="stats">Los porcentajes se pueden cambiar en Colección &gt; Copia de seguridad y ajustes. Son una ayuda para negociar, no un precio oficial.</p></div>`;
}
// Al pulsar "Ver precio real en Cardmarket" se deja listo el campo del precio, para escribirlo nada más volver.
let cmPending = false;
function readyCmField(focusNow) {
  const box = document.querySelector('#sheetContent .pctBox');
  if (!box) return;
  const sel = box.querySelector('.pctBase'), inp = box.querySelector('.pctOther');
  if (sel.value !== 'other') { sel.value = 'other'; sel.onchange(); }
  box.classList.add('cmReady');
  if (focusNow) { inp.focus({ preventScroll: true }); inp.select(); }   // con el toque del usuario: iPhone deja el teclado listo al volver
}
document.addEventListener('click', e => {
  if (!e.target.closest?.('#sheetContent .cmHero')) return;
  cmPending = true;
  readyCmField(true);
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !cmPending || $('sheet').hidden) return;
  cmPending = false;
  const box = document.querySelector('#sheetContent .pctBox');
  if (!box) return;
  readyCmField(false);
  box.scrollIntoView({ block: 'center', behavior: 'smooth' });
  const inp = box.querySelector('.pctOther');
  setTimeout(() => { inp.focus({ preventScroll: true }); inp.select(); }, 350);
});
let saveTimer = null;
const saveSoon = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => { save(); renderTotals(); }, 600); };
function bindPctBox(it, root = document) {
  const box = root.querySelector('.pctBox');
  if (!box) return;
  const sel = box.querySelector('.pctBase'), other = box.querySelector('.pctOther'), otherL = box.querySelector('.pctOtherL'), tbl = box.querySelector('.pctTable');
  const draw = () => {
    const isOther = sel.value === 'other';
    otherL.hidden = !isOther;
    const base = isOther ? parseNum(other.value) : parseFloat(sel.selectedOptions[0]?.dataset.v);
    tbl.innerHTML = base == null || isNaN(base) ? '<tr><td>Escribe el precio que ves en Cardmarket</td><td></td></tr>'
      : [100, ...pcts.filter(x => x !== 100)].map(x => `<tr class="${x === 100 ? 'main' : ''}"><td>${x} %${x === 100 ? ' (referencia)' : ''}</td><td>${eur(Math.round(base * x) / 100)}</td></tr>`).join('');
  };
  sel.onchange = () => { if (it) { it.pctSel = sel.value; saveSoon(); } draw(); };
  other.onkeydown = e => { if (e.key === 'Enter') { other.blur(); box.classList.remove('cmReady'); } };
  other.onblur = () => box.classList.remove('cmReady');
  other.oninput = () => {
    if (it) { it.ref = parseNum(other.value); it.refDate = it.ref != null ? Date.now() : null; it.pctSel = 'other'; saveSoon(); }
    draw();
  };
  draw();
}

// Idiomas y estados con los códigos de Cardmarket (los de su API; la web usa los mismos en sus filtros)
const CM_LANG = { en: 1, fr: 2, de: 3, es: 4, it: 5, ja: 7, pt: 8 };
const CM_COND = { MT: 1, NM: 2, EX: 3, GD: 4, LP: 5, PL: 6, PO: 7 };
function cmFilteredUrl(idProduct, lang, cond) {
  const q = new URLSearchParams({ idProduct: String(idProduct) });
  if (CM_LANG[lang]) q.set('language', CM_LANG[lang]);
  q.set('minCondition', CM_COND[cond] || CM_COND.NM);
  return `https://www.cardmarket.com/es/Pokemon/Products?${q}`;
}
function cmButton(idProduct, lang, cond) {
  if (!idProduct) return '<p class="stats">No tengo el enlace de Cardmarket de esta variante: búscala allí a mano.</p>';
  const ln = LANG_NAME[lang] || lang;
  return `<a class="cmHero" target="_blank" rel="noopener" href="${esc(cmFilteredUrl(idProduct, lang, cond))}">
    <span class="cmIcon" aria-hidden="true">€</span>
    <span class="cmTxt"><b>Ver precio real en Cardmarket</b><small>${esc(ln)} · ${esc(cond || 'NM')} o mejor · ofertas en venta ahora</small></span>
    <span class="cmGo" aria-hidden="true">↗</span></a>`;
}

// ---------- ¿Está a la venta? Enlaces a las búsquedas ya hechas ----------
const BUY_SITES = [
  ['Wallapop', q => `https://es.wallapop.com/app/search?keywords=${q}`],
  ['Vinted', q => `https://www.vinted.es/catalog?search_text=${q}&order=price_low_to_high`],
  ['eBay', q => `https://www.ebay.es/sch/i.html?_nkw=${q}&LH_BIN=1&_sop=15`],
  ['Cardmarket', q => `https://www.cardmarket.com/es/Pokemon/Products/Search?searchString=${q}`]
];
function buyLinks(query, title = '¿Está a la venta?') {
  const q = encodeURIComponent(query.trim());
  return `<div class="sugbox buyBox"><div class="stats"><b>${title}</b> · abre la búsqueda ya hecha. Puedes cambiar el texto:</div>
    <input class="buyQ" type="text" value="${esc(query.trim())}" style="width:100%;margin:6px 0;padding:8px;border-radius:8px;border:1px solid var(--bd);background:var(--card);color:var(--fg);font-size:16px">
    <div class="copyrow buy4">${BUY_SITES.map(([n, f]) => `<a class="ghost" data-site="${n}" target="_blank" rel="noopener" href="${f(q)}">${n}</a>`).join('')}</div>
    <p class="stats">Esas webs no permiten traer sus anuncios dentro de la app, así que te lleva a sus resultados (los más baratos primero en Vinted y eBay).</p></div>`;
}
let buyQOwner = null;   // carta de tu colección cuyo texto de búsqueda se está editando
document.addEventListener('input', e => {   // al cambiar el texto de la búsqueda se actualizan los enlaces
  if (!e.target.classList?.contains('buyQ')) return;
  if (buyQOwner && e.target.closest('#sheetContent')) { buyQOwner.buyQ = e.target.value.trim() || null; saveSoon(); }
  const q = encodeURIComponent(e.target.value.trim());
  e.target.closest('.buyBox').querySelectorAll('a[data-site]').forEach(a => { a.href = BUY_SITES.find(x => x[0] === a.dataset.site)[1](q); });
});

// ---------- Valor graduado (PSA): lo escribes tú ----------
const gradedItem = (lang, id) => graded.find(g => g.key === `${lang}:${id}`) || null;
function gradedBox(lang, id, name, setName, num) {
  const g = gradedItem(lang, id) || {};
  const f = v => (v != null ? numStr(v) : '');
  const q = encodeURIComponent(`${name} ${num} ${setName || ''} pokemon`.trim());
  return `<div class="sugbox gradedBox"><div class="stats"><b>Valor graduado (PSA)</b> · lo escribes tú</div>
    <div class="gradeGrid">${[10, 9, 8, 7].map(n => `<label>PSA ${n}<input data-g="${n}" type="text" inputmode="decimal" value="${f(g['v' + n])}" placeholder="€"></label>`).join('')}</div>
    <button class="ghost gSave" type="button">Guardar valores PSA</button><p class="stats">Se guardan solos al escribir.</p>
    <p class="stats">${g.updated ? `Guardado el ${new Date(g.updated).toLocaleDateString('es-ES')}. ` : ''}No he encontrado una fuente gratuita y automática de precios de cartas graduadas. Mira las últimas ventas y apunta aquí lo que veas:</p>
    <a class="cmlink" target="_blank" rel="noopener" href="https://www.ebay.es/sch/i.html?_nkw=${encodeURIComponent(`${name} ${num} PSA`)}&LH_Sold=1&LH_Complete=1">Ventas recientes en eBay ↗</a>
    <a class="cmlink" target="_blank" rel="noopener" href="https://www.pricecharting.com/search-products?type=prices&q=${q}">PriceCharting ↗</a></div>`;
}
function bindGraded(lang, id) {
  const box = document.querySelector('.gradedBox');
  if (!box) return;
  const store = () => {
    const vals = {};
    box.querySelectorAll('input[data-g]').forEach(i => { vals['v' + i.dataset.g] = parseNum(i.value); });
    const key = `${lang}:${id}`;
    graded = graded.filter(g => g.key !== key);
    if (Object.values(vals).some(v => v != null)) graded.push({ key, ...vals, updated: Date.now() });
    saveSoon(); if (!$('viewColl').hidden) setTimeout(renderColl, 700);
  };
  box.querySelectorAll('input[data-g]').forEach(i => { i.oninput = store; });   // se guarda solo al escribir
  box.querySelector('.gSave').onclick = () => { store(); box.querySelector('.gSave').textContent = 'Guardado ✓'; };
}
function openLightbox(src) {
  const d = document.createElement('div');
  d.className = 'lightbox';
  d.innerHTML = `<img src="${esc(src)}" alt="">`;
  d.onclick = () => d.remove();
  document.body.appendChild(d);
}

// ---------- Catálogo de productos sellados (ETB, blisters, displays…) ----------
// Datos de TCGplayer (USD) guardados en data/sealed.json (catálogo inglés y japonés), convertidos a euros con un cambio aproximado.
// Cada producto sale UNA vez; sus ediciones (Normal, Pokémon Center, Sam's Club…) van dentro.
let catalog = null;
async function loadCatalog() {
  if (catalog) return catalog;
  const r = await fetch('data/sealed.json', { cache: 'no-cache' });
  if (!r.ok) throw new Error('No se encuentra data/sealed.json: súbelo a GitHub junto a index.html.');
  const doc = await r.json();
  const clean = t => norm(t).replace(/[-_]/g, ' ').replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, ' ');
  doc.byId = new Map();
  for (const g of doc.items) {
    g.vs = g.v.map(a => ({ i: a[0], e: a[1], p: a[2], l: a[3], o: a[4] }));
    g._h = clean(`${g.n} ${g.g} ${g.vs.map(v => v.e).join(' ')}`);
    for (const v of g.vs) doc.byId.set(v.i, { grp: g, v });
  }
  catalog = doc;
  return doc;
}
const catImg = (id, big) => `https://tcgplayer-cdn.tcgplayer.com/product/${id}_${big ? 'in_400x400' : '200w'}.jpg`;
const catEur = usd => (usd == null ? null : Math.round(usd * catalog.usdEur * 100) / 100);
const isFuture = it => it.d && it.d > today();
const PROD_LANGS = [['es', 'Español'], ['en', 'Inglés'], ['ja', 'Japonés'], ['fr', 'Francés'], ['de', 'Alemán'], ['it', 'Italiano'], ['pt', 'Portugués'], ['otro', 'Otro']];
const prodName = (g, v) => g.n + (v.e && v.e !== 'Normal' ? ` (${v.e})` : '');
const PROD_SYN = [
  [/\bbooster box\b/g, 'booster box'], [/\bbooster bundle\b/g, 'booster bundle'],
  [/\bcaja(?: de)? entrenador elite\b|\bcaja elite\b|\betbs?\b/g, 'elite trainer box'],
  [/\bcoleccion ultra premium\b|\bultra premium(?: collection)?\b|\bupc\b/g, 'ultra premium collection'],
  [/\bcaja de sobres\b|\bdisplays?\b/g, 'booster box'],
  [/\bpack de sobres\b|\bbundles?\b/g, 'booster bundle'],
  [/\bblisters?\b/g, 'blister'],
  [/\bsobres?\b|\bboosters?\b/g, 'booster pack'],
  [/\blatas?\b/g, 'tin'], [/\bmazos?\b/g, 'deck'], [/\bcolecciones\b|\bcoleccion\b/g, 'collection']
];
async function translateSetNames(n) {   // "fuegos fantasmales" -> "phantasmal flames" (los productos están en inglés)
  try {
    if (!setList.es) setList.es = (await api('/es/sets')).reverse();
    if (!setList.en) setList.en = (await api('/en/sets')).reverse();
  } catch { return n; }
  const en = new Map(setList.en.map(st => [st.id, norm(st.name)]));
  const pairs = setList.es.map(st => [norm(st.name), en.get(st.id)]).filter(([a, b]) => a && b && a !== b).sort((x, y) => y[0].length - x[0].length);
  for (const [a, b] of pairs) if (n.includes(a)) return n.replace(a, b);
  return n;
}
function expandProdQuery(q) {   // "etb" -> "elite trainer box" (como una sola expresión, para exigir que salga junta)
  let n = norm(q).replace(/[-_]/g, ' ').replace(/[^a-z0-9\s']/g, ' ').replace(/\s+/g, ' ').trim();
  const keep = [];
  for (const [re, rep] of PROD_SYN) n = n.replace(re, () => { keep.push(rep); return ` \u0001${keep.length - 1}\u0001 `; });
  return n.replace(/'/g, '').split(/\s+/).filter(Boolean).map(t => {
    const m = t.match(/^\u0001(\d+)\u0001$/);
    return m ? { t: keep[+m[1]], syn: true } : { t, syn: false };   // syn = es un tipo de producto (etb, blister…)
  });
}
// Busca en el catálogo del idioma elegido (japonés -> catálogo japonés; el resto -> inglés)
async function prodSearch(q) {
  const cat = await loadCatalog();
  const catLang = $('lang').value === 'ja' ? 'ja' : 'en';
  const pool = cat.items.filter(g => g.l === catLang);
  const terms = expandProdQuery(await translateSetNames(norm(q)));
  const rank = g => (g.t === 'Otro' ? 2 : 0) + (isFuture(g) ? 1 : 0);   // primero lo ya publicado
  const search = list => (list.length ? pool.filter(g => list.every(t => g._h.includes(t.t))) : pool.slice(0, 80));
  let found = search(terms), relaxed = false;
  if (!found.length && terms.some(t => t.syn) && terms.some(t => !t.syn)) { found = search(terms.filter(t => !t.syn)); relaxed = found.length > 0; }
  const sorted = found.map((x, i) => [x, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(a => a[0]);
  return { cat, catLang, terms, relaxed, results: sorted };
}
let searchMode = 'cards', prodResults = [], prodShown = 0, prodLastQuery = '';
function setSearchMode(m) {
  searchMode = m;
  $('modeCards').classList.toggle('on', m === 'cards');
  $('modeProds').classList.toggle('on', m === 'prods');
  $('searchForm').classList.toggle('prodMode', m === 'prods');
  $('q').placeholder = m === 'prods' ? 'ETB, blister, bundle, UPC… (ej. ETB Prismatic Evolutions)' : 'Nombre o código (ej. Gengar, 119/132, MEP 093). Vacío = toda la colección';
  hideSug(); resetResults(); prodResults = [];
}
$('modeCards').onclick = () => setSearchMode('cards');
$('modeProds').onclick = () => setSearchMode('prods');
async function runProdSearch(q) {
  resetResults();
  prodLastQuery = q;
  $('searchMsg').textContent = 'Buscando…';
  try {
    const r = await prodSearch(q);
    prodResults = r.results; prodShown = 0;
    if (!prodResults.length) { $('searchMsg').textContent = 'Sin resultados. Prueba con menos palabras (ej. "etb", "blister", el nombre de la colección).'; return; }
    const lang = $('lang').value;
    const note = lang === 'ja' ? 'Catálogo japonés.' : lang === 'en' ? 'Catálogo inglés.' : 'Hay catálogo en inglés y japonés; para otros idiomas te enseño el inglés como referencia y eliges el idioma de tu producto al añadirlo.';
    $('searchMsg').textContent = `${r.relaxed ? 'No hay ese tipo de producto para esa colección; te enseño todo lo de la colección. ' : ''}${r.terms.length ? prodResults.length + ' productos' : 'Últimos productos del catálogo'}. ${note} Precios de TCGplayer (USD) pasados a euros. Catálogo del ${String(r.cat.updated).slice(0, 10)}.`;
    showMoreProds();
  } catch (e) { $('searchMsg').textContent = e.message || 'No se pudo cargar el catálogo.'; }
}
function showMoreProds() {
  const chunk = prodResults.slice(prodShown, prodShown + 24);
  prodShown += chunk.length;
  for (const g of chunk) {
    const el = document.createElement('div');
    el.className = 'card resCard prodCard';
    el.setAttribute('role', 'button');
    el.innerHTML = `<img loading="lazy" src="${esc(catImg(g.vs[0].i))}" alt="" onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'noimg',textContent:'Sin imagen'}))">
      <div class="nm">${esc(g.n)} <span class="badge">${g.l === 'ja' ? 'JA' : 'EN'}</span></div>
      <div class="sub"><b class="setname">${esc(g.g)}</b><br>${esc(g.t)}${isFuture(g) ? ' · aún no ha salido' : ''}</div>
      <div class="pr">${g.vs.slice(0, 3).map((v, k) => `<div class="pl ${k === 0 ? 'sg' : ''}"><span>${esc(v.e)} ≈</span><b>${eur(catEur(v.p))}</b></div>`).join('')}
        ${g.vs.length > 3 ? `<div class="pl"><span>+${g.vs.length - 3} ediciones</span></div>` : ''}</div>
      <button type="button" class="addq" aria-label="Añadir a mis productos">+</button>
      <button type="button" class="addw" aria-label="Añadir a mi lista de deseos">♡</button>`;
    el.onclick = () => openCatalogItem(g);
    el.querySelector('.addq').onclick = e => {
      e.stopPropagation();
      if (g.vs.length > 1) { openCatalogItem(g); return; }   // hay varias ediciones: que elijas cuál
      addCatalogProduct(g, g.vs[0], { lang: defaultProdLang(g) }); toast(`Añadido: ${prodName(g, g.vs[0])}`);
    };
    el.querySelector('.addw').onclick = e => { e.stopPropagation(); if (g.vs.length > 1) openCatalogItem(g); else addWishProd(g, g.vs[0]); };
    $('results').appendChild(el);
  }
  $('moreBtn').hidden = prodShown >= prodResults.length;
}
const defaultProdLang = g => { const l = $('lang').value; return PROD_LANGS.some(x => x[0] === l) ? l : g.l; };
function newProduct(o) {
  const qty = o.qty || 1, date = o.date || today();
  return { id: 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), name: o.name, type: o.type || PROD_TYPES[0], lang: o.lang || 'en', qty,
    costTotal: o.cost != null ? o.cost * qty : 0, costQty: o.cost != null ? qty : 0, value: o.value ?? null, autoValue: !!o.auto, catId: o.catId || null,
    date, note: '', photo: o.photo || null, buys: [{ date, qty, cost: o.cost ?? null }] };
}
// Añade un producto del catálogo. Si ya tienes ese mismo (misma edición e idioma), suma unidades.
function addCatalogProduct(g, v, o = {}) {
  const lang = o.lang || g.l, qty = o.qty || 1, cost = o.cost ?? null, date = o.date || today();
  const ex = prods.find(p => p.catId === v.i && p.lang === lang);
  if (ex) {
    ex.qty += qty;
    if (cost != null) { ex.costTotal = (ex.costTotal || 0) + cost * qty; ex.costQty = (ex.costQty || 0) + qty; }
    (ex.buys = ex.buys || []).push({ date, qty, cost });
  } else {
    const ref = catEur(v.p);
    const auto = o.auto ?? (lang === g.l);   // si el idioma coincide con el del catálogo, el valor se actualiza solo
    prods.push(newProduct({ name: prodName(g, v), type: g.t, lang, qty, cost, date, value: o.value ?? ref, auto, catId: v.i, photo: catImg(v.i, true) }));
  }
  save(); renderTotals(); if (!$('viewColl').hidden) renderColl();
}
function openCatalogItem(g) {
  const q = norm(prodLastQuery || '');
  let idx = g.vs.findIndex(v => v.e !== 'Normal' && q.includes(norm(v.e)));   // si buscaste "pokemon center", sale esa edición
  if (idx < 0) idx = 0;
  const st = { idx, qty: '1', cost: '', date: today(), lang: defaultProdLang(g), value: null, touched: false };
  const draw = () => {
    const v = g.vs[st.idx], ref = catEur(v.p), auto = st.lang === g.l;
    if (!st.touched) st.value = numStr(ref);
    const catName = g.l === 'ja' ? 'japonés' : 'inglés';
    openSheet(`<div class="detail"><img class="sheetImgSm" src="${esc(catImg(v.i, true))}" alt="">
        <div><h2>${esc(g.n)}</h2><div class="stats">${esc(g.g)}<br>${esc(g.t)}${g.d ? ' · ' + esc(g.d) : ''}${isFuture(g) ? ' (aún no ha salido: precio de preventa)' : ''}<br>Catálogo ${catName}</div></div></div>
      <div class="form">
        <label>Edición<select id="cpEd">${g.vs.map((x, i) => `<option value="${i}" ${i === st.idx ? 'selected' : ''}>${esc(x.e)} · ≈ ${eur(catEur(x.p))}</option>`).join('')}</select></label>
        <label>Idioma de tu producto<select id="cpLang">${PROD_LANGS.map(([c, n]) => `<option value="${c}" ${c === st.lang ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      </div>
      <table class="ptable"><tr class="main"><td>Mercado (TCGplayer) ≈</td><td>${eur(ref)}</td></tr>
        <tr><td>Oferta más barata ≈</td><td>${eur(catEur(v.l))}</td></tr><tr><td>Precio en USD</td><td>${v.p.toFixed(2)} $</td></tr></table>
      <p class="stampnote">${auto ? `El valor de este producto se actualizará solo desde el catálogo (TCGplayer, EE. UU., USD pasado a euros). En Europa el precio real puede ser distinto: compruébalo en Cardmarket.`
        : `El catálogo es ${catName}: este precio es solo una referencia para tu producto en ${esc(PROD_LANGS.find(x => x[0] === st.lang)[1])}. Ajusta abajo el valor real; no se actualizará solo.`}</p>
      <div class="form">
        <label>Cantidad<input id="cpQty" type="number" min="1" inputmode="numeric" value="${esc(st.qty)}"></label>
        <label>Precio pagado por unidad (€) · vacío = regalo (0 €)<input id="cpCost" type="text" inputmode="decimal" value="${esc(st.cost)}"></label>
        <label>Valor actual por unidad (€)<input id="cpValue" type="text" inputmode="decimal" value="${esc(st.value)}"></label>
        <label>Fecha de compra<input id="cpDate" type="date" value="${esc(st.date)}"></label></div>
      <button class="primary" id="cpAdd">Añadir a mis productos</button>
      <button class="ghost" id="cpWish" type="button">♡ Añadir a mi lista de deseos</button>
      ${buyLinks(`${prodName(g, v)} pokemon`)}
      <a class="cmlink" target="_blank" rel="noopener" href="https://www.tcgplayer.com/product/${v.i}">Ver en TCGplayer ↗</a>`);
    for (const [id, k] of [['cpQty', 'qty'], ['cpCost', 'cost'], ['cpDate', 'date']]) $(id).oninput = $(id).onchange = () => { st[k] = $(id).value; };
    $('cpValue').oninput = () => { st.value = $('cpValue').value; st.touched = true; };
    $('cpEd').onchange = () => { st.idx = +$('cpEd').value; st.touched = false; draw(); };
    $('cpLang').onchange = () => { st.lang = $('cpLang').value; draw(); };
    const si = document.querySelector('.sheetImgSm'); if (si) si.onclick = () => openLightbox(si.src);
    $('cpAdd').onclick = () => {
      const val = parseNum(st.value);
      addCatalogProduct(g, v, { lang: st.lang, qty: Math.max(1, parseInt(st.qty, 10) || 1), cost: parseNum(st.cost), date: st.date || today(), value: val ?? ref, auto: auto && (val == null || val === ref) });
      $('cpAdd').textContent = 'Añadido ✓';
    };
    $('cpWish').onclick = () => addWishProd(g, v);
  };
  draw();
}
// Los productos del catálogo con valor automático se actualizan al abrir la app
async function refreshCatalogValues() {
  if (!prods.some(p => p.catId && p.autoValue) && !wish.some(w => w.kind === 'prod')) return;
  try {
    const cat = await loadCatalog();
    let changed = false;
    for (const p of prods) {
      const hit = p.catId && p.autoValue ? cat.byId.get(p.catId) : null;
      if (hit) { const val = catEur(hit.v.p); if (val !== p.value) { p.value = val; changed = true; } }
    }
    for (const w of wish) {
      const hit = w.kind === 'prod' ? cat.byId.get(w.catId) : null;
      if (hit) { const val = catEur(hit.v.p); if (val !== w.price) { w.price = val; w.low = catEur(hit.v.l); w.updated = Date.now(); changed = true; } }
    }
    if (changed) { save(); renderTotals(); if (!$('viewColl').hidden) renderColl(); if (!$('viewWish').hidden) renderWish(); }
  } catch {}
}

// ---------- Lista de deseos ----------
const wishCount = () => { const el = $('wishCount'); if (el) el.textContent = wish.length ? `(${wish.length})` : ''; };
function addWishCard(card, lang, variantId) {
  const vs = cardVariants(card), v = vs.find(x => x.variantId === variantId) || vs[0];
  const key = `wc:${lang}:${card.id}:${v.variantId}`;
  if (wish.find(w => w.key === key)) { toast('Ya está en tu lista de deseos'); return; }
  const p = priceOf(card, v.variantId);
  wish.push({ key, kind: 'card', id: card.id, lang, variantId: v.variantId, variant: variantLabel(v) || 'normal', name: card.name, set: card.set?.name || '',
    image: cardImage(card), target: null, note: '', added: today(), price: p?.value ?? null, sugg: p?.sugg ?? null, low: p?.low ?? null, trend: p?.trend ?? null, updated: Date.now() });
  save(); wishCount(); toast(`♡ ${card.name}: añadida a deseos`);
}
async function addWishProd(g, v) {
  const key = `wp:${v.i}`;
  if (wish.find(w => w.key === key)) { toast('Ya está en tu lista de deseos'); return; }
  await loadCatalog();
  wish.push({ key, kind: 'prod', catId: v.i, name: prodName(g, v), type: g.t, group: g.g, image: catImg(v.i), target: null, note: '', added: today(), price: catEur(v.p), low: catEur(v.l), updated: Date.now() });
  save(); wishCount(); toast(`♡ ${prodName(g, v)}: añadido a deseos`);
}
async function quickWish(lang, id, btn) {
  btn.disabled = true;
  try {
    const card = await getCard(lang, id), vs = cardVariants(card);
    if (vs.length === 1) { addWishCard(card, lang, vs[0].variantId); btn.textContent = '♥'; setTimeout(() => { btn.textContent = '♡'; }, 1200); }
    else openVariantPicker(card, lang);
  } catch { toast('No se pudo añadir. Inténtalo de nuevo.'); }
  btn.disabled = false;
}
const wishCur = w => (w.kind === 'card' ? (w.sugg ?? w.price) : w.price);
const wishDeal = w => w.target != null && wishCur(w) != null && wishCur(w) <= w.target;
function renderWish() {
  wishCount();
  const box = $('wishList');
  if (!wish.length) { box.className = ''; box.innerHTML = '<p class="msg">Aún no tienes nada en deseos. Pulsa ♡ en una carta o producto de la búsqueda.</p>'; return; }
  box.className = 'grid';
  box.innerHTML = '';
  const dealN = wish.filter(wishDeal).length;
  $('wishMsg').textContent = dealN ? `${dealN} por debajo de tu precio objetivo.` : '';
  for (const w of [...wish].sort((a, b) => (wishDeal(b) - wishDeal(a)) || String(b.added).localeCompare(String(a.added)))) {
    const el = document.createElement('div');
    el.className = 'card collcard' + (wishDeal(w) ? ' deal' : '');
    el.innerHTML = `${w.image ? `<img loading="lazy" src="${esc(w.image)}" alt="">` : '<div class="noimg">Sin imagen</div>'}
      ${wishDeal(w) ? '<div class="dealTag">¡Por debajo de tu objetivo!</div>' : ''}
      <div class="nm">${esc(w.name)}</div>
      <div class="sub"><b class="setname">${esc(w.kind === 'card' ? w.set : w.group)}</b><br>${esc(w.kind === 'card' ? `${LANGS[w.lang]} · ${w.variant}` : w.type)}</div>
      <div class="pr">${w.kind === 'card'
        ? `<div class="pl"><span>Desde</span><b>${eur(w.low)}</b></div><div class="pl sg"><span>Media ventas</span><b>${eur(w.sugg ?? w.price)}</b></div>`
        : `<div class="pl sg"><span>Mercado ≈</span><b>${eur(w.price)}</b></div>`}
        <div class="pl sep"><span>Objetivo</span><b>${w.target != null ? eur(w.target) : 'sin definir'}</b></div></div>
      <div class="qty" style="justify-content:center"><button class="own" type="button" style="width:auto;padding:0 10px">✓ La tengo</button><button class="rm" type="button">✕</button></div>`;
    const open = () => openWish(w);
    for (const sel of ['img', '.noimg', '.nm', '.sub', '.pr']) { const n = el.querySelector(sel); if (n) n.onclick = open; }
    el.querySelector('.own').onclick = () => markOwned(w);
    el.querySelector('.rm').onclick = () => { if (confirm('¿Quitar de tu lista de deseos?')) { wish = wish.filter(x => x !== w); save(); renderWish(); } };
    box.appendChild(el);
  }
}
async function markOwned(w) {
  try {
    if (w.kind === 'card') addCardToColl(await getCard(w.lang, w.id), w.lang, w.variantId);
    else { const hit = (await loadCatalog()).byId.get(w.catId); if (hit) addCatalogProduct(hit.grp, hit.v, { lang: defaultProdLang(hit.grp) }); else prods.push(newProduct({ name: w.name, type: w.type, value: w.price })); }
    wish = wish.filter(x => x !== w); save(); renderWish(); renderTotals();
    toast(`Añadido a tu colección: ${w.name}`);
  } catch { toast('No se pudo mover. Inténtalo de nuevo.'); }
}
function openWish(w) {
  openSheet(`${w.image ? `<img class="sheetImg" src="${esc(w.image)}" alt="">` : ''}<h2>${esc(w.name)}</h2>
    <p class="stats">${esc(w.kind === 'card' ? `${w.set} · ${LANGS[w.lang]} · ${w.variant}` : `${w.group} · ${w.type}`)}</p>
    <p class="stats">Precio actual: <b>${eur(wishCur(w))}</b>${wishDeal(w) ? ' · <span class="up">¡por debajo de tu objetivo!</span>' : ''}</p>
    <div class="form"><label>Precio objetivo (€): avisa cuando baje de aquí<input id="wTarget" type="text" inputmode="decimal" value="${w.target != null ? numStr(w.target) : ''}" placeholder="ej. 20"></label>
      <label>Notas<input id="wNote" type="text" value="${esc(w.note)}" placeholder="dónde la he visto, estado que quiero…"></label></div>
    <button class="primary" id="wSave">Guardar</button>
    <button class="ghost" id="wOwn" type="button">✓ Ya la tengo (pasar a mi colección)</button>
    ${w.kind === 'card' ? '<button class="ghost" id="wCard" type="button">Ver ficha de la carta</button>' : `<a class="cmlink" target="_blank" rel="noopener" href="https://www.cardmarket.com/es/Pokemon/Products/Search?searchString=${encodeURIComponent(w.name)}">Buscar en Cardmarket ↗</a>`}
    ${buyLinks(w.kind === 'card' ? `${w.name} ${String(w.id).split('-').pop()} pokemon` : `${w.name} pokemon`)}
    <button class="danger" id="wDel" style="margin-top:8px">Quitar de deseos</button>`);
  const si = document.querySelector('.sheetImg'); if (si) si.onclick = () => openLightbox(si.src);
  $('wSave').onclick = () => { w.target = parseNum($('wTarget').value); w.note = $('wNote').value.trim(); save(); renderWish(); $('wSave').textContent = 'Guardado ✓'; };
  $('wOwn').onclick = async () => { await markOwned(w); $('sheet').hidden = true; };
  if ($('wCard')) $('wCard').onclick = () => openCard(w.id, w.lang);
  $('wDel').onclick = () => { if (confirm('¿Quitar de tu lista de deseos?')) { wish = wish.filter(x => x !== w); save(); renderWish(); $('sheet').hidden = true; } };
}
let wishRefreshing = false;
async function refreshWish() {
  if (wishRefreshing || !wish.length) return;
  wishRefreshing = true;
  const todo = wish.filter(w => w.kind === 'card');
  const worker = async () => {
    while (todo.length) {
      const w = todo.shift();
      try {
        const p = priceOf(await getCard(w.lang, w.id), w.variantId);
        if (p) { Object.assign(w, { price: p.value, sugg: p.sugg, low: p.low, trend: p.trend, updated: Date.now() }); }
      } catch {}
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  await refreshCatalogValues();
  save(); if (!$('viewWish').hidden) renderWish();
  wishRefreshing = false;
}

// ---------- Escáner en vivo (cámara) ----------
// Abre la cámara con un marco con forma de carta. Cada medio segundo lee el nombre (arriba) y el número (abajo) del
// contenido del marco; cuando dos lecturas seguidas coinciden, o una coincide muy bien, se para y te enseña la carta.
function guideRect(cw, ch) {   // marco centrado con proporción de carta (63 x 88 mm), en píxeles de pantalla
  let h = ch * 0.72, w = h * 0.716;
  if (w > cw * 0.88) { w = cw * 0.88; h = w / 0.716; }
  return { x: (cw - w) / 2, y: (ch - h) / 2, w, h };
}
function videoCrop(video, cw, ch) {   // el marco, pasado a píxeles del vídeo (el vídeo se ve "cubriendo" la pantalla)
  const g = guideRect(cw, ch), vw = video.videoWidth, vh = video.videoHeight;
  const s = Math.max(cw / vw, ch / vh), ox = (cw - vw * s) / 2, oy = (ch - vh * s) / 2;
  let sx = (g.x - ox) / s, sy = (g.y - oy) / s, sw = g.w / s, sh = g.h / s;
  sx = Math.max(0, sx); sy = Math.max(0, sy); sw = Math.min(vw - sx, sw); sh = Math.min(vh - sy, sh);
  return { sx, sy, sw, sh };
}
function grabGuideCanvas(video, cw, ch, maxW = 1100) {
  const r = videoCrop(video, cw, ch), k = Math.min(1, maxW / r.sw);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(r.sw * k)); c.height = Math.max(1, Math.round(r.sh * k));
  c.getContext('2d').drawImage(video, r.sx, r.sy, r.sw, r.sh, 0, 0, c.width, c.height);
  return c;
}
// Lee un fotograma (nombre arriba, número abajo) y busca candidatas
async function recognizeFrame(canvas, lang, onMsg = () => {}, allowFull = false) {
  const worker = await getOcrWorker(lang === 'en' ? 'eng' : 'spa', m => onMsg(`Leyendo… ${Math.round((m.progress || 0) * 100)}%`));
  await worker.setParameters({ tessedit_pageseg_mode: '6' });
  const top = ocrLines((await worker.recognize(bandCanvas(canvas, 0, 0.16))).data);
  const bottom = ocrLines((await worker.recognize(bandCanvas(canvas, 0.84, 1))).data);
  let input = { name: top, num: bottom };
  if (allowFull && !ocrNameCandidates(top).length && !ocrNumber(bottom)) {   // por si la carta no llena la foto: lee todo
    await worker.setParameters({ tessedit_pageseg_mode: '3' });
    const full = ocrLines((await worker.recognize(canvas)).data);
    input = { name: full, num: full };
  }
  return scanLookup(input, lang);
}
function showScanResults(r, lang, found) {
  $('sheet').hidden = true;
  resetResults();
  searchState = { q: '', lang, setId: '', page: 1 };
  if (!r || !r.cards.length) { $('searchMsg').textContent = 'No he podido reconocer la carta. Prueba con más luz, sin reflejos, la carta derecha y llenando el marco, o búscala por nombre.'; return; }
  $('searchMsg').textContent = `${found ? '✓ Detectada. ' : 'Candidatas. '}${r.names[0] ? `Leí "${r.names[0]}"` : ''}${r.nn ? ` · ${r.nn.num}/${r.nn.total}` : ''}. Compara con tu carta (colección y número) y toca la correcta o pulsa +.`;
  renderCardTiles(r.cards, lang);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
const sleepMs = ms => new Promise(r => setTimeout(r, ms));
let liveRun = false;
const isConfident = r => { const t = r.top?.[0]; return !!t && t.sim >= 0.8 && (t.numHit || t.byNum > 0); };
async function openLiveScanner() {
  const lang = $('lang').value;
  const msgSheet = t => { const el = $('scanMsg'); if (el) el.textContent = t; };
  if (lang === 'ja') { msgSheet('El escáner funciona de momento en español e inglés. Cambia el idioma y repite.'); return; }
  if (!navigator.mediaDevices?.getUserMedia) { msgSheet('Este navegador no permite usar la cámara en vivo. Usa "Hacer foto".'); return; }
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false }); }
  catch (e) { msgSheet(/denied|permission|notallowed/i.test(String(e.name) + e.message) ? 'No tengo permiso para usar la cámara. Actívalo en los ajustes del navegador o usa "Hacer foto".' : 'No se pudo abrir la cámara. Usa "Hacer foto".'); return; }
  $('sheet').hidden = true;
  const ov = document.createElement('div');
  ov.className = 'liveScan'; ov.id = 'liveScan';
  ov.innerHTML = `<video playsinline muted autoplay></video><div class="guide"></div>
    <div class="liveBar"><p id="liveMsg">Coloca la carta dentro del marco, derecha y sin reflejos.</p>
      <div class="liveBtns"><button id="liveShot" type="button">Capturar ahora</button><button id="liveBest" type="button" hidden>Ver candidatas</button><button id="liveClose" type="button">Cerrar</button></div></div>`;
  document.body.appendChild(ov);
  const video = ov.querySelector('video'), guide = ov.querySelector('.guide');
  const say = t => { const el = ov.querySelector('#liveMsg'); if (el) el.textContent = t; };
  const place = () => { const g = guideRect(ov.clientWidth, ov.clientHeight); Object.assign(guide.style, { left: g.x + 'px', top: g.y + 'px', width: g.w + 'px', height: g.h + 'px' }); };
  place(); window.addEventListener('resize', place);
  video.srcObject = stream;
  try { await video.play(); } catch {}
  let force = false, paused = false, showBest = false;
  liveRun = true;
  const close = () => { liveRun = false; window.removeEventListener('resize', place); stream.getTracks().forEach(t => t.stop()); video.srcObject = null; ov.remove(); };
  const bestBtn = ov.querySelector('#liveBest'), shotBtn = ov.querySelector('#liveShot');
  ov.querySelector('#liveClose').onclick = close;
  shotBtn.onclick = () => { if (paused) { paused = false; startedAt = Date.now(); shotBtn.textContent = 'Capturar ahora'; say('Sigo buscando…'); return; } force = true; say('Capturando…'); };
  bestBtn.onclick = () => { showBest = true; };
  say('Cargando el lector de texto (la primera vez tarda un poco)…');
  // No se cierra solo: sigue buscando hasta que la detecta o pulsas Cerrar. Tras 90 s se pone en pausa para ahorrar batería.
  const PAUSE_AFTER = 90000;
  let tries = 0, best = null, lastId = null, startedAt = Date.now();
  try {
    while (liveRun) {
      if (showBest) { close(); showScanResults(best, lang, false); return; }
      if (paused) { await sleepMs(250); continue; }
      if (Date.now() - startedAt > PAUSE_AFTER && !force) {
        paused = true; shotBtn.textContent = 'Seguir escaneando';
        say(best ? 'En pausa. Pulsa "Seguir escaneando", mira las candidatas o cierra.' : 'No he reconocido ninguna carta. Pulsa "Seguir escaneando" para intentarlo de nuevo.');
        continue;
      }
      await sleepMs(force ? 0 : 600);
      if (!liveRun) return;
      if (!video.videoWidth) continue;
      tries++;
      const r = await recognizeFrame(grabGuideCanvas(video, ov.clientWidth, ov.clientHeight), lang, () => {});
      if (!liveRun) return;
      if (r.cards.length && (!best || (r.top[0]?.score || 0) > (best.top[0]?.score || 0))) { best = r; bestBtn.hidden = false; }
      const t = r.top?.[0];
      if (t && isConfident(r) && (t.c.id === lastId || (t.sim >= 0.92 && t.numHit))) { navigator.vibrate?.(60); close(); showScanResults(r, lang, true); return; }
      lastId = t && isConfident(r) ? t.c.id : null;
      if (force) { force = false; if (best) { close(); showScanResults(best, lang, false); return; } say('No he leído nada en esta captura. Sigo buscando…'); continue; }
      say(t ? `Creo que es ${t.c.name}… mantén la carta quieta` : (tries < 3 ? 'Buscando la carta… colócala dentro del marco' : 'No la leo bien: acerca un poco la carta, ponla derecha y evita reflejos'));
    }
  } catch (e) {
    close(); $('searchMsg').textContent = e.message || 'No se pudo leer la carta. Inténtalo de nuevo.';
  }
}

// ---------- Estado de la carta (esquinas, bordes, superficie, dobleces, centrado) ----------
// La app NO detecta marcas sola (con la cámara del móvil no es fiable): te guía para evaluarlas y te ayuda a medir el centrado.
const CONDS = [['MT', 'Mint'], ['NM', 'Near Mint'], ['EX', 'Excellent'], ['GD', 'Good'], ['LP', 'Light Played'], ['PL', 'Played'], ['PO', 'Poor']];
const COND_LABEL = { MT: 'Mint (MT)', NM: 'Near Mint (NM)', EX: 'Excelente (EX)', GD: 'Buena (GD)', LP: 'Poco jugada (LP)', PL: 'Jugada (PL)', PO: 'Mala (PO)' };
const COND_DEFAULT_MULT = { MT: 1, NM: 1, EX: 0.9, GD: 0.8, LP: 0.7, PL: 0.5, PO: 0.3 };
const CHECK = [
  ['corners', 'Esquinas', ['Perfectas, sin blanco', 'Algún punto blanco muy pequeño', 'Blanqueo visible en varias', 'Redondeadas, dobladas o aplastadas']],
  ['edges', 'Bordes', ['Limpios', 'Pequeños puntos blancos', 'Blanqueo claro o melladuras', 'Muy desgastados o pelados']],
  ['surface', 'Superficie', ['Sin marcas (mirándola con luz)', 'Rozaduras o arañazos muy leves', 'Arañazos visibles o marcas de impresión', 'Arañazos profundos, manchas o holo rayado']],
  ['creases', 'Dobleces y arrugas', ['Ninguno', 'Marca leve (solo se ve inclinándola)', 'Doblez visible', 'Arruga marcada, rotura o agua']],
  ['centering', 'Centrado', ['Muy bueno (55/45 o mejor)', 'Bueno (hasta 60/40)', 'Regular (hasta 70/30)', 'Malo (peor que 70/30)']]
];
function gradeFromCheck(ch) {
  const v = k => +ch[k] || 0, sum = CHECK.reduce((a, [k]) => a + v(k) + (k === 'creases' ? v(k) : 0), 0), mx = Math.max(...CHECK.map(([k]) => v(k))), cr = v('creases');
  if (sum === 0) return 'MT';
  if (sum <= 2 && mx <= 1) return 'NM';
  if (sum <= 4 && mx <= 2 && cr <= 1) return 'EX';
  if (sum <= 6 && mx <= 2 && cr <= 1) return 'GD';
  if (sum <= 9 && cr <= 2) return 'LP';
  if (sum <= 12) return 'PL';
  return 'PO';
}
function psaHint(ch) {   // orientación muy aproximada: PSA decide con sus propios criterios
  const v = k => +ch[k] || 0, sum = CHECK.reduce((a, [k]) => a + v(k), 0);
  if (v('creases') >= 2) return 'PSA 1–4';
  if (sum === 0) return 'PSA 10 posible'; if (sum <= 1) return 'PSA 9–10'; if (sum <= 2) return 'PSA 8–9';
  if (sum <= 4) return 'PSA 7–8'; if (sum <= 6) return 'PSA 5–6'; if (sum <= 9) return 'PSA 3–4'; return 'PSA 1–2';
}
function centeringLevel(worst) {   // worst = % del lado grande (50 = perfecto)
  return worst <= 55.5 ? 0 : worst <= 60.5 ? 1 : worst <= 70.5 ? 2 : 3;
}
function openCondition(c) {
  const ch = { ...(c.condCheck || {}) };
  const base = baseVal(c);
  const draw = () => {
    const cond = gradeFromCheck(ch);
    openSheet(`<h2>Estado de la carta</h2><p class="stats">${esc(c.name)} · ${esc(c.set)}</p>
      <p class="stampnote">Evalúa con luz fuerte, la carta fuera de la funda. Mira esquinas y bordes de cerca, y la superficie inclinándola. La app <b>no detecta marcas sola</b>: no es fiable con la cámara de un móvil. Te guía y te ayuda a medir el centrado.</p>
      <div class="form">${CHECK.map(([k, n, opts]) => `<label>${n}<select data-k="${k}">${opts.map((o, i) => `<option value="${i}" ${(+ch[k] || 0) === i ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`).join('')}</div>
      <div class="sugbox"><div class="stats">Estado sugerido</div><div class="big">${cond} <small class="stats">${esc(CONDS.find(x => x[0] === cond)[1])}</small></div>
        <div class="stats">Orientación PSA: <b>${psaHint(ch)}</b> (aproximada)</div>
        ${base != null ? `<div class="stats">Valor por estado: <b>${eur(Math.round(base * (condMult[cond] ?? 1) * 100) / 100)}</b> (${Math.round((condMult[cond] ?? 1) * 100)} % del precio de mercado, que es para estado NM)</div>` : ''}</div>
      <button class="primary" id="cdSave">Guardar este estado</button>
      <button class="ghost" id="cdLupa" type="button">🔎 Revisar con foto (lupa y medir centrado)</button>
      <details class="backup"><summary>Cuánto vale menos cada estado</summary>
        <p class="stats">Porcentaje del precio de mercado. Son cifras orientativas que puedes cambiar.</p>
        <div class="gradeGrid" style="grid-template-columns:repeat(4,1fr)">${CONDS.map(([k]) => `<label>${k}<input data-m="${k}" type="text" inputmode="decimal" value="${Math.round((condMult[k] ?? 1) * 100)}"></label>`).join('')}</div>
        <label class="chk"><input id="cdAdj" type="checkbox" ${condAdjust ? 'checked' : ''}> Ajustar el valor de mi colección según el estado de cada carta</label>
        <button class="ghost" id="cdMult" type="button">Guardar porcentajes</button></details>`);
    document.querySelectorAll('select[data-k]').forEach(sel => sel.onchange = () => { ch[sel.dataset.k] = +sel.value; draw(); });
    $('cdSave').onclick = () => { c.condCheck = { ...ch }; c.cond = gradeFromCheck(ch); save(); renderColl(); toast(`Estado guardado: ${c.cond}`); openCardChart(c); };
    $('cdLupa').onclick = () => openInspector(c, lvl => { ch.centering = lvl; draw(); });
    $('cdMult').onclick = () => {
      document.querySelectorAll('input[data-m]').forEach(i => { const n = parseNum(i.value); if (n != null) condMult[i.dataset.m] = Math.max(0, Math.min(1.5, n / 100)); });
      condAdjust = $('cdAdj').checked;
      localStorage.setItem('tcg-cond-mult', JSON.stringify(condMult)); localStorage.setItem('tcg-cond-adjust', condAdjust ? '1' : '0');
      renderTotals(); renderColl(); $('cdMult').textContent = 'Guardado ✓';
    };
  };
  draw();
}
const CENTER_STEPS = ['Toca el borde EXTERIOR IZQUIERDO de la carta', 'Toca donde TERMINA el borde de la carta por la IZQUIERDA (donde empieza el dibujo)', 'Toca donde termina el borde por la DERECHA (donde acaba el dibujo)', 'Toca el borde EXTERIOR DERECHO de la carta',
  'Toca el borde EXTERIOR SUPERIOR de la carta', 'Toca donde termina el borde por ARRIBA (donde empieza el dibujo)', 'Toca donde termina el borde por ABAJO', 'Toca el borde EXTERIOR INFERIOR de la carta'];
function centeringFromTaps(t) {   // t: 8 toques (fracciones 0..1): x1..x4 e y1..y4
  const lr = [t[1].x - t[0].x, t[3].x - t[2].x], tb = [t[5].y - t[4].y, t[7].y - t[6].y];
  const pct = a => { const s = a[0] + a[1]; return s > 0 ? Math.round((Math.max(a[0], a[1]) / s) * 100) : null; };
  return { lr: pct(lr), tb: pct(tb), lrArr: lr, tbArr: tb };
}
function openInspector(c, onCentering) {
  openSheet(`<h2>Revisar con foto</h2>
    <p class="stats">Haz o elige una foto de la carta, <b>sola, de frente, con buena luz</b>. No se guarda: es solo para mirarla de cerca y medir el centrado.</p>
    <label class="fileBtn scanOpt">📷 Hacer foto<input id="inCam" type="file" accept="image/*" capture="environment" hidden></label>
    <label class="fileBtn scanOpt alt">🖼 Elegir de la galería<input id="inGal" type="file" accept="image/*" hidden></label><div id="inBox"></div>`);
  const load = f => {
    const url = URL.createObjectURL(f);
    $('inBox').innerHTML = `<div class="lupaCtl"><label>Zoom <input id="inZoom" type="range" min="100" max="500" value="100" step="10"></label>
        <label class="chk"><input id="inEnh" type="checkbox"> Realzar marcas (más contraste)</label>
        <label class="chk"><input id="inBw" type="checkbox"> Blanco y negro</label></div>
      <div class="lupa" id="lupa"><div class="lupaIn" id="lupaIn"><img id="lupaImg" src="${url}" alt=""></div></div>
      <div class="sugbox"><div class="stats"><b>Medir centrado</b></div><p class="stats" id="inStep">Pulsa "Empezar" y toca los puntos que te indico sobre la foto (puedes ampliar para tocar con precisión).</p>
        <button class="ghost" id="inStart" type="button">Empezar a medir</button><div class="stats" id="inRes"></div></div>`;
    const img = $('lupaImg'), box = $('lupaIn');
    const apply = () => {
      box.style.width = $('inZoom').value + '%';
      img.style.filter = [$('inEnh').checked ? 'contrast(1.7) brightness(1.08) saturate(0.7)' : '', $('inBw').checked ? 'grayscale(1)' : ''].filter(Boolean).join(' ');
    };
    for (const id of ['inZoom', 'inEnh', 'inBw']) $(id).oninput = $(id).onchange = apply;
    let taps = [], measuring = false;
    const mark = (x, y) => { const d = document.createElement('i'); d.className = 'tapDot'; d.style.left = x * 100 + '%'; d.style.top = y * 100 + '%'; box.appendChild(d); };
    $('inStart').onclick = () => { taps = []; measuring = true; box.querySelectorAll('.tapDot').forEach(d => d.remove()); $('inRes').textContent = ''; $('inStep').textContent = `1/8 · ${CENTER_STEPS[0]}`; };
    img.onclick = e => {
      if (!measuring) return;
      const r = img.getBoundingClientRect();
      const p = { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
      taps.push(p); mark(p.x, p.y);
      if (taps.length < 8) { $('inStep').textContent = `${taps.length + 1}/8 · ${CENTER_STEPS[taps.length]}`; return; }
      measuring = false;
      const m = centeringFromTaps(taps);
      if (m.lr == null || m.tb == null || m.lrArr.some(v => v <= 0) || m.tbArr.some(v => v <= 0)) { $('inStep').textContent = 'Los puntos no cuadran (revisa el orden). Pulsa "Empezar" y repite.'; return; }
      const worst = Math.max(m.lr, m.tb), lvl = centeringLevel(worst);
      $('inStep').textContent = 'Medido.';
      $('inRes').innerHTML = `Izquierda/derecha: <b>${m.lr}/${100 - m.lr}</b> · Arriba/abajo: <b>${m.tb}/${100 - m.tb}</b><br>Peor lado: ${worst}/${100 - worst} → centrado «${CHECK[4][2][lvl]}».<br><button class="primary" id="inUse" type="button" style="margin-top:8px">Usar en la evaluación</button>`;
      $('inUse').onclick = () => onCentering(lvl);
    };
  };
  for (const id of ['inCam', 'inGal']) $(id).onchange = e => { const f = e.target.files[0]; if (f) load(f); e.target.value = ''; };
}

// ---------- Compartir cartas (imagen o texto por WhatsApp) ----------
// Eliges cartas de tu colección y la app crea una imagen con ellas (foto, nombre, estado y precio si quieres) o un texto,
// y lo envías con el menú de compartir del móvil (WhatsApp, etc.). No sube nada a ningún servidor.
let shareMode = false;
const shareSel = new Set();
const shareKey = (it, isProd) => (isProd ? 'p:' + it.id : 'c:' + it.key);
function setShareMode(on) {
  shareMode = on; shareSel.clear();
  $('shareBtn').textContent = on ? '✕ Salir de compartir' : '📤 Compartir';
  $('shareBar').hidden = !on; updateShareBar();
  document.body.classList.toggle('sharing', on);
  renderColl();
}
function toggleShare(it, isProd) {
  const k = shareKey(it, isProd);
  if (shareSel.has(k)) shareSel.delete(k); else shareSel.add(k);
  updateShareBar(); renderColl();
}
function updateShareBar() {
  const n = shareSel.size;
  $('shareCount').textContent = n ? `${n} seleccionada${n > 1 ? 's' : ''}` : 'Toca las cartas que quieres enseñar';
  $('shareNext').disabled = !n;
}
function visibleShareItems() {   // lo que se ve ahora en la pestaña actual (respeta el buscador)
  const fq = collFilter();
  if (collTab === 'prods') return prods.filter(p => !fq || norm([p.name, p.type, LANG_NAME[p.lang] || p.lang, p.note].filter(Boolean).join(' ')).includes(fq)).map(p => [p, true]);
  return coll.filter(c => !fq || norm([c.name, c.set, c.variant, c.id, c.cond, LANG_NAME[c.lang], c.note].filter(Boolean).join(' ')).includes(fq)).map(c => [c, false]);
}
$('shareBtn').onclick = () => setShareMode(!shareMode);
$('shareAll').onclick = () => { const items = visibleShareItems(); const all = items.every(([it, p]) => shareSel.has(shareKey(it, p))); items.forEach(([it, p]) => (all ? shareSel.delete(shareKey(it, p)) : shareSel.add(shareKey(it, p)))); updateShareBar(); renderColl(); };
$('shareNext').onclick = () => openShareSheet();

const shareData = () => [
  ...coll.filter(c => shareSel.has(shareKey(c, false))).map(c => ({ isProd: false, it: c })),
  ...prods.filter(p => shareSel.has(shareKey(p, true))).map(p => ({ isProd: true, it: p }))
];
function shareLine(d, o) {
  const it = d.it;
  const base = d.isProd ? it.value : cur(it);
  const ask = v => (v < 2 ? Math.max(0.1, Math.round(v * 20) / 20) : v < 20 ? Math.round(v * 2) / 2 : Math.round(v));   // céntimos en las baratas, medios euros, euros enteros en las caras
  const price = o.price === 'none' || base == null ? null : o.price === 'ask' ? ask((base * o.pct) / 100) : base;
  const sub = d.isProd ? [it.type, LANG_NAME[it.lang] || ''].filter(Boolean).join(' · ') : [o.info ? it.set : '', o.info ? String(it.id).split('-').pop() : '', o.info ? (LANG_NAME[it.lang] || '') : '', it.variant && o.info ? it.variant : ''].filter(Boolean).join(' · ');
  const chips = [!d.isProd && o.cond && it.cond ? it.cond : '', o.qty && it.qty > 1 ? `×${it.qty}` : ''].filter(Boolean).join(' · ');
  return { name: it.name, sub, sub2: d.isProd ? '' : '', chips, price, qty: it.qty || 1, img: shareImgUrl(it) };
}
function shareImgUrl(it) {
  const src = it.photo || it.image;
  if (!src) return null;
  const m = String(src).match(/product-images\.tcgplayer\.com\/fit-in\/\d+x\d+\/(\d+)\.jpg/);
  if (m) return `https://tcgplayer-cdn.tcgplayer.com/product/${m[1]}_in_400x400.jpg`;   // este servidor sí permite usar la imagen en un lienzo
  return String(src).replace('/low.webp', '/high.webp');
}
const loadImg = src => new Promise(res => { if (!src) return res(null); const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => res(im); im.onerror = () => res(null); im.src = src; });
function rrect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
function wrapText(ctx, text, maxW, maxLines) {
  const words = String(text).split(/\s+/), lines = []; let cur0 = '';
  for (const w of words) { const t = cur0 ? cur0 + ' ' + w : w; if (ctx.measureText(t).width <= maxW) cur0 = t; else { if (cur0) lines.push(cur0); cur0 = w; } }
  if (cur0) lines.push(cur0);
  if (lines.length > maxLines) { lines.length = maxLines; let l = lines[maxLines - 1]; while (l.length > 1 && ctx.measureText(l + '…').width > maxW) l = l.slice(0, -1); lines[maxLines - 1] = l + '…'; }
  return lines;
}
async function makeShareCanvases(lines, o) {
  const W = 1080, PAD = 28, GAP = 22, COLS = 3, PER = 9;
  const cw = Math.floor((W - 2 * PAD - (COLS - 1) * GAP) / COLS), imgH = Math.round(cw * 1.4), textH = 160, ch = imgH + textH + 14;
  const pages = []; for (let i = 0; i < lines.length; i += PER) pages.push(lines.slice(i, i + PER));
  const out = [];
  for (let pi = 0; pi < pages.length; pi++) {
    const pg = pages[pi], rows = Math.ceil(pg.length / COLS);
    const H = 150 + rows * (ch + GAP) + 70;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#10141d'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#ffcb05'; ctx.font = '700 46px -apple-system, Helvetica, Arial, sans-serif'; ctx.textBaseline = 'alphabetic';
    ctx.fillText(wrapText(ctx, o.title, W - 2 * PAD, 1)[0] || '', PAD, 74);
    ctx.fillStyle = '#8f9ab0'; ctx.font = '400 24px -apple-system, Helvetica, Arial, sans-serif';
    ctx.fillText(`${lines.length} ${o.prod ? 'productos' : 'cartas'}${pages.length > 1 ? ` · parte ${pi + 1} de ${pages.length}` : ''}${o.note ? ' · ' + o.note : ''}`.slice(0, 80), PAD, 114);
    const imgs = await Promise.all(pg.map(l => loadImg(l.img)));
    for (let i = 0; i < pg.length; i++) {
      const l = pg[i], col = i % COLS, row = Math.floor(i / COLS), x = PAD + col * (cw + GAP), y = 150 + row * (ch + GAP);
      ctx.fillStyle = '#1b2231'; rrect(ctx, x, y, cw, ch, 18); ctx.fill();
      const im = imgs[i];
      if (im) { const k = Math.min((cw - 20) / im.width, imgH / im.height), w = im.width * k, h = im.height * k; ctx.drawImage(im, x + (cw - w) / 2, y + 10 + (imgH - h) / 2, w, h); }
      else { ctx.fillStyle = '#0d111a'; rrect(ctx, x + 10, y + 10, cw - 20, imgH - 10, 12); ctx.fill(); ctx.fillStyle = '#8f9ab0'; ctx.font = '400 22px -apple-system, Helvetica, Arial, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('Sin imagen', x + cw / 2, y + imgH / 2); ctx.textAlign = 'left'; }
      let ty = y + imgH + 38;
      ctx.fillStyle = '#eef1f7'; ctx.font = '700 25px -apple-system, Helvetica, Arial, sans-serif';
      for (const t of wrapText(ctx, l.name, cw - 24, 2)) { ctx.fillText(t, x + 12, ty); ty += 29; }
      ctx.fillStyle = '#8f9ab0'; ctx.font = '400 19px -apple-system, Helvetica, Arial, sans-serif';
      for (const t of wrapText(ctx, l.sub, cw - 24, 2)) { ctx.fillText(t, x + 12, ty); ty += 24; }
      if (l.chips) { ctx.fillStyle = '#ffcb05'; ctx.font = '700 20px -apple-system, Helvetica, Arial, sans-serif'; ctx.fillText(l.chips, x + 12, ty); }
      if (l.price != null) {
        ctx.fillStyle = '#ffffff'; ctx.font = '800 32px -apple-system, Helvetica, Arial, sans-serif'; ctx.textAlign = 'right';
        const ptxt = eur(l.price); ctx.fillText(ptxt, x + cw - 12, y + ch - 14);
        if (l.qty > 1) { const pw = ctx.measureText(ptxt).width; ctx.fillStyle = '#8f9ab0'; ctx.font = '400 18px -apple-system, Helvetica, Arial, sans-serif'; ctx.fillText('c/u', x + cw - 12 - pw - 8, y + ch - 14); }
        ctx.textAlign = 'left';
      }
    }
    ctx.fillStyle = '#4b566c'; ctx.font = '400 20px -apple-system, Helvetica, Arial, sans-serif';
    ctx.fillText(`TCG Precios · ${new Date().toLocaleDateString('es-ES')}`, PAD, H - 26);
    out.push(cv);
  }
  return out;
}
function shareText(lines, o) {
  const total = lines.reduce((a, l) => a + (l.price ?? 0) * l.qty, 0);
  const rows = lines.map((l, i) => `${i + 1}. ${l.name}${l.sub ? ` (${l.sub})` : ''}${l.chips ? ` · ${l.chips}` : ''}${l.price != null ? ` · ${eur(l.price)}${l.qty > 1 ? ' c/u' : ''}` : ''}`);
  return `*${o.title}*\n${rows.join('\n')}${o.price !== 'none' && lines.some(l => l.price != null) ? `\n\nTotal: ${eur(total)}` : ''}${o.note ? `\n\n${o.note}` : ''}`;
}
async function shareFile(blob, name, text) {
  const file = new File([blob], name, { type: 'image/png' });
  try { if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], text }); return; } }
  catch (e) { if (e && e.name === 'AbortError') return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  toast('Imagen guardada: ábrela desde Fotos o Archivos y envíala por WhatsApp');
}
function openShareSheet() {
  const items = shareData(), anyCard = items.some(d => !d.isProd), allProd = items.length && items.every(d => d.isProd);
  const opt = { title: allProd ? 'Mis productos Pokémon' : 'Mis cartas Pokémon', price: 'none', pct: 90, cond: true, qty: true, info: true, note: '' };
  openSheet(`<h2>Compartir ${items.length} ${allProd ? 'producto' : 'carta'}${items.length > 1 ? 's' : ''}</h2>
    <div class="form">
      <label>Título<input id="shTitle" type="text" value="${esc(opt.title)}"></label>
      <label>Precios<select id="shPrice"><option value="none">No enseñar precios</option><option value="mkt">Valor de mercado (el que usa la app)</option><option value="ask">Precio que pido: valor × porcentaje</option></select></label>
      <label id="shPctL" hidden>Porcentaje del valor<select id="shPct">${[...new Set([100, ...pcts])].sort((a, b) => b - a).map(p => `<option value="${p}" ${p === 90 ? 'selected' : ''}>${p} %</option>`).join('')}</select></label>
      <label class="chk"><input id="shInfo" type="checkbox" checked> Colección, número e idioma</label>
      ${anyCard ? '<label class="chk"><input id="shCond" type="checkbox" checked> Estado (si lo evaluaste)</label>' : ''}
      <label class="chk"><input id="shQty" type="checkbox" checked> Cantidad (si tienes más de una)</label>
      <label>Mensaje (opcional)<input id="shNote" type="text" placeholder="ej. Acepto cambios"></label>
    </div>
    <button class="primary" id="shImg" type="button">🖼 Crear imagen</button>
    <button class="ghost" id="shTxt" type="button">📝 Enviar como texto</button>
    <div id="shOut"></div>`);
  const read = () => ({ title: $('shTitle').value.trim() || opt.title, price: $('shPrice').value, pct: +$('shPct').value, info: $('shInfo').checked, cond: $('shCond') ? $('shCond').checked : false, qty: $('shQty').checked, note: $('shNote').value.trim(), prod: allProd });
  $('shPrice').onchange = () => { $('shPctL').hidden = $('shPrice').value !== 'ask'; };
  $('shTxt').onclick = async () => {
    const o = read(), text = shareText(items.map(d => shareLine(d, o)), o);
    try { if (navigator.share) { await navigator.share({ text }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  };
  $('shImg').onclick = async () => {
    const o = read(); $('shImg').disabled = true; $('shImg').textContent = 'Creando imagen…';
    try {
      const canvases = await makeShareCanvases(items.map(d => shareLine(d, o)), o);
      const blobs = await Promise.all(canvases.map(cv => new Promise(res => cv.toBlob(res, 'image/png'))));
      const text = o.note || '';
      $('shOut').innerHTML = `<p class="stats">Toca <b>Enviar</b> y elige WhatsApp${blobs.length > 1 ? ` (son ${blobs.length} imágenes, envía cada una)` : ''}.</p>` + blobs.map((b, i) => `<div class="shotWrap"><img class="shot" src="${URL.createObjectURL(b)}" alt=""><button class="primary shSend" data-i="${i}" type="button">📤 Enviar${blobs.length > 1 ? ` ${i + 1} de ${blobs.length}` : ''}</button></div>`).join('');
      $('shOut').querySelectorAll('.shSend').forEach(btn => { btn.onclick = () => shareFile(blobs[+btn.dataset.i], `mis-cartas-${+btn.dataset.i + 1}.png`, text); });
      $('shImg').textContent = '🖼 Crear de nuevo'; $('shImg').disabled = false;
      $('shOut').scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    } catch (e) { $('shOut').innerHTML = `<p class="msg">No se pudo crear la imagen: ${esc(e.message || e)}</p>`; $('shImg').textContent = '🖼 Crear imagen'; $('shImg').disabled = false; }
  };
}

// ---------- Inicio ----------
renderTotals();
loadSets();
if ('serviceWorker' in navigator) {
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  // Cuando hay una versión nueva de la app, se recarga sola (no hace falta volver a añadir el icono).
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController && !reloading) { reloading = true; location.reload(); } });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
    reg.update();
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update(); });
  }).catch(() => {});
}
$('appVersion').textContent = APP_VERSION;
$('updateAppBtn').onclick = async () => {
  $('updateAppBtn').textContent = 'Actualizando…';
  try {
    const regs = await navigator.serviceWorker.getRegistrations();
    await Promise.all(regs.map(r => r.unregister()));
    await Promise.all((await caches.keys()).map(k => caches.delete(k)));
  } catch {}
  location.reload();
};
idleStatus();
if (coll.length || prods.length) showTab('coll');
if (CLOUD_ON && !session && !localStorage.getItem(SKIP_KEY)) showGate(); else startFlow();
