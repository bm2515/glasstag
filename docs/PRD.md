# Glasstag + Checkpoint: product requirements

Status: draft for team review. Nothing in this document is built yet unless the "Already exists" column says so.

## 1. Summary

One browser extension, for Chrome and Firefox, that merges two prototypes:

- **Glasstag** (extension): reads the product page you are on, checks the same item live at five other stores, says whether each result is truly the same deal, and checks whether the price you see is just for you.
- **snagAI checkpoint** (Mac overlay): a shopping agent whose every action passes through a checkpoint with plain-language rules, a time limit, a run budget, a signed receipt and a kill switch.

The merged product is a shopping agent that lives in the Glasstag side panel. It finds the cheapest same deal across stores and may add it to a cart, and nothing it does gets past the checkpoint.

## 2. Why

Product Studio challenge: "How might we improve digital privacy & data rights?" (United States). Group 101's recommendation is a checkpoint in an AI agent's tool-call path. The executive summary asks for three pieces and a six-step demo:

| Piece from the executive summary | In this product |
|---|---|
| Scope and time-box, in plain language | Rules shown at the top of the panel |
| Run-scoped budget with a hard stop | One budget per task, not per store or per key |
| Signed, portable receipt | Downloadable JSON, verifiable outside the extension |
| One action revokes an entire task | "Revoke task" button |

Glasstag adds the second privacy story from the brief: legibility. The shopper sees what the store shows them versus a session without their cookies, and decides whether to share that check for research.

## 3. Users

- **Demo audience:** advisors and judges watching the six-step demo.
- **Teammates:** install from a zip on their own laptop, on Chrome or Firefox, with no keys or accounts.
- **Shopper (the persona):** wants a cheaper price without handing an agent open-ended access.

## 4. Goals

1. One extension that a teammate can install in under 5 minutes from a zip.
2. Live price comparison that is not limited to Shopify: the six Glasstag stores, plus the Shopify Catalog as a seventh source.
3. Every agent action is decided by the checkpoint and recorded, including actions that are refused.
4. The six demo steps run in order, in under 3 minutes, on a fixed set of products.
5. No API key, no server, no account.

## 5. Non-goals

- No real checkout, payment or order. The cart is inside the extension only.
- No changes to the shopper's cart on any store site.
- No LLM. The agent is scripted: it follows fixed steps, so the demo is repeatable and free.
- No eBay (developer account still pending approval).
- No Chrome Web Store or Firefox Add-ons listing for the prototype.
- No Mac overlay. The overlay stays in the snagAI repo as it is and is not part of this product.
- No Gemini.

## 6. Requirements

### 6.1 Kept from Glasstag

| # | Requirement | Already exists |
|---|---|---|
| G1 | Read title, price, seller, condition and model from a product page on Amazon, Best Buy, Walmart, Target, Newegg, B&H | Yes |
| G2 | Search the other stores live and open the top results to confirm details | Yes |
| G3 | Sort results into "Same deal", "Not the same deal", "Can't compare", with the reason | Yes |
| G4 | Say plainly when a store blocked the lookup or could not be read | Yes |
| G5 | "Check my price": compare with a fetch that sends no cookies, with a manual private-window fallback | Yes |
| G6 | Research sharing off by default; "My data" page with CSV export, import and delete-all | Yes |
| G7 | Let the shopper correct what was read (variant, condition, seller) | Yes |
| G8 | Works in Chrome (side panel) and Firefox (sidebar) | Yes |

### 6.2 Kept from the snagAI checkpoint

| # | Requirement | Already exists |
|---|---|---|
| C1 | Rules in plain language, always visible: may add to cart up to the budget; only for the next 60 minutes; may never place an order | In the overlay, to be ported |
| C2 | Each action gets a verdict, allowed or refused, with the rule that decided it | In the overlay, to be ported |
| C3 | Run budget: an add-to-cart that would exceed what is left is refused | In the overlay, to be ported |
| C4 | Time limit: all actions are refused after the task expires | In the overlay, to be ported |
| C5 | Place order is always refused | In the overlay, to be ported |
| C6 | Offers not priced in USD are refused | In the overlay, to be ported |
| C7 | Revoke task: empties the cart, records the revocation, refuses everything after it | In the overlay, to be ported |
| C8 | New task: starts a fresh task with a new id, budget and timer | In the overlay, to be ported |
| C9 | Receipt: every decision is an entry in a SHA-256 hash chain; the receipt is signed with Ed25519 and saved as JSON with the public key | In the overlay, to be ported |
| C10 | Shopify Catalog lookup as a price source, with "Save $X" against the price on the page | In the overlay backend, to be ported |

