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

  async function lookStore(cur, store, query, onUpdate) {
    const searchUrl = store.search(query);
    let res;
    try { res = await get(searchUrl); } catch (e) { return { status: 'error', searchUrl }; }
    const raw = readResults(res.doc, store, res.url);
    if (!raw.length) return { status: looksBlocked(res.doc, res.status) ? 'blocked' : 'unreadable', searchUrl };
    // Keep results that are the same item or a close relative (same product family).
    let cands = raw.map(x => ({ x, l: asListing(x, store) })).map(c => ({ ...c, r: C.compare(cur, c.l) }))
      .filter(c => c.r.verdict !== 'unrelated' && !(cur.price && c.l.price < cur.price * 0.4)).sort((a, b) => (RANK[a.r.verdict] - RANK[b.r.verdict]) || (!!a.x.sponsored - !!b.x.sponsored) || a.l.price - b.l.price);
    if (!cands.length) return { status: 'none', searchUrl, scanned: raw.length };
    cands = cands.slice(0, 3);
    // Open the top two to confirm the details on the product page itself.
    const found = [];
    for (const [i, c] of cands.entries()) {
      let l = c.l;
      if (i < 2) {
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

  // Runs all other stores in parallel. onStore(storeId, result) and onListing(listing) report progress.
  async function lookAll(cur, onStore, onListing) {
    const q = queryFor(cur);
    await Promise.all(E.STORES.filter(s => s.id !== cur.store).map(async s => {
      onStore(s.id, { status: 'running', searchUrl: s.search(q) });
      let r; try { r = await lookStore(cur, s, q, onListing); } catch (e) { r = { status: 'error', searchUrl: s.search(q) }; }
      onStore(s.id, r);
    }));
    return q;
  }

  G.GT_LOOKUP = { lookAll, readResults, queryFor };
})(typeof window !== 'undefined' ? window : globalThis);
