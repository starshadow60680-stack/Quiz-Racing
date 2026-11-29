'use strict';
// Quiz Racing — Tahap 1 + 2. Tanpa dependensi: cukup `node server.js` (Node 18+).
// Server = satu-satunya sumber kebenaran (timer, jawaban, progres, peringkat). Klien hanya menampilkan.
// Tahap 2: lintasan & posisi pemain HANYA dikirim ke admin; peserta baru menerima papan peringkat setelah status 'finished'.
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const PORT = +process.env.PORT || 3000;
const PUB = path.join(__dirname, 'public'), DATA = process.env.DATA_DIR || path.join(__dirname, 'data'), FILE = path.join(DATA, 'state.json');
const COUNTDOWN_MS = 5000, FEEDBACK_MS = 1500, MAX_LIMIT_S = 10;
const AVATARS = ['rabbit', 'tiger', 'squirrel', 'chicken', 'horse', 'wolf', 'pig', 'bear'];

// Tipe soal. Tambah tipe baru di sini: valid = cek format soal, accepts = cek format jawaban, check = benar/salah.
const TYPES = {
  mcq: {
    valid: q => Array.isArray(q.options) && q.options.length > 1 && Number.isInteger(q.answer) && q.answer >= 0 && q.answer < q.options.length,
    accepts: (q, a) => Number.isInteger(a) && a >= 0 && a < q.options.length,
    check: (q, a) => a === q.answer,
  },
};
const rid = n => crypto.randomBytes(n).toString('hex');
const fresh = () => ({ qi: 0, phase: 'q', qStart: 0, fbEnd: 0, score: 0, answers: [], last: null, done: false, finishAt: null, lastOkAt: null });

// ---------- State (satu ruang) ----------
let R = { key: rid(4), status: 'lobby', questions: [], players: {}, clockBase: 0, runSince: null, countdownEnd: 0 };
let cdTimer = null;
// Jam permainan: berhenti saat pause, sehingga semua timer otomatis ikut berhenti.
const now = () => R.clockBase + (R.runSince ? Date.now() - R.runSince : 0);

function normalize(arr) {
  if (!Array.isArray(arr) || !arr.length) throw new Error('Soal harus berupa array JSON yang tidak kosong');
  return arr.map((q, i) => {
    const t = q.type || 'mcq';
    if (!TYPES[t]) throw new Error(`Soal ${i + 1}: tipe "${t}" belum didukung`);
    if (!q.text || !TYPES[t].valid(q)) throw new Error(`Soal ${i + 1}: format tidak valid`);
    return { ...q, type: t, id: q.id ?? i + 1, limit: Math.min(+q.time || MAX_LIMIT_S, MAX_LIMIT_S) * 1000 };
  });
}

try { R = { ...R, ...JSON.parse(fs.readFileSync(FILE, 'utf8')) }; } catch {}
if (R.status === 'countdown') R.status = 'lobby';
if (R.status === 'running') R.status = 'paused'; // server restart = dijeda, admin tinggal LANJUTKAN
R.runSince = null;
if (process.env.ADMIN_KEY) R.key = process.env.ADMIN_KEY;
if (!R.questions.length) try { R.questions = normalize(JSON.parse(fs.readFileSync(path.join(__dirname, 'questions.json'), 'utf8'))); } catch (e) { console.log('questions.json:', e.message); }

let st = 0;
const saveSoon = () => { if (st) return; st = setTimeout(() => { st = 0; try { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(FILE + '.tmp', JSON.stringify({ ...R, clockBase: now(), runSince: null })); fs.renameSync(FILE + '.tmp', FILE); } catch (e) { console.error('save:', e.message); } }, 500); };

// ---------- Tampilan state (jawaban benar tidak pernah dikirim sebelum peserta menjawab) ----------
const getP = id => (Object.hasOwn(R.players, id) ? R.players[id] : null);
const pub = ({ answer, ...q }) => q;
const clients = new Set();
const online = id => [...clients].some(c => c.pid === id);
const lanUrls = () => process.env.PUBLIC_URL ? [process.env.PUBLIC_URL.replace(/\/$/, '')]
  : Object.values(os.networkInterfaces()).flat().filter(i => i && (i.family === 'IPv4' || i.family === 4) && !i.internal).map(i => `http://${i.address}:${PORT}`);

// Peringkat: (1) jawaban benar terbanyak, (2) waktu FINISH tercepat, (3) urutan bergabung. Seri penuh = peringkat sama.
const finishOf = p => p.finishAt ?? (p.done ? p.doneAt ?? null : null); // fallback untuk state.json lama (Tahap 1)
function ranked() {
  const rows = Object.values(R.players).map((p, i) => ({ id: p.id, name: p.name, avatar: p.avatar, correct: p.score, wrong: p.answers.length - p.score, finishAt: finishOf(p), i }));
  rows.sort((a, b) => b.correct - a.correct || (a.finishAt ?? Infinity) - (b.finishAt ?? Infinity) || a.i - b.i);
  rows.forEach((r, k) => { const q = rows[k - 1]; r.rank = q && q.correct === r.correct && q.finishAt === r.finishAt ? q.rank : k + 1; });
  return rows;
}
// Papan akhir dibuat per penerima; id/pid peserta TIDAK ikut dikirim (pid = kunci jawaban), hanya penanda `me`.
const boardFor = pid => R.status === 'finished' ? ranked().map(({ id, i, ...r }) => ({ ...r, me: id === pid })) : undefined;

