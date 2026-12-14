# 🥊 Duel Oktagon — Game Duel MMA 3D Online

Website game duel MMA 3D yang bisa dimainkan banyak orang secara online, langsung dari browser (PC maupun HP).
Pemain yang sedang online dipertemukan **secara acak**, lalu bertarung satu lawan satu di dalam oktagon.

## Fitur

- **Matchmaking acak**: klik *Cari Lawan Acak*, server memasangkan dua pemain yang sedang menunggu.
- **Main dengan teman**: buat room, bagikan kode 4 huruf, teman masuk pakai kode itu.
- **Latihan vs bot** (Mudah / Sedang / Sulit) — jalan sepenuhnya di browser, tanpa server.
- **6 petarung 3D original** yang dibuat dari nol (tanpa file model): Garuda, Banteng, Kilat, Macan, Badai, Srikandi. Masing-masing punya statistik dan keahlian sendiri.
- **Sistem tarung ala MMA**: jab, straight, hook, uppercut, tendangan, takedown + ground-and-pound, blok, menghindar, counter, stamina, knockdown, KO/TKO.
- **3 ronde × 60 detik** + **3 juri** dengan sistem poin 10-9 (keputusan bulat / terbelah / mayoritas / seri).
- Tanding ulang (rematch), menang WO kalau lawan kabur, papan peringkat, indikator ping.
- Kontrol **keyboard** dan **layar sentuh** (joystick + tombol), efek suara sintetis, penonton yang bersorak.
- **Server otoritatif** (anti-curang): simulasi berjalan di server 60×/detik, klien hanya mengirim input.

## 1. Menjalankan di komputer sendiri

