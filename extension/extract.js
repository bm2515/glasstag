/* Glasstag: read a product listing from a store page (live page or fetched HTML).
   Order: structured data (JSON-LD) -> store-specific page elements -> meta tags.
   Uses textContent only, so it also works on HTML parsed with DOMParser. */
(function (G) {
  const STORES = [
    { id: 'amazon', product: /\/(dp|gp\/product)\//, name: 'Amazon', host: /(^|\.)amazon\.com$/, self: /amazon(\.com)?/i, defaultSeller: 'unknown',
      search: q => `https://www.amazon.com/s?k=${encodeURIComponent(q)}`,
      title: ['#productTitle'], price: ['#corePrice_feature_div .a-offscreen', '#corePriceDisplay_desktop_feature_div .a-offscreen', '#apex_desktop .a-price .a-offscreen', '#price_inside_buybox', '.a-price .a-offscreen'],
      seller: ['#merchantInfoFeature_feature_div .offer-display-feature-text-message', '#sellerProfileTriggerId', '#merchantInfo', '[offer-display-feature-name="desktop-merchant-info"] .offer-display-feature-text'],
      model: [/Item model number\s*[:‎‏\s]*([A-Z0-9][A-Z0-9\-\/.]{3,})/i] },
    { id: 'bestbuy', product: /\/site\/.+\.p\b|\/product\//, name: 'Best Buy', host: /(^|\.)bestbuy\.com$/, self: /best ?buy/i, defaultSeller: 'store',
      search: q => `https://www.bestbuy.com/site/searchpage.jsp?st=${encodeURIComponent(q)}`,
      title: ['h1', '.sku-title h1'], price: ['[data-testid="customer-price"] span', '.priceView-customer-price span', '[data-testid="large-customer-price"]'],
      seller: ['[data-testid="marketplace-seller-name"]', '.marketplace-seller-name'],
      model: [/Model:?\s*([A-Z0-9][A-Z0-9\-\/.]{3,})/] },
    { id: 'walmart', product: /\/ip\//, name: 'Walmart', host: /(^|\.)walmart\.com$/, self: /walmart/i, defaultSeller: 'unknown',
      search: q => `https://www.walmart.com/search?q=${encodeURIComponent(q)}`,
      title: ['h1#main-title', 'h1[itemprop="name"]', 'h1'], price: ['[itemprop="price"]', '[data-seo-id="hero-price"]', '[data-testid="price-wrap"] [aria-hidden="true"]'],
      seller: ['[data-testid="product-seller-info"] a', '[data-testid="product-seller-info"]', '.seller-name'],
      model: [/Model\s*(?:Number|#)?:?\s*([A-Z0-9][A-Z0-9\-\/.]{3,})/] },
    { id: 'target', product: /\/p\//, name: 'Target', host: /(^|\.)target\.com$/, self: /target/i, defaultSeller: 'store',
      search: q => `https://www.target.com/s?searchTerm=${encodeURIComponent(q)}`,
      title: ['h1[data-test="product-title"]', 'h1'], price: ['[data-test="product-price"]'],
      seller: ['[data-test="targetPlusExtraInfoSection"] a', '[data-test="partner-seller-name"]'],
      model: [] },
    { id: 'newegg', product: /\/p\/(?!pl\b)/, name: 'Newegg', host: /(^|\.)newegg\.com$/, self: /newegg/i, defaultSeller: 'unknown',
      search: q => `https://www.newegg.com/p/pl?d=${encodeURIComponent(q)}`,
      title: ['h1.product-title', '.product-title'], price: ['.product-buy-box .price-current', '.price-current'],
      seller: ['.product-seller strong', '.product-seller a', '.product-seller'],
      model: [/Model\s*#?:?\s*([A-Z0-9][A-Z0-9\-\/.]{3,})/] },
    { id: 'bh', product: /\/c\/product\//, name: 'B&H', host: /(^|\.)bhphotovideo\.com$/, self: /b\s?&\s?h/i, defaultSeller: 'store',
      search: q => `https://www.bhphotovideo.com/c/search?q=${encodeURIComponent(q)}`,
      title: ['[data-selenium="productTitle"]', 'h1'], price: ['[data-selenium="pricingPrice"]'],
      seller: [], model: [/MFR\s*#\s*:?\s*([A-Z0-9][A-Z0-9\-\/.]{3,})/] },
  ];
  const storeFor = url => { try { const h = new URL(url).hostname; return STORES.find(s => s.host.test(h)) || null; } catch (e) { return null; } };

  // Visible text only: skips <script>, <style> etc., whose code can mention words like "captcha".
  function visibleText(root, limit) {
    if (!root) return '';
    const skip = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'IFRAME']);
    const doc = root.ownerDocument || root;
    const w = doc.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
    let out = '', n;
    while ((n = w.nextNode()) && out.length < limit) {
      let p = n.parentNode, bad = false;
      while (p && p !== root) { if (skip.has(String(p.nodeName).toUpperCase())) { bad = true; break; } p = p.parentNode; }
      if (!bad) out += n.nodeValue + ' ';
    }
    return out.replace(/\s+/g, ' ').trim();
  }
  const txt = el => (el && el.textContent || '').replace(/\s+/g, ' ').trim();
  const first = (doc, sels) => { for (const s of sels) { try { const el = doc.querySelector(s); const t = txt(el) || (el && el.getAttribute('content')) || ''; if (t) return t; } catch (e) {} } return ''; };
  function money(t) {
    if (t == null) return null;
    const m = String(t).replace(/,/g, '').match(/(\d+(?:\.\d{1,2})?)/);
    const v = m ? parseFloat(m[1]) : NaN;
    return isFinite(v) && v > 0 && v < 100000 ? v : null;
  }

  function jsonLdProducts(doc) {
    const out = [];
    const walk = n => {
      if (!n || typeof n !== 'object') return;
      if (Array.isArray(n)) return n.forEach(walk);
      const t = n['@type']; const types = Array.isArray(t) ? t : [t];
      if (types.includes('Product') || types.includes('ProductGroup')) out.push(n);
      if (n['@graph']) walk(n['@graph']);
      if (n.hasVariant && types.includes('ProductGroup')) walk(n.hasVariant);
    };
    doc.querySelectorAll('script[type="application/ld+json"]').forEach(s => { try { walk(JSON.parse(s.textContent)); } catch (e) {} });
    return out;
  }
  const condFromSchema = c => {
    const s = String(c || '').toLowerCase();
    if (s.includes('refurb')) return 'Refurbished';
    if (s.includes('used') || s.includes('damaged')) return 'Used';
    if (s.includes('new')) return 'New';
    return null;
  };
  function condFromText(t) {
    const s = String(t || '').toLowerCase();
    if (/refurb|renewed|reconditioned/.test(s)) return 'Refurbished';
    if (/open[- ]?box/.test(s)) return 'Open box';
    if (/\bused\b|pre-?owned/.test(s)) return 'Used';
    return null;
  }

  function extract(doc, url) {
    const store = storeFor(url);
    if (!store) return null;
    const ld = jsonLdProducts(doc);
    const p = ld.find(x => x.offers) || ld[0] || {};
    let offers = p.offers || {};
    if (Array.isArray(offers)) offers = offers[0] || {};
    if (offers.offers) offers = Array.isArray(offers.offers) ? offers.offers[0] : offers.offers;
    const meta = n => { const el = doc.querySelector(`meta[property="${n}"],meta[name="${n}"],meta[itemprop="${n}"]`); return el ? el.getAttribute('content') : ''; };

    const title = first(doc, store.title) || p.name || meta('og:title') || txt(doc.querySelector('title'));
    const pagePrice = money(first(doc, store.price));
    const ldPrice = money(offers.price ?? offers.lowPrice);
    const price = pagePrice ?? ldPrice ?? money(meta('product:price:amount') || meta('og:price:amount') || meta('price'));
    const bodyText = visibleText(doc.body, 200000);

    let model = p.mpn || p.model && (typeof p.model === 'string' ? p.model : p.model.name) || '';
    if (!model) for (const r of store.model) { const m = bodyText.match(r); if (m) { model = m[1]; break; } }
    const gtin = p.gtin13 || p.gtin12 || p.gtin14 || p.gtin || p.gtin8 || '';

    let sellerName = first(doc, store.seller) || (offers.seller && offers.seller.name) || '';
    if (!sellerName) { const m = bodyText.match(/(?:sold|ships from and sold) (?:and shipped )?by:?\s+([A-Za-z0-9&.,' -]{2,40}?)(?:\.|\s{2}|$| and | Returns| Ships)/i); if (m) sellerName = m[1]; }
    sellerName = sellerName.replace(/^(sold|shipped)( and shipped)? by:?\s*/i, '').trim();
    const sellerType = sellerName ? (store.self.test(sellerName) ? 'store' : 'thirdparty') : store.defaultSeller;

    const condition = condFromText(title) || condFromSchema(offers.itemCondition) || 'New';

    let isProduct = false; try { isProduct = store.product.test(new URL(url).pathname) || ld.length > 0; } catch (e) {}
    return { isProduct, url: canonical(url, doc), store: store.id, storeName: store.name, title: title.slice(0, 300), price,
      priceSource: pagePrice != null ? 'page' : ldPrice != null ? 'structured data' : price != null ? 'meta tag' : 'none',
      currency: offers.priceCurrency || 'USD', model: String(model).slice(0, 60), gtin: String(gtin),
      sellerName: sellerName.slice(0, 60), sellerType, condition, seen: Date.now(),
      blocked: price == null && /captcha|robot or human|automated access|access denied|are you a human|unusual traffic/i.test(title + ' ' + bodyText.slice(0, 3000)) };
  }

  function canonical(url, doc) {
    try {
      const u = new URL(url);
      const s = storeFor(url);
      if (s && s.id === 'amazon') { const m = u.pathname.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})/); if (m) return `https://www.amazon.com/dp/${m[1]}`; }
      const c = doc && doc.querySelector('link[rel="canonical"]');
      if (c && c.getAttribute('href')) { const cu = new URL(c.getAttribute('href'), url); if (storeFor(cu.href)) return cu.origin + cu.pathname + (s && s.id === 'bestbuy' ? u.search.match(/skuId=\d+/) ? '?' + u.search.match(/skuId=\d+/)[0] : '' : ''); }
      return u.origin + u.pathname + (u.searchParams.get('skuId') ? '?skuId=' + u.searchParams.get('skuId') : '');
    } catch (e) { return url; }
  }

  const looksLikeProduct = l => !!(l && l.isProduct && l.title && l.price != null && !l.blocked);

  G.GT_EXTRACT = { STORES, storeFor, extract, money, looksLikeProduct, condFromText, visibleText, canonical };
})(typeof window !== 'undefined' ? window : globalThis);
