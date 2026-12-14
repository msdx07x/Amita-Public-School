# ScholarLedger — School Fee Management Setup & Testing Guide

## 1. Quick Setup Instructions

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Configure server-side Telegram secrets**
   Copy `.env.example` to `.env` (or configure secrets in your hosting environment):
   ```env
   TELEGRAM_BOT_TOKEN="YOUR_PRIVATE_BOT_TOKEN_FROM_BOTFATHER"
   TELEGRAM_CHAT_ID="8234089146"
   BACKUP_PROXY_SECRET="OPTIONAL_LONG_RANDOM_SERVER_SECRET"
   APP_URL="http://localhost:3000"
   ```
   - Never place `TELEGRAM_BOT_TOKEN` in any frontend file or `VITE_` variable.
   - Open your Telegram bot chat and send `/start` once so Telegram allows the bot to deliver encrypted backups to Chat ID `8234089146`.

3. **Run locally (Windows 7–11, macOS, Linux — Node.js 22+)**
   - Development:
     ```bash
     npm run dev
     ```
   - Production build & start (works identically on Windows CMD/PowerShell and Linux/macOS):
     ```bash
     npm run build
     npm start
     ```
   Open `http://localhost:3000` in Chrome, Edge, or Firefox.

4. **Deploy from GitHub (Render / Railway / Cloud Run)**
   > Important: Do **not** deploy to static GitHub Pages — Telegram backups require the Node.js backend (`server.ts`) so `TELEGRAM_BOT_TOKEN` stays secret on the server.
   - **Render (Recommended Free Node.js Hosting)**: Push this repo to GitHub -> on Render.com click **New + -> Blueprint** -> select your GitHub repo (`render.yaml` is already included) -> enter your `TELEGRAM_BOT_TOKEN` -> Deploy.
   - **Railway**: Connect your GitHub repo (`Procfile` and Node 22 engine are already configured) -> add `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID=8234089146` in Variables -> Deploy.

5. **First-time In-App Configuration**
   - Open **Settings**.
   - Set a **Fee Collection Security Password** (asked before recording every payment).
   - Enter a **Backup Encryption Password** (used for AES-256-GCM encryption and included in your private Telegram backup caption along with School Name).
   - Verify **Telegram Chat ID** (`8234089146`) and click **Test Telegram Connection** to confirm real delivery from your server.

## 2. Backup Format & Security Architecture

- **Local Database**: IndexedDB (`SchoolFeeManagerDB`) with atomic transactions and unique indices on class names, student admission numbers, and payment idempotency keys.
- **Snapshot Consistency**: Every backup reads `classes`, `students`, `feeStructures`, `payments`, and `settings` inside a single read-only IndexedDB transaction.
- **ZIP + Integrity**: `database.json` and `manifest.json` (including SHA-256 checksum and record counts) are compressed with DEFLATE into a ZIP archive.
- **Encryption**: AES-256-GCM with PBKDF2-HMAC-SHA256 (100,000 iterations), random 16-byte salt, random 12-byte IV, and authenticated header AAD (`SFMB` v1). Uses native Web Crypto API when available and seamlessly falls back to pure-JS `@noble/ciphers` + `@noble/hashes` for Windows 7/8 or plain-HTTP LAN compatibility.
- **Instant Automatic Telegram Backup**: Every single data-changing operation (add/edit/delete class, add/edit/transfer student, update fee structure, collect fee, update settings, restore) immediately generates a full AES-256-GCM encrypted ZIP backup of the entire database and sends it directly to Telegram in the background. Failed uploads are never marked successful and can be retried from Backup & Restore.
- **Atomic Restore**: Validates AES-256-GCM auth tag, ZIP structure, SHA-256 checksum, and schema integrity, creates a mandatory **Pre-Restore Safety Backup**, replaces all stores inside a single atomic IndexedDB `readwrite` transaction, and immediately sends a fresh post-restore backup to Telegram.

## 3. Running Automated Tests

```bash
npx tsx --test tests/app.test.ts
```

## 4. Packaging a Distribution ZIP

After building (`npm run build`), you can create a clean distribution ZIP excluding `node_modules` and `.env` secrets.
