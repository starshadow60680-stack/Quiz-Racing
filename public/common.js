const AV = { rabbit: ['🐰', 'Kelinci'], tiger: ['🐯', 'Harimau'], squirrel: ['🐿️', 'Tupai'], chicken: ['🐔', 'Ayam'], horse: ['🐴', 'Kuda'], wolf: ['🐺', 'Serigala'], pig: ['🐷', 'Babi'], bear: ['🐻', 'Beruang'] };
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
async function post(url, body) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Gagal');
  return j;
}
function connect(url, onData, onStatus) { // SSE: tersambung ulang otomatis oleh browser
  const es = new EventSource(url);
  es.onmessage = e => onData(JSON.parse(e.data));
  es.onopen = () => onStatus(true);
  es.onerror = () => onStatus(false);
  return es;
}
// ---- Tahap 2: format waktu & papan peringkat (dipakai admin dan peserta) ----
const fmtT = ms => { if (ms == null) return '—'; const m = Math.floor(ms / 60000), s = Math.floor(ms % 60000 / 1000), t = Math.floor(ms % 1000); return `${m}:${String(s).padStart(2, '0')}.${String(t).padStart(3, '0')}`; };
function boardHTML(rows) { // rows sudah terurut dari server: benar terbanyak → waktu FINISH tercepat
  const M = ['🥇', '🥈', '🥉'];
  return '<div class="lb"><div class="lr hd"><span>#</span><span>Peserta</span><span class="okc">✓</span><span class="badc">✗</span><span>FINISH</span></div>' + rows.map(r =>
    `<div class="lr${r.me ? ' me' : ''}${r.rank <= 3 ? ' pod' : ''}"><span class="rk">${M[r.rank - 1] || r.rank}</span><span class="who"><i>${(AV[r.avatar] || ['🙂'])[0]}</i><span class="nw"><b>${esc(r.name)}</b>${r.me ? '<em>kamu</em>' : ''}</span></span><span class="okc">${r.correct}</span><span class="badc">${r.wrong}</span><span class="ft">${fmtT(r.finishAt)}</span></div>`).join('') + '</div>';
}
