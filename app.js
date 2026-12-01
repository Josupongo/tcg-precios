'use strict';
const APP_VERSION = 'v14';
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
const save = () => {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(coll));
    localStorage.setItem(PROD_KEY, JSON.stringify(prods));
  } catch { alert('No hay espacio para guardar. Pulsa Exportar para tener una copia y quita fotos de productos.'); }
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
  const cm = v?.pricing?.cardmarket ?? card.pricing?.cardmarket;
  if (!cm) return null;
  return { value: cm.trend ?? cm.avg ?? cm.low ?? null, sugg: suggestPrice(cm), low: cm.low, trend: cm.trend, avg: cm.avg, avg1: cm.avg1, avg7: cm.avg7, avg30: cm.avg30, idProduct: v?.thirdParty?.cardmarket ?? cm.idProduct, updated: cm.updated };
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
let searchState = { q: '', lang: 'es', setId: '', page: 1 };
let setCards = [], setShown = 0, searchToken = 0;
const cardCache = new Map();
const getCard = (lang, id) => {
  const k = lang + ':' + id;
  if (!cardCache.has(k)) cardCache.set(k, api(`/${lang}/cards/${encodeURIComponent(id)}`).catch(e => { cardCache.delete(k); throw e; }));
  return cardCache.get(k);
};

// Desplegable con todas las colecciones del idioma elegido (las más nuevas primero).
async function loadSets() {
  const lang = $('lang').value;
  const sel = $('setSel');
  sel.innerHTML = '<option value="">Todas las colecciones</option>';
  try {
    const sets = (await api(`/${lang}/sets`)).reverse();
    if (lang !== $('lang').value) return;
    for (const st of sets) {
      const o = document.createElement('option');
      o.value = st.id;
      o.textContent = `${st.name} (${st.cardCount?.total ?? '?'})`;
      sel.appendChild(o);
    }
  } catch { /* se queda solo "Todas" */ }
}
$('lang').onchange = () => { hideSug(); loadSets(); };
$('setSel').onchange = () => { hideSug(); $('searchForm').requestSubmit(); };

