# Glasstag + Checkpoint

A browser extension for Chrome and Firefox. On a store product page it checks the same item live at other stores, tells you whether each result is truly the same deal, and checks whether the price you see is just for you. A shopping agent in the side panel can find the cheapest same deal and add it to a cart, and every action it takes passes through a checkpoint: plain-language rules, a time limit, a budget, a signed receipt and a kill switch.

Class prototype for TECH 5900 Product Studio, Group 101. Requirements are in [docs/PRD.md](docs/PRD.md).

> **Status.** Everything below is built. The agent, checkpoint and Shopify Catalog source have been checked from the command line only, not yet in Chrome or Firefox.

## What it does

| Feature | Status |
|---|---|
| Reads the product on Amazon, Best Buy, Walmart, Target, Newegg, B&H | Works |
| Live prices at the other stores, sorted into "Same deal", "Not the same deal", "Can't compare" | Works |
| "Check my price" against a session without your cookies | Works |
| Opt-in research sharing, "My data" page, CSV export and import | Works |
| Shopify Catalog as a seventh price source | Built, not yet browser-tested |
| Shopping agent with plain-language rules, budget and time limit | Built, not yet browser-tested |
| Allowed or refused verdict on every agent action | Built, not yet browser-tested |
| Signed receipt you can download and verify | Built, not yet browser-tested |
| "Revoke task" kill switch | Built, not yet browser-tested |

No account, API key or server is needed. No real order is ever placed: the cart lives inside the extension.

## Install

Get the code from this repo (`git clone`, or **Code > Download ZIP**) and run `node build.mjs` in it (needs Node 18+ and `zip`). That writes `dist/chrome/`, `dist/firefox/` and a zip of each. Load the `dist/` folder directly, or pass the zip to a teammate who has no Node.

### Chrome

1. Unzip `glasstag-chrome.zip` into a folder you will keep, such as Documents.
2. Check that `manifest.json` is directly inside that folder.
3. Go to `chrome://extensions`.
4. Turn on **Developer mode** (top right).
5. Click **Load unpacked** and select the folder.
6. Click the puzzle-piece icon in the toolbar and pin **Glasstag**.
7. Click the Glasstag icon to open the side panel.
8. Reload any store tabs that were already open.

### Firefox

1. Unzip `glasstag-firefox.zip` into a folder you will keep.
2. Go to `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on...** and select `manifest.json` in the folder.
4. The Glasstag sidebar opens. If it does not, use **View > Sidebar > Glasstag**.
5. If the sidebar says "One more step", click **Allow access to store sites** and accept.
6. Reload any store tabs that were already open.

Firefox removes temporary add-ons when it closes, so repeat steps 2 and 3 after each restart.

### Update

Remove Glasstag on the extensions page, unzip the new version, and load it again.

## Use

1. In the panel, under **Try it with these**, click a store next to a product.
2. Open an actual product page, not the search results.
3. Wait about 10 seconds. The panel shows the product, price, variant and seller.
4. Read **Live prices at other stores**, then **Same deal**, **Not the same deal** and **Can't compare**.
5. Click **Open** on a result to go to that store.
6. Click **Check my price** to compare with a session without your cookies. If the store blocks it, open the page in a private window, type the price you see into the panel and click **Compare**.
7. To share checks for research, tick **Research sharing**. It is off by default.
8. Click **My data** to see shared checks, download a CSV, or delete everything.

### The agent and the checkpoint

1. At the top of the panel, set the budget and time limit, untick stores the agent may not read, and click **Start task**. The panel then shows the rules, for example: "May add items to the cart, up to $300.00 in total. Only for 60 minutes. May never place an order."
2. Click **Find me the best deal**. The agent searches each store, and each one is marked allowed or refused with the rule that decided it.
3. The cart shows what was added and how much budget is left.
4. **Add to cart** on any result and **Place order** go through the same checkpoint.
5. Click **Receipt** to see every decision and download the signed receipt. Check a downloaded file with `node tools/verify-receipt.cjs receipt.json`.
6. Click **Revoke task** to empty the cart and stop the agent. **Start a new task** starts over.

## Demo

The six steps from the Group 101 executive summary. Run the whole script once on the demo laptop before presenting.

1. Open the panel on a Sony WH-1000XM6 product page: the agent is connected through the checkpoint.
2. Read out the rules and untick one store.
3. Click **Find me the best deal**: the cheapest same deal is added to the cart, allowed.
4. Show three refusals: a search at the unticked store, an add that exceeds the budget, and **Place order**.
5. Open the receipt, download it and verify it.
6. Click **Revoke task**, then show that the next action is refused.

## What stays on your computer

- Listings Glasstag has read, your price checks, the cart and the receipt are stored in the browser's extension storage.
- Price checks are marked as shared only if you tick **Research sharing**. Sharing means they appear in the CSV you export; the extension uploads nothing.
- The extension only contacts the six store sites and `catalog.shopify.com`.
- The checkpoint governs what the agent does through the extension. Anything you click yourself on a store site is outside it.

## Limits

- The "same deal" matcher is tuned for 10 products: Sony WH-1000XM6 and XM5, Apple AirPods Pro 3 and 2, Samsung 990 PRO, 990 EVO Plus and 9100 PRO, Ninja BN701, Logitech MX Master 3S and Stanley Quencher. Any other product is "same" only on a matching UPC or model number; a model number shared in the titles is listed under "Can't compare".
- Stores sometimes block the live lookups. The panel says so and keeps a link to open the store yourself.
- The agent is scripted. It follows fixed steps and does not use an AI model.

## Repository layout

| Path | What it is |
|---|---|
| `extension/` | The one source tree for both browsers |
| `build.mjs` | Writes `dist/chrome` and `dist/firefox` with each browser's manifest |
| `tools/verify-receipt.cjs` | Checks a downloaded receipt without the extension |
| `docs/PRD.md` | Requirements for the merged product |

Files inside `extension/`: `checkpoint.js` holds the rules, `gate.js` is the only way an action reaches them, `receipt.js` signs and verifies, `extract.js` reads a product page, `catalog.js` decides "same deal", `lookup.js` searches the other stores, `sidepanel.js` draws the panel, `data.js` draws "My data", `content.js` runs on store pages, `background.js` opens the panel.

## Where this came from

- **Glasstag:** the team's Chrome and Firefox price-transparency extension.
- **snagAI:** a Mac overlay built at a Gemini hackathon, later given the checkpoint, receipt and kill switch. Its checkpoint logic and Shopify Catalog lookup are being ported here; the overlay itself is not part of this product.
