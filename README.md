# JURNAL LIBURAN MA'HAD AN-NAMA'

Aplikasi web untuk mengelola kegiatan santri selama liburan di Ma'had An-Nama', mencakup pengaturan periode fleksibel, pembagian tugas per kelas, pengumpulan jurnal harian (checklist, foto terkompresi, voice note, tautan video, dan input teks), penilaian otomatis berbasis server, laporan perkembangan harian dan periode, monitoring admin, ekspor CSV/Excel/PDF, serta leaderboard santri.

---

## Fitur Utama

1. **Login Sederhana Orang Tua (Mobile-First)**
   - Dropdown Nama Lengkap Ananda + pengisian kelas otomatis.
   - Opsi *Nama Lainnya* (dapat diaktifkan/nonaktifkan oleh admin).
   - Sesi dibatasi di server menggunakan token HMAC Bearer sehingga bukti foto dan rekaman suara antar santri tetap terlindungi.

2. **Manajemen Periode & Tugas Harian Berbasis Kelas**
   - Periode liburan dapat dibuat berulang (Draft, Aktif, Selesai, Arsip) tanpa menimpa arsip periode lama.
   - Pembagian tugas menggunakan daftar checkbox kelas penerima (*DIBAGIKAN UNTUK KELAS*). Tugas yang tidak dibagikan ke suatu kelas tidak muncul dan tidak dihitung dalam progres kelas tersebut.
   - Dukungan detail Hadits Arba'in dan daftar Kosakata Bahasa Arab.

3. **Sistem Penilaian Otomatis (Server-Authoritative)**
   - **Nilai Dasar Tugas** = `100% / jumlah tugas kelas pada hari tersebut`.
   - **Realisasi < Target** = `0%`.
   - **Realisasi = Target** = Nilai Dasar.
   - **Realisasi > Target** = Nilai Dasar + Bonus Default (`+10` poin persentase, diberikan satu kali per tugas yang melampaui target).
   - **Pemisahan Indikator**:
     - *Progres Penyelesaian*: Maksimal `100%` (`jumlah tugas selesai / jumlah tugas dibagikan x 100%`).
     - *Skor Prestasi*: Total nilai dasar + total bonus (dapat melebihi `100`).

4. **Portal Admin Lengkap**
   - Dashboard dengan 10 metrik KPI, 4 grafik analisis, dan filter periode/kelas.
   - Import CSV massal (`nama_lengkap,kelas`) dengan validasi kolom, deteksi duplikasi, preview data, dan laporan baris gagal, serta Download Template & Export CSV.
   - Monitoring jurnal, verifikasi bukti foto/audio/video/teks, dan ekspor CSV, Excel (`.xlsx`), dan PDF.

---

## Langkah Push ke GitHub

Jalankan perintah berikut di folder root proyek:

```bash
git init
git add .
git commit -m "Initial release Jurnal Liburan Ma'had An-Nama'"
git branch -M main
git remote add origin https://github.com/<username>/<nama-repo>.git
git push -u origin main
```

---

## Langkah Deploy di Cloudflare Pages (Siap Running)

Proyek ini sudah dilengkapi **Cloudflare Pages Functions** (`functions/api/[[path]].ts`) dan `wrangler.toml` yang terhubung ke **Cloudflare D1** (otomatis membuat tabel dan data awal saat pertama kali diakses).

### 1. Buat Database Cloudflare D1
1. Masuk ke [Cloudflare Dashboard](https://dash.cloudflare.com/).
2. Buka menu **Storage & Databases -> D1 SQL Database -> Create**.
3. Beri nama misalnya `jurnal-liburan-db`, pilih lokasi terdekat (mis. **APAC**), lalu klik **Create**.

### 2. Hubungkan GitHub ke Cloudflare Pages
1. Buka **Compute (Workers & Pages) -> Create -> Pages -> Connect to Git**.
2. Pilih repository GitHub Anda, lalu klik **Begin setup**.
3. Isi pengaturan build:
   - **Framework preset**: `None` (atau `Vite`)
   - **Build command**: `npm run build`
   - **Build output directory**: `dist`
4. Klik **Save and Deploy** (deploy pertama mungkin memberi pesan agar binding `DB` ditambahkan terlebih dahulu).

### 3. Pasang Binding Database (`DB`)
1. Buka proyek Pages Anda -> **Settings -> Bindings -> Add**.
2. Pilih **D1 database**:
   - **Variable name**: `DB` (wajib persis huruf besar `DB`)
   - **D1 database**: pilih `jurnal-liburan-db`
   - Simpan (untuk Production dan Preview).
3. *(Opsional)* Untuk menyimpan foto/rekaman suara di R2 alih-alih D1: buat bucket R2 lalu tambahkan binding **R2 bucket** dengan Variable name `EVIDENCE_BUCKET`. Jika tidak ditambahkan, bukti tetap tersimpan otomatis di D1.
4. *(Opsional)* Di **Settings -> Variables and Secrets**, Anda dapat menambahkan:
   - `ADMIN_PASSCODE` (jika ingin passcode admin ditentukan via env; jika dikosongkan, admin bisa langsung mengatur passcode pertama kali lewat layar Portal Admin).
   - `SESSION_SECRET` (string acak 32+ karakter untuk penandatanganan token sesi).
5. Buka tab **Deployments -> Retry deployment** agar binding aktif.

---

## Masuk Portal Admin Pertama Kali

- **Via Passcode Admin (Paling Praktis)**: Buka menu **Portal Admin** di pojok kanan atas, buat passcode minimal 6 karakter saat pertama kali masuk (atau gunakan `ADMIN_PASSCODE` dari Cloudflare Variables).
- **Via Google Sign-In Admin**: Jika ingin memakai tombol **Masuk dengan Akun Google Admin** (`mahad.annama2627@gmail.com`) pada domain Cloudflare Pages Anda, tambahkan domain `*.pages.dev` Anda ke **Firebase Console -> Authentication -> Settings -> Authorized domains**.

---

## Menjalankan Secara Lokal

```bash
npm install
npm run dev
```

Aplikasi lokal berjalan di `http://localhost:3000` dengan penyimpanan otomatis di `.data/jurnal_liburan.db`.

*(Catatan: Skema PostgreSQL opsional juga tersedia pada `supabase/migrations/001_initial_schema.sql` apabila di kemudian hari ingin bermigrasi ke Supabase.)*