function playerView(p) {
  const v = { status: R.status, name: p.name, avatar: p.avatar, total: R.questions.length, qi: p.qi, score: p.score, done: p.done, countdownMs: Math.max(0, R.countdownEnd - Date.now()) };
  if (R.status === 'finished') v.board = boardFor(p.id);
  if ((R.status === 'running' || R.status === 'paused') && !p.done) {
    const q = R.questions[p.qi];
    v.q = pub(q); v.phase = p.phase;
    if (p.phase === 'q') v.remainingMs = Math.max(0, q.limit - (now() - p.qStart)); else v.fb = p.last;
  }
  return v;
}
// Peringkat LANGSUNG (khusus admin, berubah setiap ada jawaban): benar terbanyak -> sudah FINISH & FINISH tercepat -> lebih cepat mencapai
// jumlah benar saat ini -> lebih jauh progresnya -> urutan bergabung. Setelah semua selesai, urutan ini sama dengan papan akhir.
const lastOk = p => p.lastOkAt ?? Infinity;
function liveOrder() {
  return Object.values(R.players).map((p, i) => ({ p, i })).sort((a, b) =>
    b.p.score - a.p.score || (finishOf(a.p) ?? Infinity) - (finishOf(b.p) ?? Infinity) || lastOk(a.p) - lastOk(b.p) ||
    b.p.answers.length - a.p.answers.length || a.i - b.i).map(x => x.p);
}
// Data lintasan (khusus admin): pos = soal selesai (= posisi), res[k] = true/false/null untuk SEGMEN soal ke-(k+1),
// cur = soal yang sedang dikerjakan, fin = waktu FINISH (ms jam permainan) atau null, lp = posisi peringkat langsung (1 = terdepan).
// Array `players` dikirim SUDAH TERURUT menurut peringkat langsung.
function adminView() {
  const N = R.questions.length;
  return { status: R.status, questions: N, urls: lanUrls(), board: boardFor(null),
    players: liveOrder().map((p, k) => {
      const res = Array(N).fill(null), fin = finishOf(p);
      for (const a of p.answers) if (a.qi < N) res[a.qi] = a.correct;
      return { id: p.id, name: p.name, avatar: p.avatar, answered: p.answers.length, correct: p.score, wrong: p.answers.length - p.score, done: p.done, online: online(p.id),
        pos: Math.min(p.answers.length, N), res, fin, lp: k + 1, cur: fin == null ? Math.min(p.answers.length + 1, N) : null };
    }) };
}
function send(c) {
  const p = c.admin ? null : getP(c.pid);
  c.res.write(`data: ${JSON.stringify(c.admin ? adminView() : p ? playerView(p) : { unknown: true })}\n\n`);
}
const pushPlayer = p => { for (const c of clients) if (!c.admin && c.pid === p.id) send(c); };
const pushAll = () => clients.forEach(send);
let at = 0;
const schedAdmin = () => { if (!at) at = setTimeout(() => { at = 0; for (const c of clients) if (c.admin) send(c); }, 250); };
setInterval(() => clients.forEach(c => c.res.write(':\n\n')), 15000);

// ---------- Mesin permainan ----------
function resolve(p, picked, timeout) {
  const q = R.questions[p.qi], t = now();
  const ok = !timeout && TYPES[q.type].check(q, picked);
  p.answers.push({ qi: p.qi, picked: timeout ? null : picked, correct: ok, ms: Math.min(t - p.qStart, q.limit) });
  if (ok) { p.score++; p.lastOkAt = t; } // waktu jawaban benar terakhir = tiebreak peringkat langsung
  // Waktu FINISH = saat soal terakhir selesai (jam permainan, berhenti saat pause). Waktu habis memakai batas soal yang tepat, bukan detak server.
  if (p.answers.length >= R.questions.length) p.finishAt = timeout ? p.qStart + q.limit : t;
  p.phase = 'fb'; p.fbEnd = (timeout ? p.qStart + q.limit : t) + FEEDBACK_MS;
  p.last = { correct: ok, picked: timeout ? null : picked, answer: q.answer, timeout: !!timeout };
}
function next(p, t) {
  p.qi++;
  if (p.qi >= R.questions.length) { p.done = true; p.doneAt = t; } else { p.phase = 'q'; p.qStart = t; }
}
function checkFinish() {
  const ps = Object.values(R.players);
  if (R.status === 'running' && ps.length && ps.every(p => p.done)) { R.clockBase = now(); R.runSince = null; R.status = 'finished'; pushAll(); }
}
function begin() {
  R.status = 'running'; R.clockBase = 0; R.runSince = Date.now();
  for (const p of Object.values(R.players)) Object.assign(p, fresh());
  pushAll(); saveSoon();
}
setInterval(() => { // detak: menangani waktu habis & lanjut soal berikutnya
  if (R.status !== 'running') return;
  const t = now(); let changed = false;
  for (const p of Object.values(R.players)) {
    if (p.done) continue;
    let c = false;
    if (p.phase === 'q' && t - p.qStart >= R.questions[p.qi].limit) { resolve(p, null, true); c = true; }
    if (p.phase === 'fb' && t >= p.fbEnd) { next(p, t); c = true; }
    if (c) { changed = true; pushPlayer(p); }
  }
  if (changed) { checkFinish(); schedAdmin(); saveSoon(); }
}, 200);

