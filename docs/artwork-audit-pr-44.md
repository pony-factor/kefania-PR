# Historical artwork links removed in PR #44

[The metadata archive](artwork-audit-pr-44.json) preserves all 88 artwork-cache entries identified for recovery from [the deletion commit](https://github.com/pony-factor/kefania-PR/pull/44/changes/06e934e6b537538d8ecb0ea3641266f26f074a02). Each entry retains its historical path, diff anchor, and original metadata, including any URL, source page, description and credited name. Historical claims are not endorsements or confirmed attributions. CDN access tokens are omitted; the historical paths and contextual source URLs are kept. Four exact paths also exist at the base of this archive; no current runtime record was changed.

The archive lives outside the runtime artwork index. The application does not load or display these links. An individual entry may be considered for display only after confirming the depicted character, safety, original creator and source, and permission to reuse the image. Preserve separate character associations and do not rehost media. No biographies were restored or changed.

## Look up a character offline

Run `node scripts/artwork-audit-pr-44.js g4-mares lily-lace` to list original
paths and deletion-diff anchors for that pack and canonical slug. Find the path in
the [metadata archive](artwork-audit-pr-44.json) to inspect the preserved entry.
Run the same command with no arguments to validate the inventory and print its
counts. Neither command opens artwork URLs, downloads media, or imports records.
