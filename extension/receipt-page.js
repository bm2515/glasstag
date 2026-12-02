{
const api = globalThis.browser || globalThis.chrome, CP = globalThis.GT_CHECKPOINT, R = globalThis.GT_RECEIPT;
const app = document.getElementById('app');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const when = t => new Date(t).toLocaleTimeString();

function show(r, check, source) {
  const n = d => r.entries.filter(e => e.decision === d).length;
  app.innerHTML = `<h1>Receipt for ${esc(r.taskId)}</h1>
    <p class="small">${esc(source)}</p>
    <p class="verdict ${check.ok ? 'ok' : 'no'}">${check.ok ? `Valid. ${r.entries.length} entries, signed with ${esc(r.signature.algorithm)}. Nothing was changed after it was signed.` : 'NOT valid. ' + check.problems.map(esc).join(' ')}</p>
    ${check.signer ? `<p class="small">Signed by the browser key <strong>${esc(check.signer)}</strong>. A valid receipt shows it was not changed after signing, not who signed it: ask the sender to confirm this key.</p>` : ''}
    <div class="card" style="margin-top:12px"><h3>Rules</h3><ul class="rules">${r.rules.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
      <p>${n('allowed')} allowed · ${n('refused')} refused</p></div>
    <div class="card"><h3>Every action, in order</h3>${r.entries.map(e => `<div class="entry ${esc(e.decision)}"><strong>${esc(e.sequence)}. ${esc(e.action)}</strong><div class="small">${when(e.at)} · ${esc(e.decision)} · ${esc(e.reason)}</div></div>`).join('')}</div>
    <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" id="save">Download signed receipt</button><label class="btn ghost">Check a receipt file<input type="file" id="open" accept=".json,application/json" hidden></label><button class="btn ghost" id="mine">Show my current task</button></div>
    <p class="small" style="margin-top:10px">Anyone can check the file without Glasstag: <code>node tools/verify-receipt.cjs receipt.json</code>. The signing key stays in this browser and cannot be exported.</p>`;
  document.getElementById('save').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(r, null, 2)], { type: 'application/json' }));
    a.download = `glasstag-receipt-${r.taskId}.json`; a.click();
  };
  document.getElementById('mine').onclick = mine;
  document.getElementById('open').onchange = async e => {
    let other;
    try { other = JSON.parse(await e.target.files[0].text()); } catch (err) { other = null; }
    const c = await R.verify(other);
    if (other && Array.isArray(other.entries) && Array.isArray(other.rules) && other.signature) show(other, c, 'Read from the file ' + e.target.files[0].name);
    else app.insertAdjacentHTML('afterbegin', '<p class="verdict no">That file is not a Glasstag receipt.</p>');
  };
}

async function mine() {
  const { task } = await api.storage.local.get('task');
  if (!task) { app.innerHTML = '<div class="card"><p>No task yet. Start one in the Glasstag side panel.</p></div>'; return; }
  const r = await R.build(task, CP.rules(task));
  show(r, await R.verify(r), 'Your current task in this browser. It updates as the agent acts.');
}
let live = true;
app.addEventListener('change', () => { live = false; });
app.addEventListener('click', e => { if (e.target.id === 'mine') live = true; });
api.storage.onChanged.addListener(ch => { if (ch.task && live) mine(); });
mine();
}