### 6.3 New in the merge

| # | Requirement |
|---|---|
| M1 | **Agent panel.** A "Find me the best deal" button starts the agent. It lists each step it takes as it happens. |
| M2 | **All agent steps go through the checkpoint**, not only cart actions: read this page, search a store, open a result, check my price, add to cart, place order. Each is logged as allowed or refused. |
| M3 | **Store scope rule.** The rules name which stores the agent may read. A search at a store outside the list is refused. The shopper can untick a store before starting the task. |
| M4 | **Sharing is an agent action.** The agent may never share a price check for research unless the shopper turned sharing on; an attempt is refused and recorded. |
| M5 | **Cart.** Lives in the panel: items, store, price, total and budget left. "Open" takes the shopper to the store page to buy it themselves. |
| M6 | **Savings.** Each same-deal result shows "Save $X" against the price on the current page. The agent only proposes results marked "Same deal". |
| M7 | **Seventh source.** Shopify Catalog results appear in the same lists as the six stores, labelled with the merchant name, and go through the same "same deal" matcher. |
| M8 | **Receipt page.** Shows the entries in order, a "Download receipt" button, and a "Verify" button that re-checks the hash chain and signature in the browser. The receipt also verifies with a standalone script, so it is portable. |
| M9 | **What was not governed.** The panel states that the checkpoint only covers what the agent does through the extension. The shopper's own clicks on store sites are outside it. |
| M10 | **Products.** A general matcher for any product, plus about 10 tuned products used by the "Try it with these" links and the demo script (see section 8). |
| M11 | **State survives a closed panel.** Task, cart and receipt are stored in extension storage; the signing key stays in the extension and is never exported. |

### 6.4 Rule defaults

| Rule | Default | Changeable in the panel |
|---|---|---|
| Budget | $300 per task | Yes, before the task starts |
| Time limit | 60 minutes | Yes, before the task starts |
| Stores the agent may read | All six plus Shopify Catalog | Yes, before the task starts |
| Place order | Never | No |
| Share for research | Never, unless the shopper opts in | The existing sharing checkbox |

## 7. Demo script

Maps to the executive summary's order.

1. **Agent connects through the checkpoint.** Open the panel on a Sony WH-1000XM6 product page. The panel shows "Agent connected through checkpoint" and the task id.
2. **Rules in plain language.** Read out the rules. Untick one store.
3. **A legitimate action passes.** Click "Find me the best deal". The agent reads the page, searches the allowed stores, and adds the cheapest same deal to the cart. Each step shows "allowed".
4. **An out-of-scope action is refused live.** Three refusals, each with its rule: a search at the unticked store; a second add that would exceed the budget; "Place order".
5. **The receipt.** Open the receipt, download it, click "Verify".
6. **Kill switch.** Click "Revoke task". The cart empties and the next action is refused. Click "New task" to reset.

Optional seventh step: "Check my price" to show the gap against a session without cookies.

## 8. Products

Decided: a general matcher for any product, plus about 10 tuned products for the demo.

**Any product (general matcher).** Today a product outside the built-in list is matched only when both pages show the same UPC or model number, and other results are dropped. The general matcher also compares brand and the model number found in the title. Results it cannot confirm go under "Can't compare" instead of being dropped. It does not know variants such as color, so it never says "Same deal" on title words alone.

**Tuned products.** Full variant matching (color, size, capacity). The agent only adds a tuned or identifier-confirmed "Same deal" to the cart.

