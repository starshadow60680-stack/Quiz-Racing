# Quiz Racing — Tahap 1 + 2 (admin laptop, peserta HP)

Tanpa dependensi, cukup Node 18+.

## Menjalankan
```
node server.js
```
Terminal menampilkan **link admin** (`/admin?key=…`) dan link peserta. Peserta memindai QR / membuka link peserta, admin menekan START.
Contoh 12 soal ada di `questions.contoh-12.json` (tempel isinya ke kotak "Soal" di admin, lalu "Muat soal").

Variabel opsional: `PORT`, `ADMIN_KEY` (kunci admin tetap), `PUBLIC_URL` (alamat publik untuk QR), `DATA_DIR` (folder state.json).

## Aturan Tahap 2
- **Admin = laptop, peserta = HP.** Lintasan dan posisi pemain **hanya dikirim server ke admin**. Peserta hanya menerima data dirinya sendiri; papan peringkat baru dikirim setelah semua selesai.
- **Lintasan = satu garis neon per peserta**, START di kiri, FINISH di kanan, dibagi N segmen (N = jumlah soal). Nomor soal ada di kepala tabel dan tidak pernah berkedip.
- **Jalur bergantian secara langsung.** Baris peserta otomatis naik/turun (animasi geser) mengikuti rekor saat itu. Layar laptop menampilkan 12 peserta teratas sekaligus; peserta ke-13 dst. digulir.
- 1 soal selesai = maju 1 segmen (benar, salah, atau waktu habis). Posisi 0 = START, posisi N = FINISH. Peserta yang belum menjawab tidak bergerak; tidak ada yang mengikuti yang tercepat.
- Soal salah/waktu habis → **garis segmen itu** berkedip merah 3×/detik. Tercatat permanen sampai reset. Garis cyan = benar, garis biru = soal yang sedang dikerjakan.
- **Peringkat akhir**: jawaban benar terbanyak → waktu FINISH tercepat (saat soal terakhir selesai, jam permainan, berhenti saat pause) → urutan bergabung.
- **Urutan langsung (selama balapan)**: jawaban benar terbanyak → yang sudah FINISH & tercepat → yang lebih dulu mencapai jumlah benar itu → yang lebih jauh progresnya → urutan bergabung. Setelah semua selesai, susunan jalur sama persis dengan papan akhir.

## Menguji
```
npm test                                   # ± 1 menit; 6 peserta kecepatan berbeda, 76 pemeriksaan
node server.js                             # terminal 1 (catat ADMIN KEY di terminal)
node test/bots.js 14 --key=KUNCI_ADMIN     # terminal 2: 14 peserta tiruan, soal contoh-12 dimuat, START otomatis
```
Buka link admin di laptop dan lihat jalur saling menyalip. Tanpa `--key`, bot hanya bergabung dan START ditekan manual di admin.
Manual dengan HP: buka link peserta di beberapa HP/tab, jawab dengan kecepatan berbeda, sengaja salah di soal tertentu, biarkan satu soal habis waktu.

## Perubahan Tahap 2
| Berkas | Perubahan |
|---|---|
| `server.js` | `finishAt` (waktu FINISH presisi), `ranked()` (papan akhir), `liveOrder()` + `lp` (urutan jalur langsung; array `players` admin sudah terurut), `lastOkAt`, `playerView.board` hanya saat `finished`, `DATA_DIR` |
| `public/track.js` | Lintasan neon: baris dibuat sekali per peserta dan digeser dengan `translateY` (animasi salin posisi), avatar bergerak dengan CSS transition, segmen salah berkedip tanpa ter-reset |
| `public/admin.html` | Tata letak laptop: bilah kontrol di atas, lintasan memenuhi layar, panel QR/soal di samping (terbuka saat lobi), tab Lintasan / Papan peringkat akhir |
| `public/player.html`, `common.js` | Papan peringkat lengkap untuk peserta; `fmtT()`, `boardHTML()`; viewport HP (poni, gesture bar) |
| `public/style.css` | Gaya neon lintasan, papan peringkat besar untuk admin, tombol jawaban lebih besar untuk HP |
| `test/simulate.js`, `test/bots.js` | Uji integrasi multi-peserta (termasuk urutan langsung) dan pembangkit peserta tiruan |

## Deploy (agar bisa dibuka dari HP lain lewat internet)
Ini server Node (bukan situs statis), jadi perlu hosting yang menjalankan Node dengan koneksi panjang (SSE): Render, Railway, Fly.io, atau VPS.
- Start command: `node server.js` — port diambil dari `PORT` otomatis.
- Set `ADMIN_KEY` (rahasia, agar link admin tidak berubah) dan `PUBLIC_URL` (mis. `https://nama-app.onrender.com`).
- Jalankan **satu instance saja** (state ada di memori server). Paket gratis yang "tertidur" perlu dibuka 1–2 menit sebelum acara.