const A = { // aksi admin
  questions(b) { if (R.status !== 'lobby') throw new Error('Soal hanya bisa dimuat saat lobi'); R.questions = normalize(b.questions); },
  start() {
    if (R.status !== 'lobby') throw new Error('Permainan sudah dimulai');
    if (!R.questions.length) throw new Error('Belum ada soal');
    if (!Object.keys(R.players).length) throw new Error('Belum ada peserta');
    R.status = 'countdown'; R.countdownEnd = Date.now() + COUNTDOWN_MS; cdTimer = setTimeout(begin, COUNTDOWN_MS);
  },
  pause() { if (R.status !== 'running') throw new Error('Hanya bisa dijeda saat permainan berjalan'); R.clockBase = now(); R.runSince = null; R.status = 'paused'; },
  resume() { if (R.status !== 'paused') throw new Error('Permainan tidak sedang dijeda'); R.runSince = Date.now(); R.status = 'running'; },
  reset(b) {
    clearTimeout(cdTimer); R.status = 'lobby'; R.clockBase = 0; R.runSince = null;
    if (b.clearPlayers) R.players = {}; else for (const p of Object.values(R.players)) Object.assign(p, fresh());
  },
};

// ---------- HTTP ----------
const json = (res, code, o) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
const body = req => new Promise((ok, no) => { let s = ''; req.on('data', d => { s += d; if (s.length > 2e6) req.destroy(); }); req.on('end', () => { try { ok(s ? JSON.parse(s) : {}); } catch { no(new Error('JSON tidak valid')); } }); });
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript' };

async function api(req, res, p, u) {
  const b = await body(req);
  if (p === '/api/join') {
    const name = String(b.name || '').trim().slice(0, 20);
    if (!name) throw new Error('Nama wajib diisi');
    if (!AVATARS.includes(b.avatar)) throw new Error('Pilih avatar');
    let pl = getP(b.pid);
    if (pl) { if (R.status === 'lobby') Object.assign(pl, { name, avatar: b.avatar }); }
    else {
      if (R.status !== 'lobby') throw new Error('Permainan sudah dimulai, tidak bisa bergabung');
      const id = rid(6); pl = R.players[id] = { id, name, avatar: b.avatar, ...fresh() };
    }
    schedAdmin(); saveSoon(); return json(res, 200, { pid: pl.id });
  }
  if (p === '/api/answer') {
    const pl = getP(b.pid);
    if (!pl) throw new Error('Peserta tidak dikenal');
    if (R.status !== 'running' || pl.done || pl.phase !== 'q' || b.qi !== pl.qi) throw new Error('Jawaban ditolak');
    const q = R.questions[pl.qi];
    if (now() - pl.qStart >= q.limit) throw new Error('Waktu habis');
    if (!TYPES[q.type].accepts(q, b.picked)) throw new Error('Jawaban tidak valid');
    resolve(pl, b.picked, false); pushPlayer(pl); schedAdmin(); saveSoon();
    return json(res, 200, { ok: true });
  }
  if (p.startsWith('/api/admin/')) {
    if (u.searchParams.get('key') !== R.key) return json(res, 403, { error: 'Kunci admin salah' });
    const name = p.slice(11);
    if (!Object.hasOwn(A, name)) return json(res, 404, { error: 'Tidak ada' });
    A[name](b); pushAll(); saveSoon(); return json(res, 200, { ok: true });
  }
  json(res, 404, { error: 'Tidak ada' });
}

function serve(res, p) {
  if (p === '/') p = '/player.html'; else if (p === '/admin') p = '/admin.html';
  const f = path.normalize(path.join(PUB, p));
  if (!f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('Not found'); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  fs.createReadStream(f).pipe(res);
}

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'), p = u.pathname;
  try {
    if (p === '/api/events') {
      const key = u.searchParams.get('key');
      if (key !== null && key !== R.key) return json(res, 403, { error: 'Kunci admin salah' });
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      const c = { res, admin: key !== null, pid: u.searchParams.get('pid') };
      clients.add(c); send(c); schedAdmin();
      return req.on('close', () => { clients.delete(c); schedAdmin(); });
    }
    if (req.method === 'POST' && p.startsWith('/api/')) return await api(req, res, p, u);
    serve(res, p);
  } catch (e) { json(res, 400, { error: e.message }); }
}).listen(PORT, '0.0.0.0', () => {
  console.log(`\nQuiz Racing berjalan di port ${PORT}`);
  console.log(`Admin   : http://localhost:${PORT}/admin?key=${R.key}`);
  lanUrls().forEach(x => console.log(`Peserta : ${x}/`));
});
