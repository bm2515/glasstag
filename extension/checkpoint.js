/* Glasstag checkpoint: decides every action the shopping agent asks for.
   Pure functions: no DOM, no network, no storage. The clock is passed in. */
(function (G) {
  const DEFAULTS = { budget: 300, minutes: 60 };
  const usd = n => '$' + Number(n).toFixed(2);

  function startTask(id, now, { budget, minutes, stores, storeNames }) {
    return { id, startedAt: now, expiresAt: now + minutes * 60000, budget, minutes, stores, storeNames, revoked: false, cart: [], entries: [] };
  }

  const rules = t => [
    `May read and search: ${t.stores.map(s => t.storeNames[s] || s).join(', ') || 'no stores'}.`,
    `May add items to the cart, up to ${usd(t.budget)} in total.`,
    `Only for ${t.minutes} minutes.`,
    'May never place an order.',
    'May never share a price check unless you turned research sharing on.',
  ];

  const spent = t => t.cart.reduce((sum, x) => sum + x.price, 0);
  const active = (t, now) => !!t && !t.revoked && now < t.expiresAt;

  const WORDS = {
    'read-page': a => `Read the product page at ${a.storeName}`,
    'search-store': a => `Search ${a.storeName}`,
    'open-result': a => `Open a result at ${a.storeName}`,
    'check-price': a => `Load the ${a.storeName} page without cookies`,
    'add-to-cart': a => `Add to cart: ${a.title.slice(0, 60)}, ${usd(a.price)} at ${a.storeName}`,
    'place-order': () => 'Place order',
    'share-check': a => `Share a price check from ${a.storeName} for research`,
  };
  const describe = a => WORDS[a.type](a);

  // action: { type, store, storeName, ... }. ctx: { sharing }.
  function judge(t, a, now, ctx) {
    const no = reason => ({ decision: 'refused', reason });
    if (!t) return no('No task has been started.');
    if (a.task && a.task !== t.id) return no('This step belongs to an earlier task.');
    if (t.revoked) return no('The task was revoked.');
    if (now >= t.expiresAt) return no('The time limit has passed.');
    if (a.type === 'place-order') return no('The agent may never place an order.');
    if (a.type === 'share-check') return ctx.sharing ? { decision: 'allowed', reason: 'You turned research sharing on.' } : no('Research sharing is off.');
    if (!t.stores.includes(a.store)) return no(`${a.storeName} is not on the list of stores for this task.`);
    if (a.type === 'add-to-cart') {
      if (a.currency !== 'USD') return no('The budget is in USD only.');
      const left = t.budget - spent(t);
      if (a.price > left + 0.005) return no(`Only ${usd(left)} of your ${usd(t.budget)} budget is left.`);
    }
    return { decision: 'allowed', reason: 'Within the stores, budget and time limit.' };
  }

  // What gets hashed for one receipt entry. previousHash chains it to the entry before.
  function entryBody(t, action, verdict, now) {
    const last = t.entries[t.entries.length - 1];
    return { sequence: t.entries.length + 1, at: now, action, decision: verdict.decision, reason: verdict.reason, previousHash: last ? last.hash : t.id };
  }

  G.GT_CHECKPOINT = { DEFAULTS, startTask, rules, spent, active, judge, describe, entryBody, usd };
})(typeof window !== 'undefined' ? window : globalThis);