Butuh **Node.js 18 atau lebih baru** (https://nodejs.org).

```bash
npm install
npm start
```

Buka **http://localhost:3000**. Untuk mencoba mode online sendirian, buka dua tab/jendela browser lalu klik *Cari Lawan Acak* di keduanya.

**Main bareng di WiFi yang sama:** cari IP laptop (Windows: `ipconfig`, Mac/Linux: `ip a` atau `ifconfig`), lalu teman membuka `http://IP-LAPTOP:3000` (contoh `http://192.168.1.10:3000`). Izinkan Node.js di firewall bila diminta.

## 2. Online cepat tanpa deploy (Cloudflare Quick Tunnel)

Cara tercepat agar teman dari mana saja bisa ikut main, tanpa akun:

1. Install `cloudflared`: https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/
2. Jalankan server (`npm start`), lalu di terminal lain:
   ```bash
   cloudflared tunnel --url http://localhost:3000
   ```
3. Bagikan link `https://xxxx.trycloudflare.com` yang muncul.

Catatan: link hanya hidup selama laptop & perintah itu berjalan, tidak ada jaminan uptime, dan dibatasi 200 request bersamaan. Cocok untuk tes, bukan untuk permanen.

## 3. Deploy permanen gratis (Render)

1. Upload folder proyek ini ke repository GitHub (folder `node_modules` tidak perlu diupload).
2. Daftar di https://render.com → **New → Web Service** → pilih repo tersebut.
3. Isi:
   - **Runtime**: Node
   - **Build Command**: `npm install`
   - **Start Command**: `npm start`
   - **Instance Type**: Free
4. Klik **Deploy**. Setelah selesai, website online di `https://nama-app.onrender.com`.

Proyek ini juga menyertakan `render.yaml`, jadi bisa memakai **New → Blueprint** agar pengaturan terisi otomatis.

Hal yang perlu diketahui tentang paket gratis Render:
- Server "tidur" setelah 15 menit tanpa trafik, dan butuh sekitar 1 menit untuk bangun saat ada pengunjung baru.
- Papan peringkat disimpan di memori, jadi akan kosong lagi setiap server restart/tidur.

**Alternatif lain:** Railway, Fly.io, Koyeb, atau VPS sendiri. Semuanya bisa memakai `Dockerfile` yang disertakan:

```bash
docker build -t duel-oktagon .
docker run -p 3000:3000 duel-oktagon
```

Port bisa diatur lewat variabel lingkungan `PORT` (otomatis diisi oleh kebanyakan hosting).

> ⚠️ Hosting **statis** (GitHub Pages, Netlify static, Vercel static) **tidak bisa** menjalankan mode online karena butuh server Node.js yang terus hidup. Di hosting statis, game otomatis berjalan dalam mode offline (latihan vs bot saja).

## 4. Cara main

| Tombol | Aksi |
|---|---|
| `W A S D` / panah | Gerak. Petarungmu selalu di kiri layar: **D = maju ke lawan**, A = mundur, W/S = geser ke samping (memutar) |
| `J` | Jab — cepat, ringan, bisa disambung kombo |
| `K` | Straight — kuat, jangkauan jauh |
| `L` | Hook — berat, jarak dekat |
| `U` | Uppercut — pukulan terberat |
| `I` | Tendangan — jangkauan terjauh |
| `O` | Takedown — menembus blok, lanjut ground-and-pound |
| `Spasi` (tahan) | Blok |
| `Shift` | Menghindar (tahan W/S untuk menghindar ke samping) |
| `T` | Taunt (pamer) — mengisi stamina, tapi terbuka diserang |
| `Esc` | Keluar dari duel |

Di HP: joystick muncul di mana pun jempol kiri menyentuh, tombol serangan di kanan. Main dalam posisi layar mendatar.

**Strategi singkat**
- Blok menahan pukulan dan tendangan tapi menguras stamina. Kalau stamina habis saat blok, **guard pecah**.
- Takedown mengalahkan blok, tapi lambat. Pukulan yang mendarat saat lawan ancang-ancang takedown akan menggagalkannya.
- Memukul lawan yang sedang ancang-ancang menyerang = **COUNTER** (damage ekstra).
- Kombo beruntun membuat lawan pusing → **knockdown**. Knockdown saat HP ≤ 30% = **KO**.
- Ditindih lawan? Tekan tombol serang berkali-kali untuk lolos lebih cepat.

## 5. Struktur proyek

```
duel-oktagon/
├── server.js            # Express + Socket.IO: matchmaking, room, game loop 60 Hz
├── shared/              # dipakai server DAN browser (satu sumber kebenaran)
│   ├── config.js        # roster petarung, statistik, data serangan, aturan ronde
│   ├── sim.js           # simulasi pertarungan deterministik + sistem juri
│   ├── bot.js           # AI lawan (3 tingkat kesulitan)
│   └── protocol.js      # format paket jaringan ringkas
├── public/
│   ├── index.html       # semua layar UI (lobby, HUD, hasil, dll.)
│   ├── css/style.css
│   └── js/
│       ├── main.js        # alur aplikasi, kamera, HUD, event
│       ├── game.js        # LocalGame (vs bot) & NetGame (online)
│       ├── fighterModel.js# model 3D prosedural + rig + inverse kinematics
│       ├── poses.js       # animasi prosedural tiap gerakan
│       ├── arena.js       # oktagon, lampu, penonton, partikel
│       ├── input.js       # keyboard & kontrol sentuh
│       └── audio.js       # efek suara Web Audio
├── tests/               # uji simulasi & uji server (npm test)
├── Dockerfile, render.yaml
└── package.json
```

### Cara kerja netcode

1. Klien mengirim input (gerak, blok, serangan) **60× per detik** ke server.
2. Server menjalankan simulasi resmi di `shared/sim.js` dan mengirim **snapshot 30× per detik**.
3. Klien **memprediksi** gerakan petarungnya sendiri secara instan (client-side prediction), lalu mencocokkan ulang dengan snapshot server (reconciliation). Hasilnya kontrol terasa responsif walau ada ping.
4. Petarung lawan ditampilkan dengan **interpolasi** sedikit di belakang waktu server agar halus.
5. Damage, KO, dan hasil pertandingan hanya ditentukan server, jadi pemain tidak bisa curang dengan mengubah kode di browser.

## 6. Kustomisasi

- **Tambah / ubah petarung**: edit array `FIGHTERS` di `shared/config.js`. Statistik (`hp`, `power`, `speed`, dll.) dan tampilan (`look`: warna kulit, tinggi, otot, gaya rambut, jenggot, motif celana, warna sarung tangan) bisa diatur tanpa menyentuh kode 3D.
- **Aturan**: durasi ronde, jumlah ronde, batas pusing/knockdown ada di objek `RULES`.
- **Serangan**: damage, kecepatan (startup/active/recovery), jangkauan ada di objek `MOVES`.

Setelah mengubah keseimbangan, jalankan `npm test`. Uji ini memainkan ratusan duel bot-vs-bot dan menampilkan persentase menang tiap petarung.

## 7. Pengujian

```bash
npm test
```

- `tests/sim-test.js`: 360+ duel bot-vs-bot (cek stabilitas, durasi rata-rata, keseimbangan petarung, jalur keputusan juri).
- `tests/server-test.js`: menyalakan server, lalu menguji matchmaking acak, laju snapshot, menang WO, room privat, duel penuh sampai keputusan juri, rematch, dan putus koneksi.

## Lisensi

Kode proyek: MIT. Memakai [Three.js](https://threejs.org) (MIT), [Socket.IO](https://socket.io) (MIT), dan [Express](https://expressjs.com) (MIT). Semua karakter, arena, dan suara dibuat secara prosedural oleh kode, tanpa aset pihak ketiga.
