SYNTHETIC fixtures for MUT-1073, made by the MUT-1068 spike's generator (`.claude/designs/mut-1067/spike-1068/`,
`node run.mjs --write-fixtures <dir>`). Not real mail: every signature was made with keys generated when the set was
written, published only through `dns.json`. `*.envelope.json` holds the Worker's envelope and the expected outcome.

Regenerated for MUT-1073 with one fix to the generator: it signs and writes the message's UTF-8 BYTES (the spike's set
signed Hebrew/Arabic headers as truncated UTF-16 code units, so a byte-exact DKIM check failed `manual-custom-domain`
and the ar confirmation). `rfc8463-a3.eml` is RFC 8463 §A.3's independent vector.

Real anonymised samples (spike-1068.md §7) go to `server/test/fixtures/inbound/` and replace these before MUT-1073 merges.

MUT-1088 added `gmail-confirmation-he` (an RFC 2047 Subject and a base64 body), `gmail-confirmation-qp` (quoted-printable,
a soft break inside the link) and `gmail-confirmation-foreign-link` (Google-signed, link on another host) with
`.claude/designs/mut-1067/spike-1068/gen-mut1088.mjs`, signed under their own google.com selector `mut1088` (in dns.json).

MUT-1257 regenerated the whole set (new keys, new `dns.json`) for the address `receipts@inbox.mtb3a.com`, and again for
`receipts@mtb3a.cloud` once Cloudflare could not route the subdomain (the apex `mtb3a.com`'s mail is Microsoft 365's), with `run.mjs --write-fixtures <dir>` then `gen-mut1088.mjs <spikeDir> <dir>`.
The UTF-8 fix above is now in the generator itself (`fixtures.mjs` builds every message as its UTF-8 bytes, `run.mjs`
writes them as bytes). Two fixtures prove mail naming only the old `receipts@mtb3a.com` is not ours:
`manual-gmail-old-address` (signed To names the old address: NOT_ADDRESSED) and `gmail-filter-forward-old-address`
(`+caf_=receipts=mtb3a.com`: REFUSED, `caf_target_mismatch`).
