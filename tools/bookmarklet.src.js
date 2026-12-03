(() => {
  /* TCG Precios: lee la oferta más barata de la página de Cardmarket que tienes abierta y la copia. */
  const parse = s => { const m = String(s).match(/(\d{1,3}(?:[.\s]\d{3})*,\d{2})\s*€/); return m ? parseFloat(m[1].replace(/[.\s]/g, '').replace(',', '.')) : null; };
  const rows = [...document.querySelectorAll('.article-row, [id^="articleRow"]')];
  let best = null, n = 0;
  for (const r of rows) {
    const cell = r.querySelector('.price-container, .col-offer, .col-price') || r;
    const v = parse(cell.innerText || cell.textContent);
    if (v != null) { n++; if (best == null || v < best) best = v; }
  }
  const q = new URLSearchParams(location.search), L = { 1: 'inglés', 2: 'francés', 3: 'alemán', 4: 'español', 5: 'italiano', 7: 'japonés', 8: 'portugués' };
  const lang = L[q.get('language')] || 'sin filtro de idioma';
  if (best == null) { alert('TCG Precios: no encuentro ofertas en esta página.\n\nAbre la página de una carta en Cardmarket (con el filtro de idioma) y vuelve a pulsar el marcador.'); return; }
  const txt = best.toFixed(2).replace('.', ',');
  const done = ok => alert(`TCG Precios: oferta más barata ${txt} € (${lang}, ${n} ofertas en pantalla).${ok ? '\n\nCopiado. Vuelve a la app y pulsa "Pegar precio copiado".' : ''}`);
  const legacy = () => { const t = document.createElement('textarea'); t.value = txt; document.body.appendChild(t); t.select(); let ok = false; try { ok = document.execCommand('copy'); } catch (e) {} t.remove(); if (ok) done(true); else prompt('TCG Precios: copia este precio y pégalo en la app', txt); };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(() => done(true), legacy); else legacy();
})();
