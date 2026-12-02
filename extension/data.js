{
const api = globalThis.browser || globalThis.chrome;
const E = globalThis.GT_EXTRACT;
const app = document.getElementById('app');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => n == null ? '—' : '$' + Number(n).toFixed(2);
const storeName = id => (E.STORES.find(s => s.id === id) || {}).name || id;
const median = a => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const COLS = ['date', 'store', 'product', 'key', 'price_seen', 'clean_price', 'gap_pct', 'method', 'device'];
// A leading ' stops spreadsheets from running a cell that starts with = + - or @ as a formula.
const csvCell = v => { const s = (typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? "'" : '') + v; return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };

async function render(msg) {
  const { checks = [], listings = {}, imported = [] } = await api.storage.local.get(['checks', 'listings', 'imported']);
  const shared = [...checks.filter(c => c.shared), ...imported];
  const gaps = shared.filter(c => c.gapPct > 0.5);
  const byStore = E.STORES.map(s => { const a = shared.filter(c => c.store === s.id); return { s, n: a.length, g: a.filter(c => c.gapPct > 0.5).length, m: median(a.filter(c => c.gapPct > 0.5).map(c => c.gapPct)) }; }).filter(x => x.n);
  const lst = Object.values(listings).sort((a, b) => b.seen - a.seen);
  app.innerHTML = `
  <h1>Research view</h1>
  <p class="small">What a newsroom or consumer group would see: only checks that shoppers chose to share. To pool your team's data, each person exports a CSV and one person imports them all.</p>
  ${msg ? `<p class="card">${esc(msg)}</p>` : ''}
  <div class="kpis" style="margin:14px 0">
    <div class="kpi"><b>${shared.length}</b><span class="small">shared price checks${imported.length ? ` (${imported.length} imported)` : ''}</span></div>
    <div class="kpi"><b>${gaps.length}</b><span class="small">showed a higher price than the clean session</span></div>
    <div class="kpi"><b>${gaps.length ? '+' + median(gaps.map(c => c.gapPct)).toFixed(1) + '%' : '—'}</b><span class="small">median gap when there was one</span></div>
    <div class="kpi"><b>${checks.length - checks.filter(c => c.shared).length}</b><span class="small">checks you ran but didn't share (not counted)</span></div>
  </div>
  <section class="card"><h2>Gaps by store</h2>
    ${byStore.length ? byStore.map(x => `<div class="bar"><span>${esc(x.s.name)}</span><span class="track"><i style="width:${(x.g / x.n * 100).toFixed(1)}%"></i></span><span>${x.g} of ${x.n}${x.g ? ` · +${x.m.toFixed(1)}%` : ''}</span></div>`).join('') : '<p class="small">No shared checks yet. Turn on research sharing in the panel, then press "Check my price" on a product page.</p>'}
  </section>
  <section class="card" style="margin-top:14px"><h2>Shared checks</h2>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">
      <button class="btn sm" id="export" ${shared.length ? '' : 'disabled'}>Download CSV</button>
      <label class="btn ghost sm" style="display:inline-flex;align-items:center">Import team CSV<input type="file" id="import" accept=".csv,text/csv" hidden multiple></label>
      ${imported.length ? '<button class="btn ghost sm" id="clearimp">Remove imported</button>' : ''}
    </div>
    <div class="scroll"><table><thead><tr><th>Date</th><th>Store</th><th>Product</th><th class="r">You saw</th><th class="r">Clean</th><th class="r">Gap</th><th>How</th></tr></thead><tbody>
    ${shared.slice().sort((a, b) => b.t - a.t).slice(0, 200).map(c => `<tr><td>${new Date(c.t).toLocaleString()}</td><td>${esc(storeName(c.store))}</td><td>${esc(c.product)}</td><td class="r">${money(c.yours)}</td><td class="r">${money(c.clean)}</td><td class="r">${c.gapPct > 0.5 ? '+' + c.gapPct.toFixed(1) + '%' : c.gapPct < -0.5 ? c.gapPct.toFixed(1) + '%' : 'none'}</td><td>${esc(c.how)}${c.imported ? ' (imported)' : ''}</td></tr>`).join('')}</tbody></table></div>
  </section>
  <section class="card" style="margin-top:14px"><h2>Listings Glasstag has seen (${lst.length})</h2>
    <p class="small">Glasstag compares across these. They never leave this computer.</p>
    <div class="scroll"><table><thead><tr><th>Store</th><th>Title</th><th class="r">Price</th><th>Seen</th><th></th></tr></thead><tbody>
    ${lst.map(l => `<tr><td>${esc(l.storeName)}</td><td><a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.title.slice(0, 90))}</a></td><td class="r">${money(l.price)}</td><td>${new Date(l.seen).toLocaleString()}</td><td><button class="btn ghost sm" data-del="${esc(l.url)}">Remove</button></td></tr>`).join('')}</tbody></table></div>
    <div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn ghost sm" id="wipe">Delete all my Glasstag data</button></div>
  </section>`;

  const ex = document.getElementById('export');
  ex && ex.addEventListener('click', () => {
    const rows = shared.map(c => [new Date(c.t).toISOString(), c.store, c.product, c.key, c.yours, c.clean, c.gapPct, c.how, c.platform]);
    const csv = [COLS.join(','), ...rows.map(r => r.map(csvCell).join(','))].join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = `glasstag-shared-checks-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
  });
  document.getElementById('import').addEventListener('change', async e => {
    const add = [];
    for (const f of e.target.files) add.push(...parseCsv(await f.text()));
    const { imported: cur = [], checks: mine = [] } = await api.storage.local.get(['imported', 'checks']);
    const keyOf = c => [c.t, c.store, c.product, c.yours, c.clean].join('|');
    const seen = new Set([...cur, ...mine].map(keyOf));
    const fresh = add.filter(c => !seen.has(keyOf(c)) && seen.add(keyOf(c)));
    await api.storage.local.set({ imported: [...cur, ...fresh] });
    render(`Imported ${fresh.length} new checks${add.length - fresh.length ? ` (${add.length - fresh.length} duplicates skipped)` : ''}.`);
  });
  const ci = document.getElementById('clearimp'); ci && ci.addEventListener('click', async () => { await api.storage.local.set({ imported: [] }); render('Removed imported checks.'); });
  app.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', async () => {
    const { listings = {} } = await api.storage.local.get('listings'); delete listings[b.dataset.del];
    await api.storage.local.set({ listings }); render();
  }));
  document.getElementById('wipe').addEventListener('click', async e => {
    if (e.target.dataset.sure) { await api.storage.local.set({ listings: {}, checks: [], imported: [] }); await api.storage.local.remove('task'); render('All Glasstag data on this computer was deleted.'); }
    else { e.target.dataset.sure = '1'; e.target.textContent = 'Click again to delete everything'; }
  });
}

function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; }
    else if (ch === '"') q = true; else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const head = rows.shift() || [], ix = n => head.indexOf(n);
  if (ix('store') < 0 || ix('price_seen') < 0) return [];
  return rows.filter(r => r.length >= head.length).map(r => ({
    t: Date.parse(r[ix('date')]) || Date.now(), store: r[ix('store')], product: r[ix('product')], key: r[ix('key')],
    yours: parseFloat(r[ix('price_seen')]), clean: parseFloat(r[ix('clean_price')]), gapPct: parseFloat(r[ix('gap_pct')]),
    how: r[ix('method')], platform: r[ix('device')], shared: true, imported: true })).filter(c => c.yours > 0 && c.clean > 0);
}

api.storage.onChanged.addListener(() => render());
render();
}
