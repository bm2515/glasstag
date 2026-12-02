/* Glasstag receipt: hash chain over every checkpoint decision, signed with a key that stays
   in this browser. Uses only Web Crypto, so the same file verifies receipts in Node. */
(function (G) {
  const subtle = (G.crypto || require('node:crypto').webcrypto).subtle;
  const bytes = s => new TextEncoder().encode(s);
  const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  const unhex = s => new Uint8Array((s.match(/../g) || []).map(h => parseInt(h, 16)));
  const ALGS = {
    Ed25519: { gen: { name: 'Ed25519' }, sign: { name: 'Ed25519' } },
    'ECDSA-P256-SHA256': { gen: { name: 'ECDSA', namedCurve: 'P-256' }, sign: { name: 'ECDSA', hash: 'SHA-256' } },
  };

  // Keys are sorted, because browser storage does not keep the order they were written in.
  const canon = v => Array.isArray(v) ? '[' + v.map(canon).join(',') + ']'
    : v && typeof v === 'object' ? '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}' : JSON.stringify(v);
  const sha = async text => hex(await subtle.digest('SHA-256', bytes(text)));
  const hashEntry = body => sha(canon(body));
  const fingerprint = async jwk => (await sha(canon(jwk))).slice(0, 16).replace(/(....)(?=.)/g, '$1 ');

  // The private key is non-extractable and lives in IndexedDB; it cannot be exported.
  const db = () => new Promise((ok, bad) => {
    const r = indexedDB.open('glasstag', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('keys');
    r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error);
  });
  const idb = (mode, run) => db().then(d => new Promise((ok, bad) => {
    const q = run(d.transaction('keys', mode).objectStore('keys'));
    q.onsuccess = () => ok(q.result); q.onerror = () => bad(q.error);
  }));
  async function signingKey() {
    const saved = await idb('readonly', s => s.get('signing'));
    if (saved) return saved;
    let made;
    for (const algorithm of Object.keys(ALGS)) {
      try { made = { algorithm, pair: await subtle.generateKey(ALGS[algorithm].gen, false, ['sign', 'verify']) }; break; } catch (e) {}
    }
    if (!made) throw new Error('This browser cannot create a signing key.');
    await idb('readwrite', s => s.put(made, 'signing'));
    return made;
  }

  const signedText = r => canon({ taskId: r.taskId, startedAt: r.startedAt, rules: r.rules, entries: r.entries });

  async function build(task, rules) {
    const key = await signingKey();
    const r = { format: 'glasstag-receipt-1', taskId: task.id, startedAt: task.startedAt, rules, entries: task.entries };
    r.signature = {
      algorithm: key.algorithm,
      signs: 'JSON of { taskId, startedAt, rules, entries } with object keys sorted and no spaces, UTF-8',
      publicKey: await subtle.exportKey('jwk', key.pair.publicKey),
      value: hex(await subtle.sign(ALGS[key.algorithm].sign, key.pair.privateKey, bytes(signedText(r)))),
    };
    return r;
  }

  // Returns { ok, problems[] }. Checks the hash chain first, then the signature.
  async function verify(r) {
    const problems = []; let signer = '';
    try {
      let previous = r.taskId;
      for (const [i, e] of r.entries.entries()) {
        const { hash, ...body } = e;
        if (e.sequence !== i + 1) problems.push(`Entry ${i + 1} is out of order.`);
        if (e.previousHash !== previous) problems.push(`Entry ${i + 1} does not follow the entry before it.`);
        if (await hashEntry(body) !== hash) problems.push(`Entry ${i + 1} was changed after it was recorded.`);
        previous = hash;
      }
      const alg = ALGS[r.signature.algorithm];
      if (!alg) problems.push('Unknown signature algorithm.');
      else {
        signer = await fingerprint(r.signature.publicKey);
        const pub = await subtle.importKey('jwk', r.signature.publicKey, alg.gen, true, ['verify']);
        if (!await subtle.verify(alg.sign, pub, unhex(r.signature.value), bytes(signedText(r)))) problems.push('The signature does not match the receipt.');
      }
    } catch (e) { problems.push('The receipt could not be read: ' + (e.message || e)); }
    return { ok: !problems.length, problems, signer };
  }

  G.GT_RECEIPT = { hashEntry, build, verify };
})(typeof window !== 'undefined' ? window : globalThis);
