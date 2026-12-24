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
- **Notes that work like Apple Notes**: formatting, folding headings, checklists, tables, folders, pinning, date groups, links between notes, sketches, encrypted file attachments (up to 2.8 MB), sums, templates, Markdown import and export, printing, and earlier versions you can restore. Notes are stored as Markdown. Formatting is off for notes made before this feature, so their text stays exactly as typed.
- **Chat with Claude:** optional, with the user's own Claude API key. The key is kept in the encrypted vault and the browser calls Anthropic directly. The user picks what Claude can read; passwords, numbers, codes and hidden notes are never available. Every change needs approval. See `src/lib/ai.ts` and `src/lib/aiTools.ts`.
- **Emergency access:** give up to 5 trusted people a link. They can ask to read the vault, and get in only if you don't refuse within the waiting time you chose (1 to 30 days). The vault key is encrypted with a key that exists only in their link, after the `#`, and in your vault. Reading only, without photos and files.
- **Today page and calendar:** reminders that can repeat (daily to yearly), birthdays, people to catch up with, and renewal and expiry dates from the vault. Repeating subscriptions move to their next date by themselves.
- **People:** an encrypted contact list with a timeline, groups, birthdays in the calendar, prompts to keep in touch, duplicate merging, import from `.vcf` contact files (or the contact picker in Chrome on Android) and a QR contact card. Assistants can't see it. Prompts appear in the app; a phone notification needs a reminder, which is stored unencrypted.
- **More item types:** Wi-Fi with a QR code to join, software licences, subscriptions, memberships, insurance, vehicles, medical records, crypto wallets, servers, API keys and SSH keys (Ed25519, created on the device).
- **QR scanning** from a photo or screenshot for two-factor codes and Wi-Fi, and a page with all your two-factor codes.
- **Archive** for items you want to keep out of the way, and **bulk actions** with undo.
- **Share links** for people without OneVault: the copy is encrypted on the device, the key is only in the part of the link after `#` (browsers never send it), and the link can have a password, a limit on openings and an expiry of up to 30 days. Needs the `create_shares` migration.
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

The server can't decrypt the vault or reset a password. A **recovery code**, made in Settings and kept on paper, lets the user set a new master password: it opens a sealed copy of the sign-in secret and vault key, and the server only holds a hash of a token derived from it.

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
| `add_reminder`, `add_shared_note`, `list_items`, `update_item`, `delete_item` | Read and change the shared list. |
| `check_reminders` | See what is due, and which reminders the user assigned to this assistant. |
| `list_trash`, `restore_item` | Undo a deletion or edit in the shared list. |

- **The shared list is not end-to-end encrypted.** The server and the assistant's provider can read it. The vault, images and account are out of reach: the token is only accepted by the `assistant_*` database functions.
- **Editing vault notes is off by default.** When it is on, secure notes (never hidden ones, and no other item type, photos or custom fields) are copied to `assistant_notes`, encrypted with a notes-only key. Each link carries that key encrypted with its own token, so the database alone can't read them; the server function decrypts them in memory while handling a request, and the assistant's provider sees what its assistant opens. The version an assistant replaces or deletes goes to the trash. Turning it off erases the copies.
- **The link is a secret.** The database stores only its SHA-256 hash. It is part of the URL, so it can appear in Vercel's request logs. Disconnecting it in the app stops it at once.
- **Vault notes** are sealed on the server with the vault's public key (ECDH P-256, AES-256-GCM) before being stored. The assistant and the server function see the text while sending it; afterwards only the vault can open it.
- Reminders and shared notes are also shown in the vault list. **Move to Vault** encrypts a shared note and erases the readable copy.
- **Permissions:** the user chooses per assistant whether it can create, edit and delete. All assistants together can delete at most 10 things and make at most 200 changes a day.
- An assistant can't start a conversation. It brings up reminders assigned to it when the user talks to it, or in a scheduled task set up on its side.

## Data protection

These rules are in the database (`*_protect_data.sql`), so a bug or a change in the front end can't get round them:

- The vault can only be written through `save_vault`. Every save keeps the version it replaces: the last 10, plus the first of each day for 30 days. The app can read these backups (**Settings > Automatic backups**) but not change them.
- Reminders, shared notes and images can only be moved to the trash. Deleting for good works on named items that are already there, at most 100 at a time. The trash is emptied after 30 days.
- Text an assistant replaces is kept in the trash.
- Deleting the account needs a sign-in with the master password in the last 5 minutes.

Backups made before a master password change still open with the old password until they expire.

## Reminder notifications

`pg_cron` checks for due reminders every minute and calls the `send-reminders` edge function, which sends them with Web Push, encrypted for each device. The function creates its own signing keys on its first run. On iPhone and iPad, notifications need iOS 16.4 or later and OneVault added to the Home Screen.

Setup: deploy the function without JWT verification (it checks its own secret), then run this once in the SQL editor:

```sql
update private.push_config set function_url = 'https://<project-ref>.supabase.co/functions/v1/send-reminders';
select net.http_post(function_url, '{}'::jsonb, headers := jsonb_build_object('x-cron-secret', cron_secret)) from private.push_config;
```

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

Apply `supabase/migrations/*.sql`. It creates the `vaults` table with row-level security, the `save_vault` RPC (optimistic concurrency) and `delete_my_account`, the `vault_images` table for encrypted images, the `assistant_*` tables and functions, the data protection rules, and the reminder schedule (which needs the `pg_cron` and `pg_net` extensions).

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
supabase/functions  Sends reminder notifications
```
