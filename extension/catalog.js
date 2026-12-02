/* Glasstag: product catalog and "same deal" matcher.
   Tuned products get full variant matching. Anything else is "same" only on a matching
   GTIN/UPC or model number; a model number shared in the titles is "can't compare". */
(function (G) {
  const norm = t => String(t || '')
    .replace(/[‐-―−]/g, '-').replace(/[   ]/g, ' ')
    .toLowerCase().replace(/\s+/g, ' ').trim();

  const CAP = { '1TB': [/\b1\s?tb\b/, /v9p1t0/, /v9s1t0/, /vap1t0/], '2TB': [/\b2\s?tb\b/, /v9p2t0/, /v9s2t0/, /vap2t0/], '4TB': [/\b4\s?tb\b/, /v9p4t0/, /v9s4t0/, /vap4t0/] };

  // Order matters: more specific products first.
  const CATALOG = [
    { id: 'sony-xm6', family: 'sony-wh1000', name: 'Sony WH-1000XM6', focus: true, query: 'Sony WH-1000XM6',
      find: [/wh-?1000-?xm6/, /\bxm6\b/],
      axes: { color: { Black: [/\bblack\b/, /xm6\/b\b/], 'Platinum Silver': [/silver/, /xm6\/s\b/], 'Midnight Blue': [/midnight blue/, /xm6\/l\b/] } } },
    { id: 'sony-xm5', family: 'sony-wh1000', name: 'Sony WH-1000XM5', query: 'Sony WH-1000XM5',
      find: [/wh-?1000-?xm5/, /\bxm5\b/],
      axes: { color: { Black: [/\bblack\b/, /xm5\/b\b/], Silver: [/silver/, /xm5\/s\b/], 'Midnight Blue': [/midnight blue/, /xm5\/l\b/], 'Smoky Pink': [/smoky pink/, /xm5\/p\b/] } } },
    { id: 'airpods-pro-3', family: 'airpods-pro', name: 'Apple AirPods Pro 3', focus: true, query: 'AirPods Pro 3',
      find: [/airpods pro.{0,3}(3\b|\(?3rd)/], axes: {} },
    { id: 'airpods-pro-2', family: 'airpods-pro', name: 'Apple AirPods Pro 2', query: 'AirPods Pro 2',
      find: [/airpods pro.{0,3}(2\b|\(?2nd)/, /mtjv3/, /mqd83/],
      axes: { case: { 'USB-C': [/usb-?c\b/, /mtjv3/], Lightning: [/lightning/, /mqd83/] } } },
    { id: '9100pro', family: 'samsung-nvme', name: 'Samsung 9100 PRO SSD', query: 'Samsung 9100 PRO',
      find: [/9100\s?pro/, /mz-?vap/], axes: { capacity: CAP } },
    { id: '990evo', family: 'samsung-nvme', name: 'Samsung 990 EVO Plus SSD', query: 'Samsung 990 EVO Plus',
      find: [/990\s?evo\s?plus/, /mz-?v9s/], axes: { capacity: CAP } },
    { id: '990pro', family: 'samsung-nvme', name: 'Samsung 990 PRO SSD', focus: true, query: 'Samsung 990 PRO 2TB',
      find: [/990\s?pro\b/, /mz-?v9p/],
      axes: { capacity: CAP, heatsink: { dflt: 'No heatsink', 'With heatsink': [/(?<!without )with heatsink/, /(?<!without |no |w\/o )heatsink(?![- ]?(ready|compatible))/, /v9p\dt0cw/] } } },
    { id: 'ninja-bn701', family: 'ninja-blender', name: 'Ninja BN701 Professional Plus Blender', focus: true, query: 'Ninja BN701', find: [/\bbn701\b/], axes: {} },
    { id: 'mx-master-3s', family: 'logitech-mx-master', name: 'Logitech MX Master 3S', focus: true, query: 'Logitech MX Master 3S',
      find: [/mx master 3s/],
      axes: { color: { Graphite: [/graphite/], 'Pale Gray': [/pale gr[ae]y/], Black: [/\bblack\b/] }, edition: { dflt: 'Standard', 'For Mac': [/for mac\b/] } } },
    { id: 'stanley-quencher', family: 'stanley-quencher', name: 'Stanley Quencher H2.0 Tumbler', focus: true, query: 'Stanley Quencher H2.0 40 oz',
      find: [/stanley.{0,40}quencher/, /quencher h2\.?0/],
      axes: { lid: { dflt: 'FlowState', ProTour: [/pro[- ]?tour/, /flip[- ]?straw/] }, size: { '40 oz': [/\b40\s?(oz|ounce)/], '30 oz': [/\b30\s?(oz|ounce)/], '20 oz': [/\b20\s?(oz|ounce)/], '14 oz': [/\b14\s?(oz|ounce)/], '64 oz': [/\b64\s?(oz|ounce)/] },
        color: Object.fromEntries(['Black', 'Charcoal', 'Cream', 'Frost', 'Rose Quartz', 'Fog', 'Ash', 'Lilac', 'Azure', 'Stone', 'Plum', 'Shale'].map(c => [c, [new RegExp('\\b' + c.toLowerCase() + '\\b')]])) } },
  ];

  // Accessories that mention the product ("Case for Sony WH-1000XM6") are not the product.
  const ACCESSORY = [/\b(case|cover|ear ?pads?|cushions?|replacement|skin|protector|stand|holder|hanger|strap|ear ?tips|cable|charger|adapter)\s+(for|compatible)\b/,
    /(?<!\b(with|and|plus|includes)( an?| the)? )\b(lids?|straws?|boot|sleeve|handle|pitcher|blades?|cups?)\s+(for|compatible)\b/,
    /\bcompatible with\b/, /^\s*(hard |protective |travel |carrying )?(case|cover|ear ?pads?|cushions?|skin|stand|holder)\b/];
  function identify(text) {
    const t = norm(text);
    if (ACCESSORY.some(r => r.test(t))) return { product: null, variant: {}, unknown: [], accessory: true };
    const product = CATALOG.find(p => p.find.some(r => r.test(t)));
    const out = { product: product || null, variant: {}, unknown: [] };
    if (!product) return out;
    for (const [axis, def] of Object.entries(product.axes)) {
      const values = Object.keys(def).filter(k => k !== 'first' && k !== 'dflt');
      const hits = values.filter(v => def[v].some(r => r.test(t)));
      if (hits.length === 1 || (hits.length > 1 && def.first)) out.variant[axis] = hits[0];
      else if (!hits.length && def.dflt) out.variant[axis] = def.dflt;
      else out.unknown.push(axis);
    }
    return out;
  }

  // For products outside the catalog: brand (first word) and model numbers found in a title.
  const UNIT = /^(\d+(\.\d+)?(oz|tb|gb|mb|mah|w|v|hz|k|p|mm|cm|in|ft|qt|ml|l|lb|lbs|kg|g|ct|pk|pc|pcs|x|th|nd|rd|st|mp|ghz|khz)|usb-?c?\d*|wi-?fi\d*|\d+-in-\d+|\d+-(pack|piece|count|cup|quart|inch|speed))$/;
  const titleModels = t => [...new Set((norm(t).match(/[a-z0-9][a-z0-9-]{2,}/g) || []).filter(w => /\d/.test(w) && /[a-z]/.test(w) && !UNIT.test(w)).map(normModel))];
  const brandOf = t => (norm(t).match(/[a-z][a-z0-9&'-]+/) || [''])[0];

  const normModel = m => String(m || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const normGtin = g => { const d = String(g || '').replace(/\D/g, ''); return d.length >= 8 ? d.padStart(14, '0') : ''; };

  // Build what Glasstag "knows" about a listing, applying any shopper corrections.
  function read(l) {
    const id = identify([l.title, l.model].filter(Boolean).join(' '));
    const fix = l.fix || {};
    const variant = { ...id.variant, ...(fix.variant || {}) };
    const unknown = id.unknown.filter(a => !variant[a]);
    const seller = fix.seller || l.sellerType || 'unknown';
    return { ...id, variant, unknown, condition: fix.condition || l.condition || 'unknown', seller,
      gtin: normGtin(l.gtin), model: normModel(l.model) };
  }

  const cap = s => s[0].toUpperCase() + s.slice(1);
  const SELLER = { store: 'Sold by the store', thirdparty: 'Third-party seller', unknown: 'Seller not shown' };

  // verdict: 'same' | 'different' | 'unknown' | 'unrelated'
  function compare(a, b) {
    const A = read(a), B = read(b), diffs = [], unknowns = [];
    let sameItem = false;
    if (A.gtin && B.gtin) {
      if (A.gtin !== B.gtin && !(A.product && B.product)) return { verdict: 'unrelated', diffs, unknowns, A, B };
      sameItem = A.gtin === B.gtin;
    }
    if (!sameItem) {
      if (A.product && B.product) {
        if (A.product.family !== B.product.family) return { verdict: 'unrelated', diffs, unknowns, A, B };
        if (A.product.id !== B.product.id) diffs.push(`Different model: ${B.product.name}`);
        else for (const axis of Object.keys(A.product.axes)) {
          const va = A.variant[axis], vb = B.variant[axis];
          if (!va || !vb) unknowns.push(axis);
          else if (va !== vb) diffs.push(`${cap(axis)}: ${vb} vs ${va}`);
        }
      } else if (A.model && B.model && A.model === B.model) sameItem = true;
      else if (A.product || B.product) {
        // One side recognized, the other not: only related if the same family name shows up.
        return { verdict: 'unrelated', diffs, unknowns, A, B };
      } else {
        // Neither is a tuned product: a model number shared in both titles, under the same brand, is a lead, not proof.
        const mb = titleModels(b.title), brand = brandOf(a.title);
        if (!brand || A.accessory || B.accessory || !norm(b.title).includes(brand) || norm(b.title).includes('for ' + brand) || !titleModels(a.title).some(m => mb.includes(m))) return { verdict: 'unrelated', diffs, unknowns, A, B };
        unknowns.push('exact variant (matched by the model number in the title)');
      }
    }
    if (A.condition === 'unknown' || B.condition === 'unknown') unknowns.push('condition');
    else if (A.condition !== B.condition) diffs.push(`Condition: ${B.condition}`);
    if (A.seller === 'unknown' || B.seller === 'unknown') unknowns.push('seller');
    else if (A.seller !== B.seller) diffs.push(SELLER[B.seller]);
    const verdict = diffs.length ? 'different' : unknowns.length ? 'unknown' : 'same';
    return { verdict, diffs, unknowns, A, B };
  }

  G.GT_CATALOG = { CATALOG, identify, read, compare, norm, SELLER, cap };
})(typeof window !== 'undefined' ? window : globalThis);