$('searchForm').onsubmit = e => {
  e.preventDefault();
  hideSug();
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
  const lang = $('lang').value, setId = $('setSel').value;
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
  clearTimeout(sugTimer);
  const q = $('q').value.trim();
  if (q.length < 2) { hideSug(); return; }
  sugTimer = setTimeout(async () => {
    const tok = ++sugToken;
    try {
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
$('q').addEventListener('blur', () => setTimeout(hideSug, 200));
$('moreBtn').onclick = () => {
  if (searchState.setId) showSetCards();
  else { searchState.page++; runSearch(); }
};
function resetResults() {
  searchToken++;
  $('results').innerHTML = '';
  $('moreBtn').hidden = true;
  $('searchMsg').textContent = '';
}

const noImgEl = () => { const d = document.createElement('div'); d.className = 'noimg'; d.textContent = 'Sin imagen'; return d; };

// Dibuja tarjetas y rellena precio y foto que falte en segundo plano.
function renderCardTiles(list, lang) {
  const tiles = [];
  for (const c of list) {
    const el = document.createElement('div');
    el.className = 'card resCard';
    el.setAttribute('role', 'button');
    const img = imgUrl(c);
    el.innerHTML = `${img ? `<img loading="lazy" src="${esc(img)}" alt="">` : '<div class="noimg">Cargando…</div>'}
      <div class="nm">${esc(c.name)}</div><div class="sub">${esc(c.id)}</div><div class="pr">…</div>
      <button type="button" class="addq" aria-label="Añadir a mi colección">+</button>`;
    el.onclick = () => openCard(c.id, lang);
    const aq = el.querySelector('.addq');
    aq.onclick = e => { e.stopPropagation(); quickAdd(lang, c.id, aq); };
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
        const sub = t.el.querySelector('.sub');
        if (card.set?.name) sub.innerHTML = `<b class="setname">${esc(card.set.name)}</b><br>${esc(card.localId)}${card.set.cardCount?.official ? '/' + esc(card.set.cardCount.official) : ''}${card.rarity ? ' · ' + esc(card.rarity) : ''}`;
        const p = priceOf(card, card.variants_detailed?.[0]?.variantId);
        pr.innerHTML = p?.value != null
          ? `<div class="pl"><span>Desde</span><b>${eur(p.low)}</b></div><div class="pl"><span>Tendencia</span><b>${eur(p.trend)}</b></div><div class="pl sg"><span>Sugerido</span><b>${eur(p.sugg)}</b></div>`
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

// ---------- Cartas de una colección (con filtro opcional por nombre) ----------
async function openSet() {
  const { lang, setId, q } = searchState;
  const token = searchToken;
  $('searchMsg').textContent = 'Cargando cartas…';
  try {
    const set = await api(`/${lang}/sets/${encodeURIComponent(setId)}`);
    if (token !== searchToken) return;
    setCards = (set.cards || []).filter(c => !q || norm(c.name).includes(norm(q)));
    setShown = 0;
    $('searchMsg').textContent = setCards.length
      ? `${set.name}: ${setCards.length} cartas${q ? ` con "${q}"` : ''}.`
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
function addCardToColl(card, lang, variantId, qty = 1, cost = null, date = today()) {
  const variants = cardVariants(card);
  const v = variants.find(x => x.variantId === variantId) || variants[0];
  const key = `${lang}:${card.id}:${v.variantId}`;
  const p2 = priceOf(card, v.variantId);
  let it = coll.find(x => x.key === key);
  if (it) it.qty += qty;
  else {
    it = {
      key, id: card.id, lang, variantId: v.variantId, variant: variantLabel(v) || 'normal', qty,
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
        <span><b>${eur(priceOf(card, v.variantId)?.sugg)}</b> <button type="button" class="addv" data-v="${esc(v.variantId)}">+</button></span></div>`).join('')}</div>
      <button class="ghost" id="vpMore" type="button">Ver ficha completa (precio pagado, cantidad…)</button>`;
    document.querySelectorAll('.addv').forEach(b => b.onclick = () => {
      addCardToColl(card, lang, b.dataset.v);
      toast(`Añadida: ${card.name}`);
      draw();
    });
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
  return `<div class="sugbox"><div class="stats">Precio justo sugerido (ventas recientes)</div>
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
    const form = { qty: '1', cost: '', date: today() };
    const draw = () => {
      const p = priceOf(card, sel);
      $('sheetContent').innerHTML = `
        <div class="detail">
          ${cardImage(card, 'high') ? `<img src="${esc(cardImage(card, 'high'))}" alt="" ${tcgpImg(tcgpId(card)) ? `onerror="this.onerror=null;this.src='${esc(tcgpImg(tcgpId(card)))}'"` : ''}>` : ''}
          <div>
            <h2>${esc(card.name)}</h2>
            <div class="stats">${esc(card.set?.name)} · ${esc(card.localId)}/${esc(card.set?.cardCount?.official)}<br>${esc(card.rarity)} · ${LANGS[lang]}</div>
            ${p?.idProduct ? `<a class="cmlink" href="https://www.cardmarket.com/es/Pokemon/Products?idProduct=${encodeURIComponent(p.idProduct)}" target="_blank" rel="noopener">Ver en Cardmarket ↗</a>` : ''}
          </div>
        </div>
        ${p?.sugg != null ? suggestBox(p) : ''}
        <table class="ptable">
          <tr><td>Desde (oferta más barata)</td><td>${eur(p?.low)}</td></tr>
          <tr class="main"><td>Tendencia de precio</td><td>${eur(p?.trend)}</td></tr>
          <tr><td>Precio medio de venta</td><td>${eur(p?.avg)}</td></tr>
          <tr><td>Media 30 días</td><td>${eur(p?.avg30)}</td></tr>
          <tr><td>Media 7 días</td><td>${eur(p?.avg7)}</td></tr>
          <tr><td>Media 1 día</td><td>${eur(p?.avg1)}</td></tr>
        </table>
        <p class="stats">Variante elegida (toca otra para cambiar). Actualizado: ${p?.updated ? new Date(p.updated).toLocaleDateString('es-ES') : '—'}</p>
        <div class="vlist">${variants.map(v => `<button class="vopt ${v.variantId === sel ? 'sel' : ''}" data-v="${esc(v.variantId)}"><span>${esc(variantLabel(v) || 'normal')}</span><b>${eur(priceOf(card, v.variantId)?.sugg)}</b></button>`).join('')}</div>
        <div class="form">
          <p class="stats">Si salió de un sobre, déjalo vacío (cuenta 0 €). Si quieres, pon lo que te costó el sobre repartido entre sus cartas.</p>
          <label>Cantidad<input id="buyQty" type="number" min="1" inputmode="numeric" value="${esc(form.qty)}"></label>
          <label>Precio pagado por carta (€)<input id="buyCost" type="text" inputmode="decimal" placeholder="vacío = salió de un sobre (0 €)" value="${esc(form.cost)}"></label>
          <label>Fecha de compra<input id="buyDate" type="date" value="${esc(form.date)}"></label>
          ${p?.sugg != null ? `<button type="button" class="ghost" id="useSugg">Usar precio sugerido (${eur(p.sugg)})</button>` : ''}
        </div>
        <button class="primary" id="addBtn">Añadir a mi colección</button>
        <p class="msg">Precios de Cardmarket en EUR, vía TCGdex, sin distinguir estado ni vendedor. El <b>sugerido</b> es una media ponderada de las ventas medias de 1, 7 y 30 días (más peso a 7 días). Es una estimación, no el precio de una venta concreta.</p>`;
      document.querySelectorAll('.vopt').forEach(b => b.onclick = () => { sel = b.dataset.v; draw(); });
      for (const [id, k] of [['buyQty', 'qty'], ['buyCost', 'cost'], ['buyDate', 'date']]) {
        $(id).oninput = $(id).onchange = () => { form[k] = $(id).value; };
      }
      if ($('useSugg')) $('useSugg').onclick = () => { form.cost = numStr(p.sugg); $('buyCost').value = form.cost; };
      $('addBtn').onclick = () => {
        const qty = Math.max(1, parseInt(form.qty, 10) || 1), cost = parseNum(form.cost), date = form.date || today();
        addCardToColl(card, lang, sel, qty, cost, date);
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
let valMode = localStorage.getItem('tcg-valmode') || 'sugg'; // 'sugg' | 'trend'
const cur = c => (valMode === 'sugg' ? (c.sugg ?? c.price) : c.price);
const prv = c => (valMode === 'sugg' ? c.prevSugg : c.prevPrice);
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
function purchaseHtml(c) {
  const u = unitCost(c), pl = profitOf(c, cur(c));
  return `<div class="sugbox"><div class="stats">Mi compra · ${c.qty} ud.</div>
    <div class="form"><label>Precio medio pagado por carta (€)<input id="ecCost" type="text" inputmode="decimal" value="${u != null ? numStr(u) : ''}" placeholder="vacío = salió de un sobre (0 €)"></label></div>
    ${pl != null ? `<div class="stats">Beneficio / pérdida actual: ${plHtml(pl)}</div>` : ''}
    ${(c.buys || []).length ? `<div class="stats">Registro de compras:<br>${c.buys.map(b => `${esc(b.date)} · ${esc(b.qty)} ud · ${b.cost != null ? eur(b.cost) : 'sin precio'}`).join('<br>')}</div>` : ''}
    <button class="primary" id="ecSave">Guardar precio pagado</button>
    <button class="ghost" id="ecSell">Vender en Wallapop</button>
    <button class="danger" id="ecDel" style="margin-top:8px">Quitar de mi colección</button></div>`;
}
async function openCardChart(c) {
  const head = `<h2>${esc(c.name)}</h2><p class="stats">${esc(c.set)} · ${LANGS[c.lang]} · ${esc(c.variant)}</p>`;
  openSheet(head + '<p class="msg">Cargando…</p>');
  let card = null;
  try { card = await getCard(c.lang, c.id); } catch {}
  const vs = card ? cardVariants(card) : [];
  const owned = v => coll.find(x => x.key === `${c.lang}:${c.id}:${v.variantId}`)?.qty || 0;
  const link = card && priceOf(card, c.variantId)?.idProduct
    ? `<a class="cmlink" href="https://www.cardmarket.com/es/Pokemon/Products?idProduct=${encodeURIComponent(priceOf(card, c.variantId).idProduct)}" target="_blank" rel="noopener">Ver en Cardmarket ↗</a>` : '';
  $('sheetContent').innerHTML = `${head}${link}
    ${purchaseHtml(c)}
    ${vs.length > 1 ? `<h3>Variantes de esta carta</h3><div class="vlist">${vs.map(v => `<div class="vopt"><span>${esc(variantLabel(v) || 'normal')}${owned(v) ? ` <small class="stats">(tienes ×${owned(v)})</small>` : ''}</span>
      <span><b>${eur(priceOf(card, v.variantId)?.sugg)}</b> <button type="button" class="addv" data-v="${esc(v.variantId)}">+</button></span></div>`).join('')}</div>` : ''}`;
  document.querySelectorAll('.addv').forEach(b => b.onclick = () => {
    addCardToColl(card, c.lang, b.dataset.v);
    toast(`Añadida: ${card.name}`);
    openCardChart(c);
  });
  $('ecSave').onclick = () => {
    const v = parseNum($('ecCost').value);
    if (v == null) { c.costQty = 0; c.costTotal = 0; } else { c.costQty = c.qty; c.costTotal = v * c.qty; }
    save(); renderColl(); $('ecSave').textContent = 'Guardado ✓';
  };
  $('ecSell').onclick = () => openSell(c, 'card');
  $('ecDel').onclick = () => {
    if (confirm('¿Quitar esta carta de tu colección?')) { coll = coll.filter(x => x !== c); save(); renderColl(); $('sheet').hidden = true; }
  };
}


// ---------- Vender en Wallapop (prepara el anuncio; tú subes fotos y publicas) ----------
const COND_CARD = ['Near Mint (NM)', 'Excelente (EX)', 'Buena (GD)', 'Poco jugada (LP)', 'Jugada (PL)', 'Mala (PO)'];
const COND_PROD = ['Nuevo, sellado', 'Abierto', 'Sellado con daños leves en la caja'];
const LANG_NAME = { es: 'Español', en: 'Inglés', ja: 'Japonés', otro: '' };
const WALLA_MARGINS = [0, 5, 10, 15, 20, 25, 30, 35, 40, 50];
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
function openSell(it, kind) {
  const isCard = kind === 'card';
  const base = isCard ? (it.sugg ?? it.price) : it.value;
  const conds = isCard ? COND_CARD : COND_PROD;
  const st = { cond: conds[0], margin: 25 }; // siempre +25 % por defecto; se puede cambiar en cada anuncio
  const num = isCard ? String(it.id).split('-').pop() : '';
  const calcPrice = () => (base != null ? Math.max(0.5, Math.round(base * (1 + st.margin / 100) * 2) / 2) : null);
  const mkTitle = () => (isCard
    ? `${it.name} ${num} ${it.set} Pokémon TCG ${LANGS[it.lang]}`
    : `${it.name} Pokémon TCG ${LANG_NAME[it.lang] || ''}`.trim());
  const mkDesc = () => (isCard
    ? [`Carta Pokémon TCG: ${it.name}`, `Colección: ${it.set}`, `Número: ${num}`, `Idioma: ${LANG_NAME[it.lang]}`, `Variante: ${it.variant}`, `Estado: ${st.cond}`,
        it.qty > 1 ? `Unidades disponibles: ${it.qty}` : null, 'Precio negociable.', 'Envío bien protegido.']
    : [`Producto Pokémon TCG: ${it.name}`, `Tipo: ${it.type}`, it.lang && it.lang !== 'otro' ? `Idioma: ${LANG_NAME[it.lang]}` : null, `Estado: ${st.cond}`,
        it.qty > 1 ? `Unidades disponibles: ${it.qty}` : null, it.note || null, 'Precio negociable.', 'Envío bien protegido.']
  ).filter(Boolean).join('\n');
  openSheet(`<h2>Vender en Wallapop</h2>
    <p class="stats">Wallapop no deja publicar desde otra app. Aquí tienes el anuncio preparado: copias cada campo, subes tus fotos reales y publicas.</p>
    <div class="form">
      <label>Estado<select id="wCond">${conds.map(c => `<option>${esc(c)}</option>`).join('')}</select></label>
      <label>Margen de negociación sobre el ${isCard ? 'precio sugerido' : 'valor que pusiste'}<select id="wMargin">${WALLA_MARGINS.map(m => `<option value="${m}" ${m === st.margin ? 'selected' : ''}>+${m}%</option>`).join('')}</select></label>
      <div class="stats" id="wBase"></div>
      <label>Precio del anuncio (€)<input id="wPrice" type="text" inputmode="decimal"></label>
      <label>Título <span id="wTLen" class="stats"></span><input id="wTitle" type="text"></label>
      <label>Descripción<textarea id="wDesc" rows="9"></textarea></label>
    </div>
    <div class="copyrow"><button class="ghost" id="wCopyT">Copiar título</button><button class="ghost" id="wCopyD">Copiar descripción</button><button class="ghost" id="wCopyP">Copiar precio</button></div>
    <button class="primary" id="wOpen">Copiar título y abrir Wallapop ↗</button>
    <p class="msg">Al abrir Wallapop, pega el título y rellena el resto. Vuelve aquí para copiar la descripción y el precio. Sube fotos reales de tu carta, no las de internet. Cambiar el estado vuelve a generar el título y la descripción. El enlace de Wallapop puede abrirse en el navegador en vez de en su app.</p>`);
  const fill = (what) => {
    const pr = calcPrice();
    $('wBase').textContent = base != null ? `Base: ${eur(base)} + ${st.margin}% = ${eur(pr)}` : 'Sin precio base: escribe tú el precio.';
    if (what.price) $('wPrice').value = pr != null ? numStr(pr) : '';
    if (what.text) { $('wTitle').value = mkTitle(); $('wDesc').value = mkDesc(); }
    $('wTLen').textContent = `(${$('wTitle').value.length} caracteres)`;
  };
  fill({ price: true, text: true });
  $('wCond').onchange = () => { st.cond = $('wCond').value; fill({ text: true }); };
  $('wMargin').onchange = () => { st.margin = parseInt($('wMargin').value, 10); fill({ price: true }); };
  $('wTitle').oninput = () => { $('wTLen').textContent = `(${$('wTitle').value.length} caracteres)`; };
  $('wCopyT').onclick = e => copyText($('wTitle').value, e.target);
  $('wCopyD').onclick = e => copyText($('wDesc').value, e.target);
  $('wCopyP').onclick = e => copyText($('wPrice').value, e.target);
  $('wOpen').onclick = () => {
    copyNow($('wTitle').value);
    $('wOpen').textContent = '✓ Título copiado. Abriendo Wallapop…';
    window.open('https://es.wallapop.com/app/catalog/upload', '_blank', 'noopener');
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
function renderColl() {
  renderTotals();
  renderSummary();
  const box = $('collList');
  box.className = 'grid';
  if (!coll.length) { box.className = ''; box.innerHTML = '<p class="msg">Aún no tienes cartas. Búscalas y añádelas.</p>'; }
  else {
    box.innerHTML = '';
    for (const c of [...coll].sort((a, b) => (cur(b) ?? 0) * b.qty - (cur(a) ?? 0) * a.qty)) {
      const el = document.createElement('div');
      el.className = 'card collcard';
      const pl = profitOf(c, cur(c));
      const pct = pl != null && paidTotal(c) > 0 ? (pl / paidTotal(c)) * 100 : null;
      const d = cur(c) != null && prv(c) != null && cur(c) !== prv(c) ? ((cur(c) - prv(c)) / prv(c)) * 100 : null;
      const paid = paidTotal(c) > 0;
      const costBlock = `<div class="pl sep"><span>Pagado c/u</span><b>${paid ? eur(paidTotal(c) / c.qty) : 'de sobre (0 €)'}</b></div>
           <div class="pl"><span>Beneficio</span><b>${plHtml(pl)}</b></div>
           <div class="pl"><span>Rentabilidad</span><b>${pct == null ? '—' : `<span class="${pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat'}">${pct > 0 ? '+' : ''}${pct.toFixed(1)}%</span>`}</b></div>`;
      el.innerHTML = `${c.image ? `<img loading="lazy" src="${esc(c.image)}" alt="">` : '<div class="noimg">Sin imagen</div>'}
        <div class="nm">${esc(c.name)} <span class="badge">×${c.qty}</span></div>
        <div class="sub"><b class="setname">${esc(c.set)}</b><br>${esc(String(c.id).split('-').pop())} · ${LANGS[c.lang]} · ${esc(c.variant)}</div>
        <div class="pr">
          <div class="pl"><span>Desde</span><b>${eur(c.low)}</b></div>
          <div class="pl"><span>Tendencia</span><b>${eur(c.trend ?? c.price)}</b></div>
          <div class="pl sg"><span>Sugerido</span><b>${eur(c.sugg ?? c.price)}</b></div>
          ${d != null ? `<div class="pl"><span>Cambio</span><b><span class="${d > 0 ? 'up' : 'down'}">${d > 0 ? '▲' : '▼'} ${Math.abs(d).toFixed(1)}%</span></b></div>` : ''}
          ${costBlock}
          <div class="pl tot"><span>Total</span><b>${eur((cur(c) ?? 0) * c.qty)}</b></div>
        </div>
        <div class="qty" style="justify-content:center"><button data-a="-">−</button><span>${c.qty}</span><button data-a="+">+</button></div>`;
      const open = () => openCardChart(c);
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
  if (!prods.length) { box.innerHTML = '<p class="msg">Sin productos. Pulsa "+ Producto" para añadir un ETB, blister, etc.</p>'; return; }
  box.innerHTML = '';
  for (const p of prods) {
    const row = document.createElement('div');
    row.className = 'row';
    row.innerHTML = `${p.photo ? `<img src="${esc(p.photo)}" alt="">` : '<div class="noimg">📦</div>'}
      <div class="info"><b>${esc(p.name)}</b><small>${esc(p.type)} · ${esc(p.lang)}</small><br>
        <small>${p.value != null ? `${eur(p.value)} c/u (valor puesto por ti)` : 'Sin valor actual: toca para ponerlo'}</small>${costLine(p, p.value)}</div>
      <div class="right"><b>${eur((p.value ?? 0) * p.qty)}</b>
        <div class="qty"><button data-a="-">−</button><span>${p.qty}</span><button data-a="+">+</button></div></div>`;
    row.querySelector('.info').onclick = () => openProduct(p);
    const im = row.querySelector('img'); if (im) im.onclick = () => openProduct(p);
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
  const langs = ['es', 'en', 'ja', 'otro'];
  openSheet(`<h2>${isNew ? 'Nuevo producto' : esc(d.name)}</h2>
    <div class="form">
      <label>Nombre<input id="pName" type="text" value="${esc(d.name)}" placeholder="ej. ETB Fuegos Embrasados"></label>
      <label>Tipo<select id="pType">${PROD_TYPES.map(t => `<option ${t === d.type ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
      <label>Idioma<select id="pLang">${langs.map(l => `<option ${l === d.lang ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label>Cantidad<input id="pQty" type="number" min="1" inputmode="numeric" value="${d.qty}"></label>
      <label>Precio pagado por unidad (€)<input id="pCost" type="text" inputmode="decimal" value="${uc != null ? numStr(uc) : ''}" placeholder="vacío = regalo / de sobre (0 €)"></label>
      <label>Valor actual por unidad (€) · lo pones tú<input id="pValue" type="text" inputmode="decimal" value="${d.value != null ? numStr(d.value) : ''}" placeholder="ej. 70"></label>
      <label>Fecha de compra<input id="pDate" type="date" value="${esc(d.date || today())}"></label>
      <label>Notas<input id="pNote" type="text" value="${esc(d.note)}" placeholder="sellado, dónde lo compré…"></label>
      <label>Foto<input id="pPhoto" type="file" accept="image/*"></label>
      <img id="pPrev" class="prodPrev" ${d.photo ? `src="${esc(d.photo)}"` : 'hidden'} alt="">
    </div>
    <button type="button" class="ghost" id="pCm">Buscar precio en Cardmarket ↗</button>
    <button class="primary" id="pSave">Guardar</button>
    ${isNew ? '' : '<button class="ghost" id="pSell">Vender en Wallapop</button><button class="danger" id="pDel" style="margin-top:8px">Eliminar producto</button>'}
    <p class="msg">Los productos sellados no tienen precio automático: el valor actual lo actualizas tú a mano, mirando Cardmarket.</p>`);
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
    Object.assign(d, { name, type: $('pType').value, lang: $('pLang').value, qty, value: val, date: $('pDate').value || today(), note: $('pNote').value.trim() });
    if (cost == null) { d.costQty = 0; d.costTotal = 0; } else { d.costQty = qty; d.costTotal = cost * qty; }
    if (isNew) prods.push(d); else Object.assign(p, d);
    save(); renderColl(); $('sheet').hidden = true;
  };
  if (!isNew) $('pSell').onclick = () => openSell(p, 'prod');
  if (!isNew) $('pDel').onclick = () => {
    if (confirm('¿Eliminar este producto?')) { prods = prods.filter(x => x !== p); save(); renderColl(); $('sheet').hidden = true; }
  };
}
$('addProdBtn').onclick = () => openProduct(null);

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
$('exportBtn').onclick = () => {
  const blob = new Blob([JSON.stringify({ app: 'tcg-precios', version: 2, cards: coll, products: prods }, null, 2)], { type: 'application/json' });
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
    save(); renderColl();
    $('refreshMsg').textContent = 'Colección importada.';
  } catch { $('refreshMsg').textContent = 'Archivo no válido.'; }
  e.target.value = '';
};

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
if (coll.length || prods.length) { showTab('coll'); refreshPrices(); }
