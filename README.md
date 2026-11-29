# Crimson Case

Game detektif kartu untuk 2–6 pemain. Server dan tampilan game ada dalam satu file `CrimsonCase.exe`. Pemain lain cukup membuka browser.

## Mode permainan

- **Imposter Perorangan** — minimal 3 pemain dan tepat 1 Imposter, tetapi semua pemain bersaing sendiri. Pemain terakhir yang bertahan menang; pemain mana pun juga menang langsung jika memecahkan kasus dengan benar.
- **Tim Detektif vs Imposter** — minimal 3 pemain, 1 Imposter melawan tim Detektif. Detektif menang dengan menuduh Imposter secara benar atau menebak kasus; Imposter menang dengan menebak kasus. Jumlah kartu Aksi lawan dan laporan aksi pengganggu dirahasiakan.
- **Tanpa Imposter** — minimal 2 pemain dan semua mendapat peran Detektif.

## Menjalankan (tanpa install apa pun)

1. Klik dua kali `dist/CrimsonCase.exe`.
2. Jendela hitam (server) muncul, lalu browser terbuka otomatis ke `http://localhost:3000`.
3. Buat ruangan, lalu tekan **Salin Link Undangan** dan kirim ke teman.
4. **Biarkan jendela hitam tetap terbuka** selama bermain. Menutupnya berarti mematikan game.

### Pertama kali dijalankan

- **"Windows protected your PC"** (SmartScreen): klik **More info → Run anyway**. Ini muncul karena file .exe belum ditandatangani secara digital.
- **Windows Defender Firewall**: centang **Private networks**, lalu klik **Allow access**. Tanpa ini, teman di Wi-Fi yang sama tidak bisa masuk.

### Bermain dengan teman

- Teman harus terhubung ke **Wi-Fi / jaringan yang sama** dengan komputer host.
- Link undangan otomatis memakai alamat Wi-Fi host, misalnya `http://192.168.1.5:3000/?room=AB12CD`. Alamat itu juga tertulis di jendela hitam.
- Teman cukup membuka link itu di browser, baik di HP maupun laptop. Mereka tidak perlu menjalankan .exe.
- Kalau port 3000 sedang dipakai program lain, server otomatis pindah ke 3001, 3002, dan seterusnya.


## Memakai gambar kartu sendiri

Saat pertama kali dijalankan, game membuat folder **`kartu`** di samping `CrimsonCase.exe`. Di dalamnya ada `DAFTAR-NAMA-FILE.txt` berisi nama file untuk ke-44 kartu ditambah punggung kartu.

1. Simpan gambar dengan nama sesuai daftar itu, misalnya `suspect_lydia_grey.png`, `aksi_investigasi.jpg`, atau `belakang.png`.
2. Format yang didukung: .png, .jpg, .jpeg, .webp, .gif, .svg. Rasio yang disarankan 5:7, misalnya 750 × 1050 piksel.
3. Muat ulang (refresh) halaman game. Tidak perlu menutup server atau membuat ulang .exe.

Kartu yang gambarnya belum ada tetap tampil memakai desain kartu remi bawaan.

## Untuk developer

Butuh Node.js 22 atau lebih baru.

```
npm install          # sekali saja
npm start            # jalankan server dari kode sumber (http://localhost:3000)
npm run build:exe    # buat ulang dist/CrimsonCase.exe
```

`build:exe` menjalankan `scripts/build-exe.mjs`:

1. **esbuild** menggabungkan `src/server/` beserta express dan ws menjadi `build/server.cjs`.
2. **pkg** membungkus file itu bersama Node.js 22 serta folder `public/` dan `src/shared/` menjadi satu file .exe.

Peringatan `Cannot resolve 'mod'` saat build berasal dari fitur template Express yang tidak dipakai, jadi aman diabaikan.

## Struktur

```
public/            tampilan game (HTML, CSS, JS) yang dibuka di browser
                   cards.css + js/cards.js = desain kartu remi mewah
src/server/        logika game dan server (Express + WebSocket)
src/shared/        data kartu dan aturan, dipakai server dan browser
scripts/           skrip pembuat .exe
tests/             pengujian logika game
dist/              hasil build: CrimsonCase.exe (+ folder kartu/ untuk gambar)
```

## PWA (bisa dipasang dari browser)

Crimson Case menyediakan manifest dan service worker agar aplikasi dapat dipasang dari browser pada alamat **HTTPS** atau `localhost`. Buka alamat server di browser Android/desktop, lalu pilih **Install app / Tambahkan ke layar utama**. Tampilan aplikasi tersimpan untuk dibuka kembali; permainan multiplayer tetap memerlukan server aktif dan koneksi jaringan.

Untuk meng-host game, jalankan server Node.js di layanan yang mendukung aplikasi Node dan WebSocket. GitHub Pages hanya menyajikan berkas statis, jadi tidak dapat menjalankan server permainan ini sendiri.

## Rilis sumber untuk GitHub

Unggah isi arsip `CrimsonCase-GitHub-PWA.zip` sebagai berkas proyek atau ekstrak lalu unggah/commit ke repositori. Arsip mencakup kode sumber, PWA, panduan, serta gambar kartu di `dist/kartu`; `node_modules`, hasil build sementara, dan EXE tidak disertakan. Untuk menjalankan dari sumber, gunakan langkah developer di atas.
