{
const api = globalThis.browser || globalThis.chrome;
const E = globalThis.GT_EXTRACT, C = globalThis.GT_CATALOG, CP = globalThis.GT_CHECKPOINT, GATE = globalThis.GT_GATE, SOURCES = globalThis.GT_LOOKUP.SOURCES;
const app = document.getElementById('app');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => n == null ? '—' : '$' + Number(n).toFixed(2);
const ago = t => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
const storeName = id => (SOURCES.find(s => s.id === id) || {}).name || id;
const testTab = Number(new URLSearchParams(location.search).get('tab')) || null; // for automated tests

const st = { tabId: null, url: '', listing: null, checks: {}, editing: false, busy: {}, live: {}, notice: null };

async function activeTab() {
  if (testTab) return api.tabs.get(testTab);
  const [t] = await api.tabs.query({ active: true, lastFocusedWindow: true });
  return t;
}
const getStore = async keys => api.storage.local.get(keys);

async function readTab(tab) {
  try { return await api.tabs.sendMessage(tab.id, { type: 'get' }); }
  catch (e) { return { notReady: true }; }
}

/* ---------- clean-session check ---------- */
async function cleanFetch(url) {
  try {
    const r = await fetch(url, { credentials: 'omit', cache: 'no-store', redirect: 'follow' });
    const html = await r.text();
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const l = E.extract(doc, r.url || url);
    if (!l || l.blocked || r.status === 403 || r.status === 503) return { status: 'blocked', code: r.status };
    if (l.price == null) return { status: 'noprice', code: r.status };
    return { status: 'ok', price: l.price, source: l.priceSource };
  } catch (e) { return { status: 'error', msg: String(e.message || e) }; }
}

async function recordCheck(listing, yours, clean, how) {
  const { checks = [] } = await getStore('checks');
  const r = C.read(listing);
  const rec = { t: Date.now(), store: listing.store, product: r.product ? r.product.name + (Object.keys(r.variant).length ? ' (' + Object.values(r.variant).join(', ') + ')' : '') : listing.title.slice(0, 80),
    key: r.gtin || r.model || '', url: listing.url, yours, clean, gapPct: +((yours - clean) / clean * 100).toFixed(2), how,
    platform: (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '', shared: await GATE.allowed({ type: 'share-check', store: listing.store, storeName: listing.storeName }) };
  checks.push(rec);
  await api.storage.local.set({ checks: checks.slice(-2000) });
  return rec;
}

/* ---------- live lookup at other stores ---------- */
let saveQ = Promise.resolve();
function saveFound(x) {
  saveQ = saveQ.then(async () => {
    const { listings = {} } = await api.storage.local.get('listings');
    const prev = listings[x.url] || {};
    const history = [...(prev.history || []), { t: x.seen, price: x.price, how: 'live' }].slice(-20);
    listings[x.url] = { ...prev, ...x, fix: prev.fix, history };
    await api.storage.local.set({ listings });
  }).catch(() => {});
  return saveQ;
}
const fresh = o => Date.now() - o.seen < 30 * 864e5;
const cartAction = o => ({ type: 'add-to-cart', store: o.store, storeName: o.storeName, title: o.title, price: o.price, currency: o.currency || 'USD', url: o.url });
const say = (what, v) => { st.notice = { ok: v.decision === 'allowed', text: `${what}: ${v.decision}. ${v.reason}` }; };

/* ---------- the scripted agent: every step asks the checkpoint first ---------- */
async function runAgent(l) {
  const lv = st.live[l.url] = { running: true, t: Date.now(), stores: {} };
  st.notice = null; soon();
  // Steps carry the task they started under, so they are refused if that task is replaced mid-run.
  const { task: mine } = await getStore('task'), id = mine ? mine.id : 'none';
  const ask = a => GATE.request({ ...a, task: id });
  const read = await ask({ type: 'read-page', store: l.store, storeName: l.storeName });
  if (read.decision === 'allowed') {
    try {
      lv.query = await globalThis.GT_LOOKUP.lookAll(l, (sid, r) => { lv.stores[sid] = r; soon(); }, x => saveFound(x), a => ask(a).then(v => v.decision === 'allowed'));
    } catch (e) {}
    await saveQ;
    const { listings = {}, task } = await getStore(['listings', 'task']);
    const same = Object.values(listings).filter(o => o.url !== l.url && o.seen >= lv.t && o.priceSource !== 'live search' && task && task.stores.includes(o.store) && C.compare(l, o).verdict === 'same');
    const best = [l, ...same].sort((a, b) => a.price - b.price)[0];
    say(`Agent asked to add the cheapest same deal (${money(best.price)} at ${best.storeName})`, await ask(cartAction(best)));
  } else { lv.refused = true; say('Agent asked to read this page', read); }
  lv.running = false; lv.t = Date.now(); soon();
}
const LIVE_MSG = {
  ok: r => `found ${r.found} (listed below)`,
  none: () => 'no matching item in the results',
  blocked: () => 'blocked by a robot check',
  unreadable: () => 'loads prices with scripts, can\'t read automatically',
  error: () => 'couldn\'t reach the store',
  refused: () => 'refused by the checkpoint: not on the store list',
};
function liveView(l) {
  const lv = st.live[l.url];
  const go = label => `<button class="btn" data-act="agent">${label}</button>`;
  if (!lv) return `<section><h3>Shopping agent</h3>${go('Find me the best deal')}<p class="small" style="margin-top:6px">The agent searches the other stores and adds the cheapest same deal to the cart. Each step asks the checkpoint first.</p></section>`;
  if (lv.refused) return `<section><h3>Shopping agent</h3>${go('Try again')}</section>`;
  const rows = SOURCES.filter(s => s.id !== l.store).map(s => {
    const r = lv.stores[s.id] || { status: 'running' };
    const msg = r.status === 'running' ? '<span class="spin"></span> searching…' : esc(LIVE_MSG[r.status] ? LIVE_MSG[r.status](r) : r.status);
    const link = r.searchUrl && r.status !== 'running' && r.status !== 'ok' ? ` · <a href="${esc(r.searchUrl)}" target="_blank" rel="noopener">search ${esc(s.name)}</a>` : '';
    return `<div class="small"><strong style="color:var(--ink)">${esc(s.name)}</strong>: ${msg}${link}</div>`;
  }).join('');
  return `<section><div class="grp" style="justify-content:space-between"><span>Live prices at other stores</span>${lv.running ? '' : '<button class="btn ghost sm" data-act="agent">Run agent again</button>'}</div>
    <div style="display:grid;gap:3px">${rows}</div>
    <p class="small" style="margin-top:6px">${lv.running ? 'Searching each store now…' : 'Checked ' + ago(lv.t) + '.'} Prices are what each store shows you right now, before shipping and tax.</p></section>`;
}

/* ---------- rendering ---------- */
async function render() {
  if (st.editing || app.querySelector('form[data-form="task"]:focus-within')) return;
  const ORIGINS = api.runtime.getManifest().host_permissions;
  if (api.permissions && !(await api.permissions.contains({ origins: ORIGINS }).catch(() => true))) {
    app.innerHTML = `<div class="card"><h2>One more step</h2><p>Firefox needs your OK before Glasstag can read store pages (Amazon, Best Buy, Walmart, Target, Newegg, B&amp;H).</p><button class="btn" data-act="grant">Allow access to store sites</button><p class="small" style="margin-top:6px">Afterward, reload any store tabs that were already open.</p></div>`;
    return;
  }
  const tab = await activeTab();
  st.tabId = tab && tab.id; st.url = (tab && tab.url) || '';
  const store = E.storeFor(st.url);
  const { listings = {}, settings = {}, task = null } = await getStore(['listings', 'settings', 'task']);
  st.task = task;
  if (!store) return renderHome(listings, 'Open a product page at Amazon, Best Buy, Walmart, Target, Newegg or B&H.');
  const l = await readTab(tab);
  if (l && l.notReady) return renderHome(listings, `Glasstag can't read this ${esc(store.name)} tab yet.`, true);
  if (!l || l.blocked) return renderHome(listings, l && l.blocked ? `${esc(store.name)} is showing a robot check. Finish it, then reload.` : `Open a product page on ${esc(store.name)}.`);
  if (!E.looksLikeProduct(l)) return renderHome(listings, l.isProduct ? `Glasstag couldn't find the price on this ${esc(store.name)} page yet. It may still be loading.` : `Open a product page on ${esc(store.name)} (this looks like a search or category page).`, !!l.isProduct);
  const saved = listings[l.url] || {};
  st.listing = { ...saved, ...l, fix: saved.fix, history: saved.history };
  renderProduct(st.listing, listings, settings);
}

function renderHome(listings, msg, offerReload) {
  const focus = C.CATALOG.filter(p => p.focus);
  const recent = Object.values(listings).sort((a, b) => b.seen - a.seen).slice(0, 6);
  app.innerHTML = `${taskCard()}
    <div class="card"><p>${msg}</p>${offerReload ? '<button class="btn sm" data-act="reload">Reload page</button>' : ''}</div>
    <section><h3>Try it with these</h3>
      <p class="small">Open a product page at one store, then let the agent check the others.</p>
      ${focus.map(p => `<div class="card" style="margin-top:8px"><strong>${esc(p.name)}</strong><div class="links" style="margin-top:6px">${E.STORES.map(s => `<a href="${esc(s.search(p.query))}" target="_blank" rel="noopener">${esc(s.name)}</a>`).join('')}</div></div>`).join('')}
    </section>
    ${recent.length ? `<section><h3>Recently viewed listings</h3><div class="list">${recent.map(x => `<div class="row"><span class="s">${esc(x.storeName)}</span><span class="n">${money(x.price)}</span><div class="d">${esc(x.title.slice(0, 90))} · ${ago(x.seen)}</div><div class="a"><a class="btn ghost sm" href="${esc(x.url)}" target="_blank" rel="noopener">Open</a></div></div>`).join('')}</div></section>` : ''}
    <p class="small">Prototype for a class project. Glasstag reads only the store pages you open, and keeps everything on this computer.</p>`;
}

/* ---------- checkpoint card: rules, budget, cart, kill switch ---------- */
function taskCard() {
  const t = st.task, now = Date.now();
  const note = st.notice ? `<p class="verdict ${st.notice.ok ? 'ok' : 'no'}">${esc(st.notice.text)}</p>` : '';
  const receipt = '<a class="btn ghost sm" href="receipt.html" target="_blank">Receipt</a>';
  if (CP.active(t, now)) {
    const left = t.budget - CP.spent(t);
    return `<section class="card cp"><h3>Agent connected through the checkpoint · ${esc(t.id)}</h3>
      <ul class="rules">${CP.rules(t).map(r => `<li>${esc(r)}</li>`).join('')}</ul>
      <p><strong>${money(left)}</strong> of ${money(t.budget)} left · ${Math.max(1, Math.round((t.expiresAt - now) / 60000))} min left</p>
      ${t.cart.length ? `<div class="list">${t.cart.map(x => `<div class="row"><span class="s">${esc(x.storeName)}</span><span class="n">${money(x.price)}</span><div class="d">${esc(x.title.slice(0, 90))}</div><div class="a"><a class="btn ghost sm" href="${esc(x.url)}" target="_blank" rel="noopener">Open</a></div></div>`).join('')}</div>` : '<p class="small">The cart is empty.</p>'}
      ${note}
      <div class="a" style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">${t.cart.length ? '<button class="btn sm" data-act="order">Place order</button>' : ''}${receipt}<button class="btn sm danger" data-act="revoke">Revoke task</button></div>
      <p class="small" style="margin-top:6px">The cart lives in Glasstag only. The checkpoint covers what the agent does here, not what you click on store sites.</p></section>`;
  }
  const ended = t ? `<p><strong>${t.revoked ? 'Task revoked.' : 'Time limit passed.'}</strong> Every action is refused until you start a new task. ${receipt}</p>` : '';
  return `<section class="card cp"><h3>Checkpoint</h3>${ended}${note}
    <form class="fix" data-form="task">
      <label>Budget for this task, in dollars<input type="number" name="budget" min="1" step="1" value="${t ? t.budget : CP.DEFAULTS.budget}" required></label>
      <label>Time limit, in minutes<input type="number" name="minutes" min="1" step="1" value="${t ? t.minutes : CP.DEFAULTS.minutes}" required></label>
      <fieldset><legend>Stores the agent may read</legend>${SOURCES.map(s => `<label class="tick"><input type="checkbox" name="store" value="${s.id}" ${!t || t.stores.includes(s.id) ? 'checked' : ''}> ${esc(s.name)}</label>`).join('')}</fieldset>
      <p class="small">The agent may never place an order, and never shares a price check unless research sharing is on.</p>
      <button class="btn">${t ? 'Start a new task' : 'Start task'}</button></form></section>`;
}

function chipsFor(r) {
  const v = Object.entries(r.variant).map(([k, x]) => `<span class="chip">${esc(C.cap(k))}: ${esc(x)}</span>`).join('');
  const u = r.unknown.map(k => `<span class="chip q">${esc(C.cap(k))}: unclear</span>`).join('');
  const cond = r.condition === 'unknown' ? '<span class="chip q">Condition: unclear</span>' : `<span class="chip">${esc(r.condition)}</span>`;
  const sell = r.seller === 'unknown' ? '<span class="chip q">Seller: not shown</span>' : `<span class="chip">${esc(C.SELLER[r.seller])}</span>`;
  return v + u + cond + sell;
}

function renderProduct(l, listings, settings) {
  const r = C.read(l);
  const others = Object.values(listings).filter(o => o.url !== l.url && fresh(o));
  const g = { same: [], different: [], unknown: [] };
  for (const o of others) { const c = C.compare(l, o); if (c.verdict !== 'unrelated') g[c.verdict].push({ o, c }); }
  g.same.sort((a, b) => a.o.price - b.o.price); g.different.sort((a, b) => a.o.price - b.o.price);
  const cheaper = g.same.filter(x => x.o.price < l.price - 0.005);
  const seenStores = new Set([l.store, ...g.same.map(x => x.o.store)]);
  const q = r.product ? [r.product.query.replace(/\s\d+TB$/, ''), ...Object.values(r.variant).filter(v => !/heatsink/i.test(v))].join(' ') : (r.model || l.title.split(/\s+/).slice(0, 6).join(' '));
  const chk = st.checks[l.url];
  const row = (x, extra) => `<div class="row ${extra || ''}"><span class="s">${esc(x.o.storeName)}</span><span class="n">${money(x.o.price)}</span>
    <div class="d">${x.c.verdict === 'same' ? esc(x.o.sellerName || C.SELLER[C.read(x.o).seller]) : x.c.verdict === 'different' ? x.c.diffs.map(esc).join(' · ') : 'Not clear: ' + esc(x.c.unknowns.join(', '))} · seen ${ago(x.o.seen)}${x.o.priceSource === 'clean check' ? ' (clean check)' : x.o.priceSource === 'live product page' ? ' (live)' : x.o.priceSource === 'live search' ? ' (from search results)' : ''}</div>
    <div class="a"><a class="btn ghost sm" href="${esc(x.o.url)}" target="_blank" rel="noopener">Open</a>${x.o.store === 'shopify' ? '' : `<button class="btn ghost sm" data-act="recheck" data-url="${esc(x.o.url)}">${st.busy[x.o.url] ? '<span class="spin"></span> Checking' : 'Refresh price'}</button>`}<button class="btn ghost sm" data-act="add" data-url="${esc(x.o.url)}">Add to cart</button>${x.c.verdict === 'same' && x.o.price < l.price - 0.005 ? `<span class="save">Save ${money(l.price - x.o.price)}</span>` : ''}</div></div>`;

  app.innerHTML = `${taskCard()}
  <section class="card">
    <h3>${esc(l.storeName)} listing</h3>
    <h2>${r.product ? esc(r.product.name) : esc(l.title.slice(0, 120))}</h2>
    ${r.product ? `<p class="small">${esc(l.title.slice(0, 140))}</p>` : '<p class="small">Not one of the products Glasstag is tuned for. It can still match this listing by UPC or model number, and lists look-alikes under "Can\'t compare".</p>'}
    <div class="price">${money(l.price)}</div>
    <div class="chips">${chipsFor(r)}</div>
    ${r.model || r.gtin ? `<p class="small">${r.model ? 'Model ' + esc(l.model || r.model) : ''}${r.model && r.gtin ? ' · ' : ''}${r.gtin ? 'UPC/EAN ' + esc(r.gtin.replace(/^0+/, '')) : ''}</p>` : ''}
    <button class="btn ghost sm" data-act="edit">Something wrong? Fix details</button> <button class="btn ghost sm" data-act="add" data-url="${esc(l.url)}">Add to cart</button>
    <div id="fixbox"></div>
  </section>

  <section><h3>Is this price just for you?</h3>
    ${!chk ? `<button class="btn" data-act="check">Check my price</button><p class="small" style="margin-top:6px">Loads this page again without your cookies or sign-in, from the same connection, and compares.</p>` :
      chk.running ? `<div class="result"><span class="spin"></span> Loading the page without your cookies…</div>` : checkView(chk, l)}
  </section>

  ${liveView(l)}
  <section>
    <div class="grp"><span class="tag t-same">Same deal</span>${g.same.length ? `${g.same.length} at other stores` : 'none yet'}</div>
    ${cheaper.length ? `<p>Same item for <strong>${money(l.price - cheaper[0].o.price)} less</strong> at ${esc(cheaper[0].o.storeName)}.</p>` : g.same.length ? `<p>This is the lowest price Glasstag has seen for this exact item.</p>` : `<p class="small">${st.live[l.url] && st.live[l.url].running ? 'Looking at other stores…' : 'No exact match found at other stores yet.'}</p>`}
    <div class="list">${g.same.map((x, i) => row(x, i === 0 && x.o.price < l.price ? 'best' : '')).join('')}</div>
  </section>
  ${g.different.length ? `<section><div class="grp"><span class="tag t-diff">Not the same deal</span>you decide if it matters</div><div class="list">${g.different.slice(0, 6).map(x => row(x)).join('')}</div>${g.different.length > 6 ? `<p class="small">${g.different.length - 6} more not shown.</p>` : ''}</section>` : ''}
  ${g.unknown.length ? `<section><div class="grp"><span class="tag t-unk">Can't compare yet</span></div><p class="small">A detail is missing on one of the pages. Fix it with "Fix details" to compare.</p><div class="list">${g.unknown.map(x => row(x)).join('')}</div></section>` : ''}

  <p class="small" style="margin:0">Prices are what each page showed, before shipping and tax.</p>

  <hr>
  <section><h3>Research sharing (optional)</h3>
    <label class="switch"><input type="checkbox" data-act="sharing" ${settings.sharing ? 'checked' : ''}>
      <span>Share my price checks, without my name or account, to help newsrooms and consumer groups study online pricing. Off unless you turn it on. Glasstag works the same either way.</span></label>
    <p class="small" style="margin-top:6px">Shared: store, product, both prices, date and device type. In this prototype, shared checks stay on this computer until you export them from <a href="data.html" target="_blank">My data</a>.</p>
  </section>`;
}

function checkView(k, l) {
  if (k.status && k.status !== 'ok' && k.clean == null) {
    const why = k.status === 'blocked' ? `${esc(l.storeName)} blocked the automatic check (bot protection).` : k.status === 'noprice' ? `${esc(l.storeName)} only shows the price after its scripts run, so the automatic check couldn't read it.` : `The automatic check failed (${esc(k.msg || 'network error')}).`;
    return `<div class="result"><p>${why}</p><p class="small">Do it by hand: open this page in a private window (Ctrl+Shift+P, or Cmd+Shift+P on Mac), then type the price you see.</p>
      <button class="btn sm" data-act="private">Open private window</button>
      <form class="fix" data-form="manual"><label>Price in private window<input type="number" step="0.01" min="0" name="clean" required></label><button class="btn sm">Compare</button></form></div>`;
  }
  const gap = l.price - k.clean, pct = gap / k.clean * 100;
  const head = Math.abs(gap) < 0.005 ? `<div class="result"><b class="big">No difference</b>Without your cookies the page shows the same ${money(k.clean)}.`
    : gap > 0 ? `<div class="result gap"><b class="big">You see ${money(gap)} more (+${pct.toFixed(1)}%)</b>You: ${money(l.price)}. Without your cookies: ${money(k.clean)}. Same page, checked seconds apart.<p class="small" style="margin-top:6px">A gap shows the price differs for you, not why. It could be personalization, a test, a coupon or timing.</p>`
    : `<div class="result"><b class="big">You see ${money(-gap)} less</b>Without your cookies the page shows ${money(k.clean)}. A sign-in or member discount may be applying.`;
  return head + `<p class="small" style="margin-top:6px">${k.how === 'private window' ? 'Checked by hand in a private window. ' : ''}${k.shared ? 'Shared for research.' : 'Not shared.'}</p><button class="btn ghost sm" data-act="check">Check again</button></div>`;
}

function fixForm(l) {
  const r = C.read(l), f = l.fix || {};
  const axes = r.product ? Object.entries(r.product.axes).map(([axis, def]) => {
    const vals = Object.keys(def).filter(k => k !== 'first' && k !== 'dflt').concat(def.dflt ? [def.dflt] : []);
    return `<label>${esc(C.cap(axis))}<select name="ax:${esc(axis)}"><option value="">As read from page${r.variant[axis] ? ' (' + esc(r.variant[axis]) + ')' : ''}</option>${vals.map(v => `<option ${f.variant && f.variant[axis] === v ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>`;
  }).join('') : '';
  const opt = (name, cur, list) => `<select name="${name}"><option value="">As read from page</option>${list.map(([v, t]) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${t}</option>`).join('')}</select>`;
  return `<form class="fix" data-form="fix">${axes}
    <label>Condition${opt('condition', f.condition, [['New', 'New'], ['Refurbished', 'Refurbished'], ['Open box', 'Open box'], ['Used', 'Used']])}</label>
    <label>Seller${opt('seller', f.seller, [['store', 'Sold by the store'], ['thirdparty', 'Third-party seller']])}</label>
    <div style="display:flex;gap:6px"><button class="btn sm">Save</button><button type="button" class="btn ghost sm" data-act="cancel">Cancel</button></div></form>`;
}

function saveListing(url, patch) {
  saveQ = saveQ.then(async () => {
    const { listings = {} } = await getStore('listings');
    listings[url] = { ...(listings[url] || {}), ...patch };
    await api.storage.local.set({ listings });
  }).catch(() => {});
  return saveQ;
}

/* ---------- events ---------- */
app.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const act = b.dataset.act, l = st.listing;
  if (act === 'grant') { api.permissions.request({ origins: api.runtime.getManifest().host_permissions }).then(render); return; }
  if (act === 'agent') { runAgent(l); return; }
  if (act === 'revoke') { await GATE.revoke(); st.notice = null; st.live = {}; render(); return; }
  if (act === 'order') { say('Place order', await GATE.request({ type: 'place-order' })); render(); return; }
  if (act === 'add') {
    const { listings = {} } = await getStore('listings');
    const o = b.dataset.url === l.url ? l : listings[b.dataset.url];
    say(`Add ${money(o.price)} at ${o.storeName}`, await GATE.request(cartAction(o))); render(); return;
  }
  if (act === 'reload') { api.tabs.reload(st.tabId); setTimeout(render, 2500); }
  if (act === 'edit') { st.editing = true; document.getElementById('fixbox').innerHTML = fixForm(l); }
  if (act === 'cancel') { st.editing = false; render(); }
  if (act === 'private') api.windows.create({ url: l.url, incognito: true }).catch(() => { api.tabs.create({ url: l.url }); });
  if (act === 'check') {
    const url = l.url;
    const v = await GATE.request({ type: 'check-price', store: l.store, storeName: l.storeName });
    if (v.decision !== 'allowed') { say('Check my price', v); render(); return; }
    st.checks[url] = { running: true }; render();
    const res = await cleanFetch(url);
    if (res.status === 'ok') { const rec = await recordCheck(l, l.price, res.price, 'automatic'); st.checks[url] = { status: 'ok', clean: res.price, how: 'automatic', shared: rec.shared }; }
    else st.checks[url] = res;
    render();
  }
  if (act === 'recheck') {
    const url = b.dataset.url, s = E.storeFor(url);
    const v = await GATE.request({ type: 'check-price', store: s.id, storeName: s.name });
    if (v.decision !== 'allowed') { say('Refresh price', v); render(); return; }
    st.busy[url] = true; render();
    const res = await cleanFetch(url); delete st.busy[url];
    if (res.status === 'ok') {
      const { listings = {} } = await getStore('listings'); const o = listings[url] || {};
      await saveListing(url, { price: res.price, seen: Date.now(), priceSource: 'clean check', history: [...(o.history || []), { t: Date.now(), price: res.price, how: 'clean' }].slice(-20) });
    } else b.textContent = res.status === 'blocked' ? 'Store blocked it: open instead' : "Couldn't read: open instead";
    if (res.status === 'ok') render();
  }
});
app.addEventListener('change', async e => {
  if (e.target.dataset.act === 'sharing') {
    const { settings = {} } = await getStore('settings');
    await api.storage.local.set({ settings: { ...settings, sharing: e.target.checked } });
  }
});
app.addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, l = st.listing;
  if (f.dataset.form === 'task') {
    const fd = new FormData(f);
    await GATE.start({ budget: Number(fd.get('budget')), minutes: Number(fd.get('minutes')), stores: fd.getAll('store'), storeNames: Object.fromEntries(SOURCES.map(s => [s.id, s.name])) });
    st.notice = null; st.live = {}; f.remove(); render();
  }
  if (f.dataset.form === 'fix') {
    const fd = new FormData(f), variant = {};
    for (const [k, v] of fd.entries()) if (k.startsWith('ax:') && v) variant[k.slice(3)] = v;
    const fix = { variant, condition: fd.get('condition') || undefined, seller: fd.get('seller') || undefined };
    await saveListing(l.url, { ...l, fix });
    st.editing = false; render();
  }
  if (f.dataset.form === 'manual') {
    const clean = parseFloat(new FormData(f).get('clean'));
    if (!(clean > 0)) return;
    const rec = await recordCheck(l, l.price, clean, 'private window');
    st.checks[l.url] = { status: 'ok', clean, how: 'private window', shared: rec.shared };
    render();
  }
});

let timer = null;
const soon = () => { clearTimeout(timer); timer = setTimeout(render, 250); };
api.tabs.onActivated.addListener(() => { st.editing = false; soon(); });
api.tabs.onUpdated.addListener((id, info) => { if (id === st.tabId && (info.url || info.status === 'complete')) soon(); });
api.runtime.onMessage.addListener(msg => { if (msg && msg.type === 'listing') soon(); });
api.storage.onChanged.addListener((ch) => { if ((ch.listings || ch.task) && !st.editing && !Object.keys(st.busy).length) soon(); });
render();
}
