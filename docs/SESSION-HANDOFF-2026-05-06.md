# Archived session handoff

The original version of this handoff contained production credentials and has
been removed from the current working tree.

- Do not recover or reuse credentials from Git history.
- Rotate every credential that appeared in the original document.
- Store replacements in the approved secret manager and inject them through
  environment variables at runtime.
- Purging the leaked values from Git history is a separate, coordinated
  repository-maintenance task; this file does not perform that rewrite.

See `docs/SECURITY-CREDENTIAL-ROTATION.md` for the safe follow-up checklist.
