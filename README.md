# OneVault

A private, zero-knowledge vault for your **passwords, payment cards and secure notes** — running entirely in the browser.

## Features

- **Client-side encryption** — AES-256-GCM with a key derived from your master password via PBKDF2-SHA256 (600,000 iterations). Only ciphertext is ever stored; nothing is sent to a server.
- **Logins, cards and secure notes** with search, favourites and filtering by type.
- **Password health** — flags weak and reused passwords so you know what to fix.
- **Password generator** — cryptographically secure, configurable length and character sets, no modulo bias.
- **Safe copying** — copied secrets are cleared from the clipboard after a configurable delay.
- **Auto-lock** after inactivity (configurable, 1–60 minutes).
- **Encrypted backups** — download a backup file, restore it on another device, or merge one into an existing vault.
- **Change master password** (re-encrypts with a fresh salt).
- Responsive layout with light and dark themes.

## Getting started

```bash
npm install
npm run dev      # start the dev server
npm test         # run unit tests
npm run build    # production build in dist/
```

`dist/` is a static site and can be hosted anywhere (Vercel, Netlify, GitHub Pages, …).

## Security notes

- There is **no password recovery**. If you forget the master password, the vault cannot be decrypted.
- The vault lives in the browser's `localStorage`. Clearing site data deletes it — keep an encrypted backup.
- Decrypted data exists only in memory while the vault is unlocked; locking drops the key.

## Project structure

```
src/
  lib/crypto.ts     Web Crypto helpers (PBKDF2 + AES-GCM)
  lib/vault.ts      Vault file format, load/save, password change
  lib/password.ts   Generator and strength estimate
  lib/health.ts     Weak/reused detection, URL helpers
  components/       React UI
```
