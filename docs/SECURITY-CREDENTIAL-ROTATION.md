# Credential exposure response

Current-tree redaction reduces accidental reuse, but it does not revoke a
credential and it does not remove old values from Git history. Treat every
credential previously committed to this repository as compromised.

## Required before any production release

1. Rotate VPS/root access, application admin passwords, API tokens, OAuth app
   secrets, database credentials, SMTP credentials, signing secrets, and SSO
   secrets through their authoritative providers.
2. Disable password-based root SSH and require individual, revocable SSH keys.
3. Store replacements in the approved secret manager. Inject them through
   environment variables; never copy them into source, docs, tickets, or chat.
4. Restart affected services and revoke old sessions/tokens where supported.
5. Run `npm run security:secrets` and the full test suite.
6. Coordinate a history purge with all repository users. Make a backup,
   rewrite every affected ref, force-push only in an agreed maintenance window,
   and require all clones and deploy checkouts to be recreated afterward.
7. Verify the old credentials no longer authenticate. Record only credential
   identifiers and rotation timestamps, never values.

## Runtime variables used by legacy operations scripts

- `VPS_PASSWORD` is transitional only; migrate to key-based SSH and remove it.
- `ZALO_APP_SECRET` must come from the runtime environment.
- `GOOGLE_API_KEY` must come from the runtime environment.
- OCR, JWT, PMS bridge, social channel, SMTP, database, and SSO credentials
  must likewise be supplied by environment or the secret manager.
