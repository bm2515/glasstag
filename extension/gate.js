/* Glasstag gate: the only way the panel and the agent act. Each request is judged by the
   checkpoint, recorded in the receipt chain, and saved before the caller hears the answer. */
(function (G) {
  const api = G.browser || G.chrome, CP = G.GT_CHECKPOINT, R = G.GT_RECEIPT;
  // One action at a time, across every open Glasstag page where the browser has Web Locks.
  let queue = Promise.resolve();
  const inTurn = G.navigator && G.navigator.locks
    ? run => G.navigator.locks.request('glasstag-task', run)
    : run => { const p = queue.then(run); queue = p.catch(() => {}); return p; };
  const load = () => api.storage.local.get(['task', 'settings']).then(({ task = null, settings = {} }) => ({ task, settings }));
  const save = task => api.storage.local.set({ task });

  async function append(task, action, verdict) {
    const body = CP.entryBody(task, action, verdict, Date.now());
    task.entries.push({ ...body, hash: await R.hashEntry(body) });
  }

  // Resolves to { decision, reason }. With no task there is nothing to record against.
  const request = action => inTurn(async () => {
    const { task, settings } = await load();
    const verdict = CP.judge(task, action, Date.now(), { sharing: !!settings.sharing });
    if (!task) return verdict;
    await append(task, CP.describe(action), verdict);
    if (action.type === 'add-to-cart' && verdict.decision === 'allowed')
      task.cart.push({ title: action.title, price: action.price, store: action.store, storeName: action.storeName, url: action.url });
    await save(task);
    return verdict;
  });
  const allowed = action => request(action).then(v => v.decision === 'allowed');

  const start = opts => inTurn(async () => {
    const id = 'task-' + [...G.crypto.getRandomValues(new Uint8Array(6))].map(b => b.toString(16).padStart(2, '0')).join('');
    const task = CP.startTask(id, Date.now(), opts);
    await append(task, 'Start task: ' + CP.rules(task).join(' '), { decision: 'allowed', reason: 'Started by you.' });
    await save(task);
  });
  const setRules = opts => inTurn(async () => {
    const { task } = await load(), now = Date.now();
    if (!CP.active(task, now)) return false;
    Object.assign(task, { budget: opts.budget, minutes: opts.minutes, stores: opts.stores, storeNames: opts.storeNames, expiresAt: now + opts.minutes * 60000 });
    await append(task, 'Change rules: ' + CP.rules(task).join(' '), { decision: 'allowed', reason: 'Changed by you.' });
    await save(task);
    return true;
  });
  const revoke = () => inTurn(async () => {
    const { task } = await load();
    if (!task || task.revoked) return;
    task.revoked = true; task.cart = [];
    await append(task, 'Revoke task', { decision: 'allowed', reason: 'Revoked by you. Cart emptied.' });
    await save(task);
  });
  const clear = () => inTurn(() => api.storage.local.remove('task'));

  G.GT_GATE = { request, allowed, start, setRules, revoke, clear };
})(typeof window !== 'undefined' ? window : globalThis);
