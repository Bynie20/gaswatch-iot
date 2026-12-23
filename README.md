# GASWATCH IoT + Blockchain + Web UI Dashboard (VS Code)

Implementasi lokal lengkap untuk proyek **GASWATCH (Smart Gas Leak, Smoke & Fire Detection System)** mengikuti contoh **Session 23–24** (*Role of IoT and Blockchain Technology for Enhanced Applications in Different Domains.pptx*):

- **Hardhat v2.28.6** (bukan v3) + CommonJS + local node `http://127.0.0.1:8545`
- **ethers.js v5 (`ethers@5.7.2`)** + `@nomiclabs/hardhat-ethers@2.2.3` (tanpa MetaMask / Sepolia / faucet)
- **Express Web Dashboard (`server.js`)** tanpa React, dengan local RPC proxy (`/rpc`) dan local ethers bundle (`/ethers.js`)
- **Seluruh 4 UI Beautification Challenges** sudah terpasang:
  1. **Device Filter Dropdown** (`All Devices`, `GW-01`, `GW-02`, `GW-03`, `GW-04`)
  2. **Copy Hash Button** (`navigator.clipboard.writeText`)
  3. **Live Indicator** (titik hijau jika update sensor `< 10` detik, merah jika `STALE`)
  4. **Mini Telemetry Chart** (HTML5 `<canvas>` offline tanpa CDN, 20 data terakhir LPG/Smoke dari `/sensor-history`)
- **Bonus GASWATCH:** Banner `[MOCK WHATSAPP ALERT]` saat `WARNING`/`CRITICAL` dan tombol **`Verify Off-Chain Integrity`** (`/integrity-check`) untuk demo `MATCH` vs `MISMATCH`.

## Struktur Folder

```text
gaswatch-iot/
├── server.js                  # Express UI server + /rpc proxy + /ethers.js + MQTT cache + /sensor-history + /integrity-check
├── sensor.js                  # Multi-device MQTT simulator (GW-01..GW-04: MQ-6, MQ-2, KY-026, buzzer, relay)
├── processor.js               # MQTT -> Mock WA alert -> SHA-256 -> offchain/logs.json -> enqueueTx -> storeData()
├── hardhat.config.js          # Hardhat v2 CommonJS (localhost:8545)
├── package.json
├── config/
│   ├── appConfig.json         # Broker MQTT, topik, daftar device, threshold, storeMode, port
│   └── contractInfo.json      # Diisi otomatis oleh scripts/deploy.js
├── contracts/
│   └── GaswatchData.sol       # Smart contract (storeData, getCount, getRecord, DataStored)
├── public/
│   ├── index.html             # Web UI Dashboard tema navy GASWATCH (tanpa React)
│   └── app.js                 # Polling 3s, filter device, copy hash, live dot <10s, canvas chart, integrity check
├── scripts/
│   └── deploy.js              # Deploy GaswatchData & auto-update config/contractInfo.json
├── src/
│   └── contractClient.js      # Client ethers v5 (CommonJS) & loader config
├── tools/
│   ├── printStoreSig.js
│   ├── checkCode.js
│   ├── verifyCountAndLast.js
│   └── verifyIntegrity.js
└── esp32/
    └── gaswatch_esp32_mockup.ino
```

## 1. Instalasi di Visual Studio Code

1. Ekstrak **`gaswatch-iot-full.zip`**, lalu buka folder `gaswatch-iot` di VS Code (`File -> Open Folder`).
2. Jalankan di Terminal VS Code:

```bash
npm install
npm ls ethers
```
Pastikan muncul `ethers@5.7.2` tanpa tulisan `invalid`.

> Jika sebelumnya sudah pernah menjalankan `npm i` di folder lama, cukup ekstrak ke folder baru ini agar `express` dan `hardhat@2.28.6` langsung terpasang bersih.

## 2. Cara Menjalankan (5 Terminal di VS Code)

**Terminal 1 — Hardhat Local Blockchain Node**
```bash
npx hardhat node
```
*(Jangan ditutup selama demo. Jika di-restart, wajib deploy ulang di Terminal 2.)*

**Terminal 2 — Compile & Deploy Smart Contract**
```bash
npx hardhat compile
npx hardhat run scripts/deploy.js --network localhost
```

**Terminal 3 — Backend Processor (MQTT -> SHA-256 -> Blockchain)**
```bash
node processor.js
```

**Terminal 4 — Multi-Device Sensor Simulator (MQTT Publish)**
```bash
node sensor.js
```
Opsi simulasi cepat untuk demo/video:
- `node sensor.js --single` (hanya `GW-01`)
- `node sensor.js --leak` (simulasi kebocoran `CRITICAL` ~1.450 ppm terus-menerus)
- `node sensor.js --safe` (selalu normal `SAFE`)

**Terminal 5 — Express UI Dashboard Server**
```bash
node server.js
```

Buka browser ke: **http://localhost:3000**

## 3. Demo Anti-Tampering (`MATCH` vs `MISMATCH`)

1. Biarkan `sensor.js` dan `processor.js` berjalan beberapa kali sampai beberapa record muncul di tabel dashboard dan file `offchain/logs.json` terbuat.
2. Klik tombol **`Verify Off-Chain Integrity`** di dashboard (atau jalankan `node tools/verifyIntegrity.js`) -> status akan hijau **`[MATCH]`**.
3. Buka `offchain/logs.json` di VS Code, ubah salah satu nilai (misalnya `1450` menjadi `180`), simpan (`Ctrl + S`).
4. Klik ulang **`Verify Off-Chain Integrity`** -> langsung muncul merah **`[MISMATCH] TAMPERING DETECTED`**!

## 4. Troubleshooting Cepat

| Masalah | Solusi |
| :--- | :--- |
| `RPC proxy failed` / gagal baca blok | Pastikan **Terminal 1 (`npx hardhat node`)** masih jalan, lalu deploy ulang di Terminal 2. |
| `Code length: 2` / kontrak hilang | Hardhat node sempat di-restart; jalankan `npx hardhat run scripts/deploy.js --network localhost`. |
| `LIVE` indicator terus merah (`WAITING` / `STALE`) | Pastikan **Terminal 4 (`node sensor.js`)** jalan dan koneksi Wi-Fi tidak memblokir port MQTT `1883` (coba hotspot HP). |
| `getAddress is not a function` | Bentrok toolbox ethers v6; pastikan hanya `ethers@5.7.2` dan `@nomiclabs/hardhat-ethers@2.2.3`. |
| Hanya ingin simpan `WARNING`/`CRITICAL` ke chain | Ubah `"storeMode": "ALL"` menjadi `"ALERTS_ONLY"` di `config/appConfig.json` lalu restart `processor.js`. |

## 5. Catatan Keamanan

Konfigurasi `mqtt://broker.hivemq.com` dan default Hardhat mnemonic **khusus simulasi lokal**. Untuk deployment nyata, gunakan **MQTTS (TLS port 8883)**, sertifikat unik per perangkat, manajemen *secret* di luar repositori, serta autentikasi RBAC.
