# OneVault

A zero-knowledge vault for your **passwords, payment cards, secure notes, identity documents and bank accounts**. Encrypted in the browser and synced across devices with **Supabase**. Hosted on **Vercel**.

## Features

- **Separate users on one device:** each added user has their own account, master password, encryption key, session and offline copy. Nothing is shared or linked.
- **Face ID, Touch ID, fingerprint and Windows Hello** unlock (needs iOS 18, macOS 15, an up-to-date Windows 11, or Chrome on Android).
- **Encrypted images** in notes and every other item.
- **Installs like an app** on iPhone, iPad, Mac, Android and Windows, and opens without internet.
- **Works with Claude and ChatGPT:** notes they save go straight into the encrypted vault, and they can manage a separate list of reminders and shared notes.
- **Autofill extension** for Safari, Chrome and Edge, plus export to Apple Passwords or Google Password Manager for filling inside apps.
- **Security score**, two-factor suggestions, username and email alias generator, printable Emergency Kit.
- **End-to-end encryption:** AES-256-GCM, with the key derived from your master password via PBKDF2-SHA256 (600,000 iterations). Supabase only ever stores ciphertext.
- **Sync across devices:** edits from different devices are merged per item (newest wins, deletions are kept as tombstones), with server-side revision checks so a stale device can't overwrite newer data.
- **Logins, cards, secure notes, identities and bank accounts** with search (`/` or `Ctrl+K`), favourites, tags, sorting and custom fields.
- **Two-factor codes:** store a site's 2FA key and get live TOTP codes.
- **Password history:** the last 10 passwords of each login are kept.
- **Notes** with tickable checklists (`- [ ] item`), clickable links and an option to hide the text until revealed.
- **Trash:** deleted items can be restored for 30 days.
- **Security check:** weak, reused and year-old passwords, expiring cards and documents, and an optional breach lookup.
- **Generator** for random passwords and passphrases, cryptographically secure.
- **CSV import** from Chrome, Edge, Firefox, Safari, Bitwarden, LastPass and 1Password.
- **Offline-safe locking:** edits that can't sync are kept encrypted on the device and merged at the next unlock.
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

### Breach lookup

Runs only when you press the button. It uses the Have I Been Pwned range API: the first 5 characters of each password's SHA-1 hash are sent, and the match is done in the browser.

### Biometric unlock

A passkey's PRF extension returns a secret only after the device has checked the face or fingerprint. That secret encrypts the master password on that device, so there is no "unlocked" flag to tamper with. Changing the master password turns it off until it is set up again.

### Images

Pictures are shrunk to 2000 px, stripped of metadata such as location, and encrypted on the device with a random key each. The keys live inside the vault; Supabase only stores ciphertext. Limits: 20 per item, 100 MB per user. Images no longer used by any item are removed from the server after 30 days.

## AI assistants

The **Assistant** page creates a connection link (`/mcp/<token>`) to add to Claude, ChatGPT or any other client as a remote MCP server with no sign-in. The assistant can then:

| Tool | Does |
| --- | --- |
| `add_note` | Save a note to the encrypted vault. |
| `list_notes`, `read_note`, `update_note`, `delete_note` | Read and change secure notes, only if the user turns on **Settings > Let assistants edit my notes**. |
| `add_reminder`, `add_shared_note`, `list_items`, `update_item`, `delete_item` | Read and change the shared list. Deleted items can be restored for 30 days. |

- **The shared list is not end-to-end encrypted.** The server and the assistant's provider can read it. The vault, images and account are out of reach: the token is only accepted by the `assistant_*` database functions.
- **Editing vault notes is off by default.** When it is on, secure notes (never hidden ones, and no other item type, photos or custom fields) are copied to `assistant_notes`, encrypted with a notes-only key. Each link carries that key encrypted with its own token, so the database alone can't read them; the server function decrypts them in memory while handling a request, and the assistant's provider sees what its assistant opens. The version an assistant replaces or deletes goes to the trash. Turning it off erases the copies.
- **The link is a secret.** The database stores only its SHA-256 hash. It is part of the URL, so it can appear in Vercel's request logs. Disconnecting it in the app stops it at once.
- **Vault notes** are sealed on the server with the vault's public key (ECDH P-256, AES-256-GCM) before being stored. The assistant and the server function see the text while sending it; afterwards only the vault can open it.
- Reminders and shared notes are also shown in the vault list. **Move to Vault** encrypts a shared note and erases the readable copy.
- Reminders show as overdue in the app but do not send notifications.

## Autofill extension

```bash
npm run build:extension   # writes dist-extension/, using the same .env
```

- **Chrome / Edge:** open the extensions page, turn on developer mode and load `dist-extension`.
- **Safari on iPhone, iPad and Mac:** needs an Apple Developer account. Zip the contents of `dist-extension` and upload it to the Safari Web Extension Packager (App Store Connect > your app > Xcode Cloud), then test with TestFlight. No Mac is required. On a Mac you can use `xcrun safari-web-extension-converter dist-extension` instead.

It fills only when you press **Fill**, and only on the saved site or its subdomains. Unlocked logins are held in memory and dropped at auto-lock. Filling inside other iPhone and Android *apps* needs a native app; until then, use **Settings > Autofill in every app**.

## Setup

```bash
npm install
cp .env.example .env    # fill in your Supabase URL and publishable key
npm run dev
npm test
```

### Supabase

Apply `supabase/migrations/*.sql`. It creates the `vaults` table with row-level security, the `save_vault` RPC (optimistic concurrency) and `delete_my_account`, the `vault_images` table for encrypted images, and the `assistant_*` tables and functions.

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
  lib/health.ts     Weak/reused/old/expiring detection
  lib/entries.ts    Saving, history, trash, tags, checklists
  lib/totp.ts       Two-factor codes (RFC 6238)
  lib/breach.ts     Have I Been Pwned lookup
  lib/importCsv.ts  Import from other password managers
  lib/accounts.ts   Users on this device
  lib/unlock.ts     Sign in and open a vault, online or offline
  lib/localVault.ts Encrypted offline copy and unsynced edits
  lib/biometric.ts  Face ID, fingerprint, Windows Hello
  lib/images.ts     Image shrinking and encryption
  lib/match.ts      Which login belongs to which site
  lib/assistant.ts  Shared list, connection links
  lib/noteKey.ts    Notes-only key for assistants
  lib/noteSync.ts   Keeps shared notes and the vault in step
  lib/dropbox.ts    One-way encrypted delivery into the vault
  App.tsx           Session + sync engine
  components/       React UI
api/mcp.ts          Connection for AI assistants (MCP)
extension/          Autofill extension (popup, page filling)
supabase/migrations SQL schema
```
