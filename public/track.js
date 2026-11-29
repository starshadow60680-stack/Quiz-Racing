// track.js — lintasan balap (KHUSUS ADMIN, tampilan laptop).
// Satu baris = satu peserta = satu jalur: garis neon dari START ke FINISH, dibagi N segmen (N = jumlah soal).
// Baris diurutkan menurut peringkat LANGSUNG (server mengirim `players` sudah terurut, p.lp = posisi 1..n) dan
// berpindah dengan animasi saat peringkat berubah. Elemen dibuat sekali lalu hanya diubah (tidak pernah dibuat ulang / dipindah
// di DOM), sehingga gerak avatar tetap mulus dan kedipan segmen tidak ter-reset oleh data baru.
// Aturan posisi: pos = jumlah soal selesai. 0 = START, k = ujung segmen k, N = FINISH. Benar, salah, atau waktu habis sama-sama maju.
const Race = (() => {
  const VISIBLE = 12, MIN_RH = 46, MAX_RH = 84; // 12 baris pas di layar; peserta ke-13 dst. digulir
  const rows = new Map();
  let root, sc, hd, nums, body, empty, N = 0, rh = 56;
  const text = (el, v) => { v = String(v); if (el.textContent !== v) el.textContent = v; };
  const cls = (el, c, on) => { if (el.classList.contains(c) !== !!on) el.classList.toggle(c, !!on); };
  const phase = () => '-' + ((performance.now() % 333.33) | 0) + 'ms'; // semua segmen salah berkedip serempak

  function mount(el) {
    root = el;
    root.innerHTML = '<div class="sc"><div class="th"><span>#</span><span>Peserta</span><span class="okc">Benar</span><span class="badc">Salah</span><span>Selesai</span><span>Soal</span>'
      + '<div class="hn"><b class="s">START</b><div class="nums"></div><b class="f">FINISH</b></div></div><div class="rows"></div></div>';
    sc = root.querySelector('.sc'); hd = root.querySelector('.th'); nums = root.querySelector('.nums'); body = root.querySelector('.rows');
    empty = document.createElement('p'); empty.className = 'mu empty';
    if (window.ResizeObserver) new ResizeObserver(layout).observe(sc); else addEventListener('resize', layout);
    layout();
  }

  function layout() { // tinggi baris menyesuaikan tinggi layar agar 12 peserta terlihat sekaligus
    if (!sc) return;
    rh = Math.max(MIN_RH, Math.min(MAX_RH, Math.floor((sc.clientHeight - hd.offsetHeight) / VISIBLE)));
    root.style.setProperty('--rh', rh + 'px'); root.style.setProperty('--av', Math.min(34, Math.round(rh * .6)) + 'px');
    body.style.height = rows.size * rh + 'px';
    rows.forEach(place);
  }
  const place = L => { L.el.style.transform = `translateY(${L.idx * rh}px)`; };

  function header() { // nomor soal ada di kepala tabel (tidak pernah berkedip), sejajar dengan segmen tiap jalur
    nums.innerHTML = ''; root.style.setProperty('--n', N);
    for (let k = 1; k <= N; k++) { const b = document.createElement('b'); b.textContent = k; nums.append(b); }
  }
  function segs(L) {
    L.sgs.innerHTML = ''; L.segs = [];
    for (let k = 0; k < N; k++) { const s = document.createElement('i'); s.className = 'sg'; L.sgs.append(s); L.segs.push(s); }
    L.n = N;
  }
  function build(id) {
    const el = document.createElement('article'); el.className = 'row';
    el.innerHTML = '<span class="rk"></span><div class="who"><span class="e"></span><div class="nm"><b></b><small></small></div></div>'
      + '<b class="okc o"></b><b class="badc w"></b><span class="d"></span><span class="c"></span>'
      + '<div class="tk"><div class="ln"><div class="sgs"></div><div class="mk"><span></span></div></div></div>';
    const q = s => el.querySelector(s);
    const L = { id, el, rk: q('.rk'), e: q('.e'), nm: q('.nm b'), sm: q('.nm small'), o: q('.o'), w: q('.w'), d: q('.d'), c: q('.c'), ln: q('.ln'), sgs: q('.sgs'), av: q('.mk span'), segs: [], n: -1, idx: 0, lp: 0, pos: 0, fin: false };
    L.av.addEventListener('animationend', () => L.av.classList.remove('hop'));
    el.style.transition = 'none'; // penempatan pertama tanpa animasi
    body.append(el);
    return L;
  }

  function update(S) {
    const ps = S.players, running = S.status === 'running' || S.status === 'paused';
    if (S.questions !== N) { N = S.questions; header(); rows.forEach(L => segs(L)); }
    if (!ps.length || !N) {
      rows.forEach(L => L.el.remove()); rows.clear(); body.style.height = '';
      text(empty, N ? 'Belum ada peserta. Bagikan QR atau link (tombol Gabung & Soal).' : 'Belum ada soal. Muat soal lebih dulu (tombol Gabung & Soal).');
      if (!empty.isConnected) body.append(empty); return;
    }
    empty.remove(); layout();
    const seen = new Set();
    ps.forEach((p, k) => { // `ps` sudah terurut menurut peringkat langsung
      seen.add(p.id);
      let L = rows.get(p.id); const isNew = !L;
      if (isNew) { L = build(p.id); rows.set(p.id, L); }
      if (L.n !== N) segs(L);
      const fin = p.fin != null, lp = p.lp || k + 1, rose = !isNew && lp < L.lp;
      // peringkat & perpindahan baris (animasi geser)
      L.idx = lp - 1; L.lp = lp; place(L);
      if (isNew) { void L.el.offsetWidth; L.el.style.transition = ''; }
      if (rose) { L.el.classList.remove('up'); void L.el.offsetWidth; L.el.classList.add('up'); }
      text(L.rk, lp); L.rk.dataset.r = lp <= 3 ? lp : '';
      // identitas & statistik
      text(L.e, (AV[p.avatar] || ['🙂'])[0]); text(L.nm, p.name);
      const state = fin ? 'fin' : running ? 'play' : 'ready';
      text(L.sm, fin ? 'SELESAI ' + fmtT(p.fin) : (state === 'play' ? 'Bermain' : 'Siap') + (p.online ? '' : ' · offline'));
      L.sm.dataset.s = state; L.sm.dataset.on = p.online ? 1 : 0;
      text(L.o, p.correct); text(L.w, p.wrong); text(L.d, `${p.pos}/${N}`); text(L.c, running && p.cur != null ? p.cur : '—');
      // segmen: ok = garis cyan, no = garis merah berkedip (angka tidak ikut), cur = soal yang sedang dikerjakan
      L.segs.forEach((s, i) => {
        const r = p.res[i];
        cls(s, 'ok', r === true); cls(s, 'cur', running && !fin && i === p.pos);
        if (r === false && !s.classList.contains('no')) s.style.setProperty('--ph', phase());
        cls(s, 'no', r === false);
      });
      // karakter: maju mengikuti progres peserta itu sendiri
      if (isNew) { L.av.style.transition = 'none'; L.ln.style.setProperty('--p', N ? p.pos / N : 0); void L.av.offsetWidth; L.av.style.transition = ''; }
      else L.ln.style.setProperty('--p', N ? p.pos / N : 0);
      const moved = !isNew && (p.pos !== L.pos || fin !== L.fin);
      L.pos = p.pos; L.fin = fin;
      if (moved) { L.av.classList.remove('hop'); void L.av.offsetWidth; L.av.classList.add('hop'); }
      text(L.av, (AV[p.avatar] || ['🙂'])[0]); cls(L.el, 'done', fin);
    });
    rows.forEach((L, id) => { if (!seen.has(id)) { L.el.remove(); rows.delete(id); } });
    body.style.height = rows.size * rh + 'px';
  }
  return { mount, update };
})();