| Product | From | Notes |
|---|---|---|
| Sony WH-1000XM6 | Glasstag | Primary demo product. Expected to be above the $300 default budget, which makes the budget refusal easy to show; to be confirmed against live prices. |
| Apple AirPods Pro 3 | Glasstag | Fits inside the budget. |
| Samsung 990 PRO 2TB | Glasstag | Shows variant matching (capacity, heatsink). |
| Sony WH-1000XM5, AirPods Pro 2, Samsung 9100 PRO, Samsung 990 EVO Plus | Glasstag | Already in the matcher as look-alike siblings. |
| Ninja BN701 blender, Stanley Quencher 40 oz | snagAI | To be added. |
| About 3 more | New | Chosen during the build from products that at least three of the six stores list, for example a Kindle Paperwhite, a Logitech MX Master 3S mouse, a Bose QuietComfort headphone. Not yet checked against the stores. |

## 9. Architecture

- **No server.** Everything runs in the extension. The snagAI Hono backend and Electron overlay are not used.
- **`checkpoint.js`** (new): pure functions ported from `overlay/src/checkpoint.ts`: start task, decide, revoke, spent. No DOM, no network.
- **`agent.js`** (new): the scripted agent. It can only act by calling the checkpoint, which then calls the existing Glasstag functions.
- **`shopify.js`** (new): Shopify Catalog search, ported from the snagAI backend adapter. Needs `catalog.shopify.com` added to host permissions.
- **`receipt.js` + `receipt.html`** (new): hash chain, signing and verification with the browser's Web Crypto.
- **Existing Glasstag files** stay: `extract.js`, `catalog.js`, `lookup.js`, `content.js`, `data.js`. `sidepanel.js` gains the rules, agent, cart and receipt sections.
- **One source tree, two builds.** Today Chrome and Firefox are two copies of the same code that differ in six files. A small build script produces both zips from one folder so they cannot drift.

## 10. Risks and open questions

| # | Risk or question | Plan |
|---|---|---|
| R1 | Stores block the live lookups (captcha, 403), more so when the whole team runs the demo on one network | Glasstag already reports "blocked". Rehearse on the demo laptop; keep "Open" links as the fallback. Not yet measured. |
| R2 | "A shield only works if it is the only door" (named in the executive summary) | M9 states the limit in the panel. In code, the agent module has no access to fetch or storage except through the checkpoint. |
| R3 | Ed25519 in Web Crypto needs a recent browser | Check the Chrome and Firefox versions on the team's laptops. Fall back to ECDSA P-256 if any is too old; the receipt names the algorithm. |
| R4 | Shopify Catalog may not allow calls from an extension page | To be tested first. If it fails, Shopify stays out and the six stores remain. |
| R5 | Reading store pages may conflict with store terms | Glasstag fetches as the shopper, from the shopper's own browser, at human volume. Class prototype only. The team should decide whether to say this in the pitch, alongside *Amazon v. Perplexity*. |
| R6 | The agent is scripted, not an LLM (decided) | Say so in the demo. The agent only acts by sending action requests to the checkpoint, so a real model can replace the script later without changing the checkpoint. |
| Q1 | Should the signing key persist across tasks, or be new per task? | Proposed: one key per install, so receipts from the same laptop share a public key. |
| Q2 | Product name | Decided: Glasstag. |
| Q3 | Where does the code live? | Decided: the private repo `bm2515/glasstag`. Every change goes through a pull request. |

## 11. Milestones

1. **Docs approved** (this PRD and the README).
2. **Single source tree** with a build script; both zips match today's behavior.
3. **Checkpoint, cart and receipt** in the panel, driven by buttons.
4. **Scripted agent** routed through the checkpoint, with store scope.
5. **Shopify Catalog** as the seventh source.
6. **Demo rehearsal** on Chrome and Firefox; fix what breaks; hand out zips.

## 12. Acceptance checks

- A teammate installs from the zip on Chrome and on Firefox using only the README.
- On each tuned product, the panel lists results from at least two other stores.
- All six demo steps pass in order, twice in a row.
- The downloaded receipt verifies with the standalone script, and fails after one character in it is changed.
- After "Revoke task", every action is refused until "New task".
- With sharing off, no check is marked shared, and the agent's attempt to share is refused and recorded.
- The extension makes no request to any host outside the six stores and `catalog.shopify.com`.
