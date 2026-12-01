'use strict';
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
const save = () => localStorage.setItem(STORE_KEY, JSON.stringify(coll));

// ---------- API ----------
async function api(path) {
  const r = await fetch(API + path);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
const imgUrl = (c, q = 'low') => (c.image ? `${c.image}/${q}.webp` : null);

// Devuelve el precio de una variante (o de la carta si no hay detalle por variante).
function priceOf(card, variantId) {
  const v = (card.variants_detailed || []).find(x => x.variantId === variantId);
  const cm = v?.pricing?.cardmarket ?? card.pricing?.cardmarket;
  if (!cm) return null;
  return { value: cm.trend ?? cm.avg ?? cm.low ?? null, low: cm.low, trend: cm.trend, avg: cm.avg, avg1: cm.avg1, avg7: cm.avg7, avg30: cm.avg30, idProduct: v?.thirdParty?.cardmarket ?? cm.idProduct, updated: cm.updated };
}
const variantLabel = v => [v.type, v.foil, v.size && v.size !== 'standard' && v.size !== 'estándar' ? v.size : null].filter(Boolean).join(' · ');

// ---------- Navegación ----------
function showTab(name) {
  $('viewSearch').hidden = name !== 'search';
  $('viewColl').hidden = name !== 'coll';
  $('tabSearch').classList.toggle('active', name === 'search');
  $('tabColl').classList.toggle('active', name === 'coll');
  if (name === 'coll') renderColl();
}
$('tabSearch').onclick = () => showTab('search');
$('tabColl').onclick = () => showTab('coll');

// ---------- Búsqueda ----------
// view: 'cards' (búsqueda por nombre), 'sets' (lista de colecciones), 'setcards' (cartas de una colección)
let searchState = { q: '', lang: 'es', mode: 'card', view: 'cards', page: 1 };
let setCards = [], setShown = 0, searchToken = 0;
const cardCache = new Map();
const getCard = (lang, id) => {
  const k = lang + ':' + id;
  if (!cardCache.has(k)) cardCache.set(k, api(`/${lang}/cards/${encodeURIComponent(id)}`).catch(e => { cardCache.delete(k); throw e; }));
  return cardCache.get(k);
};

$('mode').onchange = () => { $('q').placeholder = $('mode').value === 'set' ? 'Colección (ej. 30 aniversario, Escarlata)' : 'Nombre de la carta (ej. Charizard)'; };
$('searchForm').onsubmit = e => {
  e.preventDefault();
  searchState = { q: $('q').value.trim(), lang: $('lang').value, mode: $('mode').value, view: 'cards', page: 1 };
  if (!searchState.q) return;
  resetResults();
  if (searchState.mode === 'set') runSetSearch(); else runSearch();
};
$('moreBtn').onclick = () => {
  if (searchState.view === 'setcards') showSetCards();
  else { searchState.page++; runSearch(); }
};
$('backBtn').onclick = () => { resetResults(); runSetSearch(); };
function resetResults() {
  searchToken++;
  $('results').innerHTML = '';
  $('results').className = 'grid';
  $('setHeader').hidden = true;
  $('moreBtn').hidden = true;
  $('searchMsg').textContent = '';
}

// Dibuja tarjetas y rellena el precio de cada una en segundo plano.
function renderCardTiles(list, lang) {
  const tiles = [];
  for (const c of list) {
    const el = document.createElement('button');
    el.className = 'card';
    const img = imgUrl(c);
    el.innerHTML = `${img ? `<img loading="lazy" src="${esc(img)}" alt="">` : '<div class="noimg">Sin imagen</div>'}
      <div class="nm">${esc(c.name)}</div><div class="sub">${esc(c.id)}</div><div class="pr">…</div>`;
    el.onclick = () => openCard(c.id, lang);
    $('results').appendChild(el);
    tiles.push({ el, id: c.id });
  }
  loadPrices(tiles, lang, searchToken);
}
async function loadPrices(tiles, lang, token) {
  const queue = [...tiles];
  const worker = async () => {
    while (queue.length && token === searchToken) {
      const t = queue.shift();
      const pr = t.el.querySelector('.pr');
      try {
        const card = await getCard(lang, t.id);
        const p = priceOf(card, card.variants_detailed?.[0]?.variantId);
        pr.innerHTML = p?.value != null ? `${eur(p.value)} <small>tendencia</small>` : 'Sin precio';
        if (p?.value == null) pr.style.color = 'var(--mut)';
      } catch { pr.textContent = '—'; }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
}

async function runSearch() {
  const { q, lang, page } = searchState;
  const token = searchToken;
  $('searchMsg').textContent = 'Buscando…';
  $('moreBtn').hidden = true;
  try {
    const list = await api(`/${lang}/cards?name=${encodeURIComponent(q)}&pagination:page=${page}&pagination:itemsPerPage=${PAGE_SIZE}`);
    if (token !== searchToken) return;
    if (!list.length && page === 1) { $('searchMsg').textContent = 'Sin resultados.'; return; }
    $('searchMsg').textContent = '';
    renderCardTiles(list, lang);
    $('moreBtn').hidden = list.length < PAGE_SIZE;
  } catch (err) {
    $('searchMsg').textContent = 'Error de red. Inténtalo de nuevo.';
  }
}

// ---------- Búsqueda por colección ----------
async function runSetSearch() {
  const { q, lang } = searchState;
  const token = searchToken;
  searchState.view = 'sets';
  $('searchMsg').textContent = 'Buscando colecciones…';
  try {
    const sets = await api(`/${lang}/sets?name=${encodeURIComponent(q)}`);
    if (token !== searchToken) return;
    if (!sets.length) { $('searchMsg').textContent = 'Sin colecciones con ese nombre.'; return; }
    $('searchMsg').textContent = `${sets.length} colecciones. Toca una para ver sus cartas.`;
    $('results').className = '';
    for (const st of sets) {
      const el = document.createElement('button');
      el.className = 'row setRow';
      el.innerHTML = `<div class="info"><b>${esc(st.name)}</b><small>${esc(st.id)} · ${esc(st.cardCount?.total)} cartas</small></div><span>›</span>`;
      el.onclick = () => openSet(st.id, st.name);
      $('results').appendChild(el);
    }
  } catch {
    $('searchMsg').textContent = 'Error de red. Inténtalo de nuevo.';
  }
}
async function openSet(id, name) {
  const lang = searchState.lang;
  resetResults();
  searchState.view = 'setcards';
  $('setTitle').textContent = name;
  $('setHeader').hidden = false;
  $('searchMsg').textContent = 'Cargando cartas…';
  const token = searchToken;
  try {
    const set = await api(`/${lang}/sets/${encodeURIComponent(id)}`);
    if (token !== searchToken) return;
    setCards = set.cards || [];
    setShown = 0;
    $('searchMsg').textContent = `${setCards.length} cartas.`;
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

// ---------- Ficha de carta ----------
async function openCard(id, lang) {
  openSheet('<p class="msg">Cargando…</p>');
  try {
    const card = await getCard(lang, id);
    const variants = card.variants_detailed?.length
      ? card.variants_detailed
      : [{ variantId: 'default', type: 'normal' }];
    let sel = variants[0].variantId;
    const draw = () => {
      const p = priceOf(card, sel);
      $('sheetContent').innerHTML = `
        <div class="detail">
          ${imgUrl(card) ? `<img src="${esc(imgUrl(card, 'high'))}" alt="">` : ''}
          <div>
            <h2>${esc(card.name)}</h2>
            <div class="stats">${esc(card.set?.name)} · ${esc(card.localId)}/${esc(card.set?.cardCount?.official)}<br>${esc(card.rarity)} · ${LANGS[lang]}</div>
            ${p?.idProduct ? `<a class="cmlink" href="https://www.cardmarket.com/es/Pokemon/Products?idProduct=${encodeURIComponent(p.idProduct)}" target="_blank" rel="noopener">Ver en Cardmarket ↗</a>` : ''}
          </div>
        </div>
        <table class="ptable">
          <tr><td>Desde</td><td>${eur(p?.low)}</td></tr>
          <tr class="main"><td>Tendencia de precio</td><td>${eur(p?.trend)}</td></tr>
          <tr><td>Precio medio de venta</td><td>${eur(p?.avg)}</td></tr>
          <tr><td>Media 30 días</td><td>${eur(p?.avg30)}</td></tr>
          <tr><td>Media 7 días</td><td>${eur(p?.avg7)}</td></tr>
          <tr><td>Media 1 día</td><td>${eur(p?.avg1)}</td></tr>
        </table>
        <p class="stats">Variante elegida (toca otra para cambiar). Actualizado: ${p?.updated ? new Date(p.updated).toLocaleDateString('es-ES') : '—'}</p>
        <div class="vlist">${variants.map(v => `<button class="vopt ${v.variantId === sel ? 'sel' : ''}" data-v="${esc(v.variantId)}"><span>${esc(variantLabel(v) || 'normal')}</span><b>${eur(priceOf(card, v.variantId)?.value)}</b></button>`).join('')}</div>
        <button class="primary" id="addBtn">Añadir a mi colección</button>
        <p class="msg">Precios de Cardmarket en EUR, vía TCGdex. Son los de la carta en cualquier estado y vendedor, no por estado concreto. El valor de tu colección usa la <b>Tendencia</b>.</p>`;
      document.querySelectorAll('.vopt').forEach(b => b.onclick = () => { sel = b.dataset.v; draw(); });
      $('addBtn').onclick = () => {
        const v = variants.find(x => x.variantId === sel);
        const key = `${lang}:${card.id}:${sel}`;
        const p2 = priceOf(card, sel);
        const ex = coll.find(x => x.key === key);
        if (ex) ex.qty++;
        else coll.push({
          key, id: card.id, lang, variantId: sel, variant: variantLabel(v) || 'normal', qty: 1,
          name: card.name, set: card.set?.name || '', image: imgUrl(card),
          price: p2?.value ?? null, prevPrice: null, updated: Date.now(), history: p2?.value != null ? [[Date.now(), p2.value]] : []
        });
        save(); renderTotals();
        $('addBtn').textContent = 'Añadida ✓';
      };
    };
    draw();
  } catch {
    $('sheetContent').innerHTML = '<p class="msg">No se pudo cargar la carta.</p>';
  }
}
function openSheet(html) { $('sheetContent').innerHTML = html; $('sheet').hidden = false; }
$('sheetClose').onclick = () => { $('sheet').hidden = true; };
$('sheet').onclick = e => { if (e.target === $('sheet')) $('sheet').hidden = true; };


// ---------- Gráficos ----------
const TOTAL_KEY = 'tcg-total-history-v1';
let totalHist = [];
try { totalHist = JSON.parse(localStorage.getItem(TOTAL_KEY)) || []; } catch { totalHist = []; }
function collTotal() { return coll.reduce((a, c) => a + (c.price ?? 0) * c.qty, 0); }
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
async function openCardChart(c) {
  openSheet(`<h2>${esc(c.name)}</h2><p class="stats">${esc(c.set)} · ${LANGS[c.lang]} · ${esc(c.variant)}</p><p class="msg">Cargando…</p>`);
  let own = lineChart((c.history || []).map(p => [dayLabel(p[0]), p[1]]));
  let market = '<p class="msg">No disponible.</p>';
  try {
    const card = await api(`/${c.lang}/cards/${encodeURIComponent(c.id)}`);
    const p = priceOf(card, c.variantId);
    if (p) {
      const now = Date.now(), D = 86400000;
      market = lineChart([[dayLabel(now - 30 * D), p.avg30], [dayLabel(now - 7 * D), p.avg7], [dayLabel(now - 1 * D), p.avg1], [dayLabel(now), p.value]]);
    }
  } catch {}
  $('sheetContent').innerHTML = `<h2>${esc(c.name)}</h2><p class="stats">${esc(c.set)} · ${LANGS[c.lang]} · ${esc(c.variant)}</p>
    <h3>Últimos 30 días (medias Cardmarket)</h3>${market}
    <h3>Mi historial</h3>${own}`;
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
    tot += (c.price ?? 0) * c.qty;
    if (c.prevPrice != null) anyPrev = true;
    prev += (c.prevPrice ?? c.price ?? 0) * c.qty;
  }
  $('totalValue').textContent = eur(tot);
  $('totalDelta').innerHTML = anyPrev && tot !== prev ? deltaHtml(tot, prev) + ' desde la última actualización' : '';
  $('collCount').textContent = coll.length ? `(${coll.reduce((a, c) => a + c.qty, 0)})` : '';
}
function renderColl() {
  renderTotals();
  const box = $('collList');
  if (!coll.length) { box.innerHTML = '<p class="msg">Aún no tienes cartas. Búscalas y añádelas.</p>'; return; }
  box.innerHTML = '';
  for (const c of [...coll].sort((a, b) => (b.price ?? 0) * b.qty - (a.price ?? 0) * a.qty)) {
    const row = document.createElement('div');
    row.className = 'row';
    row.innerHTML = `${c.image ? `<img loading="lazy" src="${esc(c.image)}" alt="">` : '<div class="noimg">—</div>'}
      <div class="info"><b>${esc(c.name)}</b><small>${esc(c.set)} · ${LANGS[c.lang]} · ${esc(c.variant)}</small><br>
        <small>${eur(c.price)} c/u · ${deltaHtml(c.price, c.prevPrice)}</small></div>
      <div class="right"><b>${eur((c.price ?? 0) * c.qty)}</b>
        <div class="qty"><button data-a="-">−</button><span>${c.qty}</span><button data-a="+">+</button></div></div>`;
    row.querySelector('.info').onclick = () => openCardChart(c);
    const im = row.querySelector('img'); if (im) im.onclick = () => openCardChart(c);
    row.querySelectorAll('.qty button').forEach(b => b.onclick = () => {
      c.qty += b.dataset.a === '+' ? 1 : -1;
      if (c.qty <= 0) coll = coll.filter(x => x !== c);
      save(); renderColl();
    });
    box.appendChild(row);
  }
}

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
        const p = priceOf(await cache.get(k), c.variantId);
        if (p?.value != null) {
          if (p.value !== c.price) c.prevPrice = c.price;
          c.price = p.value;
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
$('chartBtn').onclick = openTotalChart;

// ---------- Exportar / importar (copia y paso entre dispositivos) ----------
$('exportBtn').onclick = () => {
  const blob = new Blob([JSON.stringify(coll, null, 2)], { type: 'application/json' });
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
    const data = JSON.parse(await f.text());
    if (!Array.isArray(data) || data.some(x => !x.key || !x.id || !x.lang)) throw new Error();
    for (const it of data) {
      const ex = coll.find(x => x.key === it.key);
      if (ex) ex.qty = Math.max(ex.qty, it.qty); else coll.push(it);
    }
    save(); renderColl();
    $('refreshMsg').textContent = 'Colección importada.';
  } catch { $('refreshMsg').textContent = 'Archivo no válido.'; }
  e.target.value = '';
};

// ---------- Inicio ----------
renderTotals();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
if (coll.length) { showTab('coll'); refreshPrices(); }
