# OneVault

A zero-knowledge vault for your **passwords, payment cards and secure notes**. Encrypted in the browser and synced across devices with **Supabase**. Hosted on **Vercel**.

## Features

- **End-to-end encryption:** AES-256-GCM, with the key derived from your master password via PBKDF2-SHA256 (600,000 iterations). Supabase only ever stores ciphertext.
- **Sync across devices:** edits from different devices are merged per item (newest wins, deletions are kept as tombstones), with server-side revision checks so a stale device can't overwrite newer data.
- **Logins, cards and secure notes** with search, favourites and filtering by type.
- **Password health:** flags weak and reused passwords.
- **Password generator:** cryptographically secure, with configurable length and character sets.
- **Safe copying:** copied secrets are cleared from the clipboard after a delay you set.
- **Auto-lock** after inactivity, plus encrypted backup export and import.
- **Change master password** (re-keys both the vault and the login) and **delete account**.

## How the master password is used

The master password never leaves the browser. Two independent values are derived from it:

| Derived value | Salt | Used for |
| --- | --- | --- |
| Vault key (AES-256) | random, stored with the vault | encrypting and decrypting the vault, client-side only |
| Auth secret | SHA-256 of the email | the Supabase Auth password (bcrypt-hashed again server-side) |

The server can't decrypt the vault, and there is **no password recovery**.

## Setup

```bash
npm install
cp .env.example .env    # fill in your Supabase URL and publishable key
npm run dev
npm test
```

### Supabase

Apply `supabase/migrations/*.sql`. It creates the `vaults` table with row-level security, the `save_vault` RPC (optimistic concurrency) and `delete_my_account`.

In **Authentication → URL Configuration**, set the Site URL to your deployed domain so confirmation emails link back to the app.

### Vercel

Import the repo. Vite is auto-detected. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` as environment variables. `vercel.json` adds a strict Content-Security-Policy and other security headers.

## Project structure

```
src/
  lib/crypto.ts     Web Crypto helpers (PBKDF2 + AES-GCM)
  lib/vault.ts      Encrypted vault format
  lib/cloud.ts      Supabase auth + storage
  lib/merge.ts      Multi-device merge
  lib/password.ts   Generator and strength estimate
  lib/health.ts     Weak/reused detection
  App.tsx           Session + sync engine
  components/       React UI
supabase/migrations SQL schema
```
