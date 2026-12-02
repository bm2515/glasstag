#!/usr/bin/env node
// Checks a Glasstag receipt outside the browser: node tools/verify-receipt.cjs receipt.json
require('../extension/receipt.js');
const file = process.argv[2];
if (!file) { console.error('Usage: node tools/verify-receipt.cjs <receipt.json>'); process.exit(2); }
const receipt = JSON.parse(require('fs').readFileSync(file, 'utf8'));
globalThis.GT_RECEIPT.verify(receipt).then(({ ok, problems, signer }) => {
  if (ok) console.log(`Valid: ${receipt.entries.length} entries, signed with ${receipt.signature.algorithm} by key ${signer}. Confirm that key with the sender.`);
  else { console.error('NOT valid:'); problems.forEach(p => console.error(' - ' + p)); }
  process.exit(ok ? 0 : 1);
});
