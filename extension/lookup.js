/* Glasstag: live lookup at other stores.
   Searches each store, reads the results page, keeps listings that could be the same item,
   then opens the best few to confirm seller, condition and price. */
(function (G) {
  const E = G.GT_EXTRACT, C = G.GT_CATALOG;
  const txt = el => (el && el.textContent || '').replace(/\s+/g, ' ').trim();
  const attr = (el, a) => el ? el.getAttribute(a) || '' : '';
  const money = E.money;
  const TIMEOUT = 12000;

  async function get(url) {
    const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), TIMEOUT);
    try {
      const r = await fetch(url, { credentials: 'include', cache: 'no-store', redirect: 'follow', signal: ctl.signal });
      const from = E.storeFor(url), to = E.storeFor(r.url || url);
      if (from && (!to || to.id !== from.id)) throw new Error('Redirected away from ' + from.name);
      const html = await r.text();
      return { status: r.status, url: r.url || url, doc: new DOMParser().parseFromString(html, 'text/html') };
    } finally { clearTimeout(timer); }
  }

  /* ---------- reading search results ---------- */
  const PARSERS = {
    amazon: doc => [...doc.querySelectorAll('[data-component-type="s-search-result"]')].map(el => ({
      title: txt(el.querySelector('h2')), price: money(txt(el.querySelector('.a-price:not(.a-text-price) .a-offscreen'))),
      href: attr(el.querySelector('a[href*="/dp/"]'), 'href'), sponsored: /sponsored/i.test(txt(el.querySelector('.puis-sponsored-label-text, .s-sponsored-label-text, .puis-label-popover-default'))) })),
    bestbuy: doc => [...doc.querySelectorAll('li.sku-item, .sku-block, [data-testid="sku-item"], li.product-list-item')].map(el => ({
      title: txt(el.querySelector('.sku-title a, h4 a, h2 a, .product-title, h2, h4')),
      price: money(txt(el.querySelector('.priceView-customer-price span, [data-testid="customer-price"] span, [data-testid="customer-price"]'))),
      href: attr(el.querySelector('.sku-title a, h4 a, h2 a, a[href*=".p?"], a[href*="/product/"]'), 'href') })),
    newegg: doc => [...doc.querySelectorAll('.item-cell, .item-container')].map(el => ({
      title: txt(el.querySelector('.item-title')), price: money(txt(el.querySelector('.price-current'))),
      href: attr(el.querySelector('a.item-title'), 'href') })),
    bh: doc => [...doc.querySelectorAll('[data-selenium="miniProductPage"]')].map(el => ({
      title: txt(el.querySelector('[data-selenium="miniProductPageProductName"]')),
      price: money(txt(el.querySelector('[data-selenium="uppedDecimalPriceFirst"], [data-selenium="pricingPrice"]'))),
      href: attr(el.querySelector('a[data-selenium="miniProductPageProductNameLink"], a[href*="/c/product/"]'), 'href') })),
  };

  // Many stores (e.g. Walmart) embed results as JSON in the page.
  function embeddedJson(doc) {
    const out = [];
    const scripts = [...doc.querySelectorAll('script#__NEXT_DATA__, script[type="application/json"], script[type="application/ld+json"]')];
    const walk = (n, depth) => {
      if (!n || typeof n !== 'object' || depth > 40 || out.length > 80) return;
      if (Array.isArray(n)) { n.forEach(x => walk(x, depth + 1)); return; }
      const name = typeof n.name === 'string' ? n.name : typeof n.title === 'string' ? n.title : '';
      const href = n.canonicalUrl || n.url || n.productUrl || '';
      let price = null;
      const pi = n.priceInfo || n.price || n.offers;
      if (typeof pi === 'number' || typeof pi === 'string') price = money(pi);
      else if (pi && typeof pi === 'object') {
        const cp = pi.currentPrice || pi.price || pi.lowPrice || (Array.isArray(pi) ? pi[0] && pi[0].price : null);
        price = money(cp && typeof cp === 'object' ? (cp.price ?? cp.priceString) : cp);
      }
      if (name && typeof href === 'string' && href && price) out.push({ title: name, price, href, seller: n.sellerName || (n.seller && n.seller.name) || '' });
      for (const k in n) if (n[k] && typeof n[k] === 'object') walk(n[k], depth + 1);
    };
    for (const s of scripts) { try { walk(JSON.parse(s.textContent), 0); } catch (e) {} }
    return out;
  }

  // Last resort: links to product pages, with the first price found near each link.
  function genericCards(doc, store) {
    const out = [], seen = new Set();
    for (const a of doc.querySelectorAll('a[href]')) {
      let path = ''; try { path = new URL(a.getAttribute('href'), 'https://x.example').pathname; } catch (e) { continue; }
      if (!store.product.test(path) || seen.has(path)) continue;
      const title = txt(a) || attr(a.querySelector('img'), 'alt');
      if (title.length < 12) continue;
      let el = a, price = null;
      for (let i = 0; i < 6 && el && !price; i++) { el = el.parentElement; if (el) { const m = E.visibleText(el, 2000).match(/\$\s?(\d{1,3}(?:,\d{3})*(?:\.\d{2})?)(?!\s*\/\s*mo)/); price = m ? money(m[1]) : null; } }
      if (price) { seen.add(path); out.push({ title, price, href: a.getAttribute('href') }); }
      if (out.length > 30) break;
    }
    return out;
  }

  const looksBlocked = (doc, status) => status === 403 || status === 503 || status === 429 ||
    /captcha|robot or human|automated access|are you a human|unusual traffic|access denied/i.test(txt(doc.querySelector('title')) + ' ' + E.visibleText(doc.body, 3000));

  function readResults(doc, store, baseUrl) {
    let items = (PARSERS[store.id] ? PARSERS[store.id](doc) : []).filter(x => x.title && x.price && x.href);
    if (!items.length) items = embeddedJson(doc);
    if (!items.length) items = genericCards(doc, store);
    const out = [], seen = new Set();
    for (const x of items) {
      let url; try { url = new URL(x.href, baseUrl).href; } catch (e) { continue; }
      url = E.canonical(url, null);
      if (!E.storeFor(url) || seen.has(url)) continue;
      seen.add(url); out.push({ ...x, url });
    }
    return out;
  }

  /* ---------- ranking ---------- */
  const RANK = { same: 0, unknown: 1, different: 2 };
  function asListing(x, store) {
    return { url: x.url, store: store.id, storeName: store.name, title: x.title.slice(0, 300), price: x.price, isProduct: true,
      condition: E.condFromText(x.title) || 'New', sellerName: x.seller || '', model: '', gtin: '',
      sellerType: x.seller ? (store.self.test(x.seller) ? 'store' : 'thirdparty') : store.defaultSeller,
      priceSource: 'live search', seen: Date.now() };
  }

  /* ---------- Shopify Catalog: one more source, many independent merchants ---------- */
  const SHOPIFY = { id: 'shopify', name: 'Shopify stores', search: q => `https://shop.app/search/results?query=${encodeURIComponent(q)}` };
  const SOURCES = [...E.STORES, SHOPIFY];
  const untracked = u => { try { const x = new URL(u); [...x.searchParams.keys()].filter(k => k === '_gsid' || k.startsWith('utm_')).forEach(k => x.searchParams.delete(k)); return x.href; } catch (e) { return u; } };
  async function shopifySearch(query) {
    const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), TIMEOUT);
    try {
      const r = await fetch('https://catalog.shopify.com/api/ucp/mcp', { method: 'POST', credentials: 'omit', signal: ctl.signal,
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'search_catalog', arguments: {
          meta: { 'ucp-agent': { profile: 'https://shopify.dev/ucp/agent-profiles/2026-08-25/valid-with-capabilities.json' } },
          catalog: { query, view: 'compact', pagination: { limit: 20 }, filters: { available: true, ships_to: { country: 'US' } }, context: { address_country: 'US' } } } } }) });
      if (!r.ok) return { status: r.status === 429 ? 'blocked' : 'error' };
      const products = (await r.json()).result.structuredContent.products;
      const used = v => (v.condition || []).some(c => c !== 'new');
      return { status: 'ok', items: products.flatMap(p => p.variants.map(v => ({ p, v }))).filter(({ v }) => v.price.currency === 'USD').map(({ p, v }) => ({
        url: untracked(v.url), store: 'shopify', storeName: v.seller.name + ' (Shopify)', title: [p.title, ...(v.options || []).map(o => o.label)].join(' ').slice(0, 300), price: v.price.amount / 100, currency: 'USD', isProduct: true,
        condition: E.condFromText(p.title) || (used(v) ? 'Used' : 'New'), sellerName: v.seller.name, sellerType: 'thirdparty', model: '', gtin: '', priceSource: 'Shopify Catalog', seen: Date.now() })).filter((x, i, all) => all.findIndex(y => y.url === x.url) === i) };
    } finally { clearTimeout(timer); }
  }
  async function lookShopify(cur, query, onUpdate) {
    const searchUrl = SHOPIFY.search(query);
    let res; try { res = await shopifySearch(query); } catch (e) { return { status: 'error', searchUrl }; }
    if (res.status !== 'ok') return { status: res.status, searchUrl };
    const found = keep(cur, res.items.map(l => ({ l, x: {} }))).map(c => c.l);
    found.forEach(l => onUpdate && onUpdate(l));
    return found.length ? { status: 'ok', searchUrl, found: found.length } : { status: 'none', searchUrl, scanned: res.items.length };
  }

  // Keep results that are the same item or a close relative, best three first.
  const keep = (cur, cands) => cands.map(c => ({ ...c, r: C.compare(cur, c.l) }))
    .filter(c => c.r.verdict !== 'unrelated' && !(cur.price && c.l.price < cur.price * 0.4))
    .sort((a, b) => (RANK[a.r.verdict] - RANK[b.r.verdict]) || (!!a.x.sponsored - !!b.x.sponsored) || a.l.price - b.l.price).slice(0, 3);

  async function lookStore(cur, store, query, onUpdate, ask) {
    if (store.id === 'shopify') return lookShopify(cur, query, onUpdate);
    const searchUrl = store.search(query);
    let res;
    try { res = await get(searchUrl); } catch (e) { return { status: 'error', searchUrl }; }
    const raw = readResults(res.doc, store, res.url);
    if (!raw.length) return { status: looksBlocked(res.doc, res.status) ? 'blocked' : 'unreadable', searchUrl };
    const cands = keep(cur, raw.map(x => ({ x, l: asListing(x, store) })));
    if (!cands.length) return { status: 'none', searchUrl, scanned: raw.length };
    // Open the top two to confirm the details on the product page itself.
    const found = [];
    for (const [i, c] of cands.entries()) {
      let l = c.l;
      if (i < 2 && E.storeFor(c.l.url).id === store.id && await ask({ type: 'open-result', store: store.id, storeName: store.name, url: c.l.url })) {
        try {
          const p = await get(c.l.url);
          const d = E.extract(p.doc, p.url);
          if (E.looksLikeProduct(d)) l = { ...d, priceSource: 'live product page', seen: Date.now() };
        } catch (e) {}
      }
      found.push(l); onUpdate && onUpdate(l);
    }
    return { status: 'ok', searchUrl, found: found.length };
  }

  function queryFor(cur) {
    const r = C.read(cur);
    if (r.product) {
      const extras = Object.entries(r.variant).filter(([k, v]) => k !== 'heatsink' && !(r.product.query.includes(v))).map(([, v]) => v);
      return [r.product.query.replace(/\s\d+TB$/i, ''), ...extras].join(' ');
    }
    return cur.model || cur.title.split(/\s+/).slice(0, 7).join(' ');
  }

  // Runs all other sources in parallel. onStore(storeId, result) and onListing(listing) report progress.
  // ask(action) is the checkpoint: it resolves to true only if the action is allowed.
  async function lookAll(cur, onStore, onListing, ask) {
    const q = queryFor(cur);
    await Promise.all(SOURCES.filter(s => s.id !== cur.store).map(async s => {
      onStore(s.id, { status: 'running', searchUrl: s.search(q) });
      if (!await ask({ type: 'search-store', store: s.id, storeName: s.name })) { onStore(s.id, { status: 'refused', searchUrl: s.search(q) }); return; }
      let r; try { r = await lookStore(cur, s, q, onListing, ask); } catch (e) { r = { status: 'error', searchUrl: s.search(q) }; }
      onStore(s.id, r);
    }));
    return q;
  }

  G.GT_LOOKUP = { lookAll, readResults, queryFor, SOURCES };
})(typeof window !== 'undefined' ? window : globalThis);
