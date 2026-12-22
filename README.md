# Pre-Order Menu Kantin Kampus

Proyek Tugas Besar Akhir Semester (UAS) Mata Kuliah **Cloud Computing & Containerization**.  
Aplikasi web fullstack berbasis kontainer untuk pemesanan menu kantin sebelum jam istirahat dengan alur status **Diterima → Dimasak → Siap Diambil**, dilengkapi **Nginx Round-Robin Load Balancer**, **Horizontal Scaling**, **Named Volume Persistence**, **Grafana k6 Stress Test**, serta **Jenkins CI/CD Pipeline**.

---

## 1. Anggota Kelompok & Pembagian Peran

| No | Nama | NIM | Peran |
| :- | :--- | :--- | :--- |
| 1 | Dimas Reza Maulana | 101012300108 | Backend API & Docker |
| 2 | Nama Anggota 2 | NIM Anggota 2 | Frontend UI |
| 3 | Nama Anggota 3 | NIM Anggota 3 | Nginx LB & Stress Test k6 |
| 4 | Nama Anggota 4 | NIM Anggota 4 | Jenkins CI/CD & Dokumentasi |

---

## 2. Arsitektur Sistem

```text
                    +--------------------------------+
  Client / k6  ---> |  Nginx Load Balancer (:8080)   |
  (Browser/CLI)     |  - Serve Frontend (HTML/JS)    |
                    |  - Round Robin Reverse Proxy   |
                    |  - Header: X-Handled-By        |
                    +---------------+----------------+
                                    |
                    [ Custom Bridge Network: app-net ]
                       /                          \
      +-------------------------+        +-------------------------+
      |   kantin-po-backend-1   |        |   kantin-po-backend-2   |
      |   Flask + Gunicorn      |        |   Flask + Gunicorn      |
      |   Port internal: 5000   |        |   Port internal: 5000   |
      +------------+------------+        +------------+------------+
                    \                              /
                     +--------------+-------------+
                                    |
                  +----------------------------------+
                  |  Docker Named Volume             |
                  |  Name: canteen-orders-data       |
                  |  Mount: /data/canteen.db (WAL)   |
                  +----------------------------------+
```

* **Nginx** menjadi satu-satunya titik masuk publik pada port `8080`.
* **Backend** tidak mengekspos port host secara langsung agar dapat di-*scale* dinamis (`--scale backend=N`).
* **Named Volume** (`canteen-orders-data`) menjamin data SQLite tetap utuh meskipun seluruh kontainer backend dihapus paksa.

---

## 3. Daftar Endpoint API

Semua respons API menyertakan header `X-Handled-By` dan field `container_id` untuk identifikasi replika.

| Method | Endpoint | Deskripsi | Status Code |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | Cek kesehatan layanan & Container ID | `200` |
| `GET` | `/menu` | Menampilkan daftar menu kantin | `200` |
| `GET` | `/orders` | Menampilkan daftar pesanan (opsional `?status=...`) | `200` |
| `POST` | `/orders` | Membuat pre-order baru | `201`, `400`, `404` |
| `PUT` / `PATCH` | `/orders/{id}/status` | Mengubah status (`Diterima` / `Dimasak` / `Siap Diambil`) | `200`, `400`, `404` |
| `DELETE` | `/orders/{id}` | Menghapus pesanan | `200`, `404` |

### Contoh Body `POST /orders`
```json
{
  "customer_name": "Raka Pratama",
  "nim": "101012300xxx",
  "pickup_time": "12:00",
  "menu_id": 1,
  "quantity": 2,
  "notes": "Tidak pedas"
}
```

### Contoh Body `PUT /orders/1/status`
```json
{
  "status": "Dimasak"
}
```

---

## 4. Panduan Instalasi & Pengujian Lokal

### Menjalankan Aplikasi (2 Replika)
```bash
docker compose up -d --build --scale backend=2
```
Akses antarmuka web di: `http://localhost:8080`

### Uji Load Balancing (`X-Handled-By`)
**PowerShell:**
```powershell
1..6 | ForEach-Object {
  (Invoke-WebRequest -Uri "http://localhost:8080/health" -UseBasicParsing).Headers["X-Handled-By"]
}
```
**Bash / Git Bash:**
```bash
for i in {1..6}; do curl -sI http://localhost:8080/health | grep -i X-Handled-By; done
```

### Uji Data Immunity (Persistensi Volume)
1. Buat pesanan baru melalui UI di `http://localhost:8080`.
2. Hapus paksa semua kontainer backend:
   ```bash
   docker rm -f kantin-po-backend-1 kantin-po-backend-2
   ```
3. Jalankan ulang:
   ```bash
   docker compose up -d --scale backend=2