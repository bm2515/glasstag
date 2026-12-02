// Runs on store pages. Reads the listing the shopper is looking at and remembers it locally,
// so Glasstag can compare it with the same item at other stores later.
{
  const api = globalThis.browser || globalThis.chrome;
  const E = globalThis.GT_EXTRACT;
  let lastKey = '';

  async function remember(l) {
    const { listings = {} } = await api.storage.local.get('listings');
    const prev = listings[l.url];
    const history = (prev && prev.history) || [];
    const lastH = history[history.length - 1];
    if (!lastH || lastH.price !== l.price || l.seen - lastH.t > 30 * 60 * 1000) history.push({ t: l.seen, price: l.price, how: 'you' });
    listings[l.url] = { ...prev, ...l, fix: prev && prev.fix, history: history.slice(-20) };
    await api.storage.local.set({ listings });
  }

  function scan() {
    let l = null;
    try { l = E.extract(document, location.href); } catch (e) { return; }
    const ok = E.looksLikeProduct(l);
    const key = ok ? l.url + '|' + l.price + '|' + l.title : 'none:' + location.href;
    if (key === lastKey) return;
    lastKey = key;
    if (ok) remember(l).catch(() => {});
    api.runtime.sendMessage({ type: 'listing', ok, url: ok ? l.url : location.href }).catch(() => {});
  }

  // Prices often render after load, and some stores change pages without reloading.
  const burst = () => [600, 2000, 5000, 9000].forEach(ms => setTimeout(scan, ms));
  burst();
  let href = location.href;
  setInterval(() => { if (location.href !== href) { href = location.href; lastKey = ''; burst(); } }, 1000);

  api.runtime.onMessage.addListener((msg, sender, reply) => {
    if (msg && msg.type === 'get') {
      let l = null; try { l = E.extract(document, location.href); } catch (e) {}
      reply(l);
    }
  });
}
