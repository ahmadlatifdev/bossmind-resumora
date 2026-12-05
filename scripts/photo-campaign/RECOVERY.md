# Photo campaign runner: source patch and recovery

This patch has not been installed on the Windows laptop. It does not register,
enable, or invoke a Windows task. The generator and its model are unchanged.

## Schedule

The calendar anchor is 2026-12-04 at 09:00 in America/Toronto. Cycle 2 is
2026-12-18, cycle 3 is 2027-01-01, and cycle 9 is 2027-03-26 at 09:00 EDT.
The Windows trigger must use the same local calendar schedule. No scheduler
settings are changed by this source patch.

An actually started incomplete cycle is resumed first, reusing its saved image.
Unstarted missed cycles are skipped. Re-running a completed current cycle does
not walk backward and publish old campaigns.

## Publishing states

- A submitting attempt is durably recorded before the remote request.
- A returned remote ID is saved before the read-back request.
- A successful read-back checks the Page, full normalized caption, permalink
  and is_published. This does not independently prove unrestricted public
  visibility or image quality; the receipt records that limitation.
- An interrupted, malformed, timed-out or otherwise ambiguous submission stays
  uncertain. Without a known remote ID it requires manual reconciliation.
- Read-back failures, including 401, 429 and 5xx, never authorize a repost.
- Only the narrow, explicit provider-rejection classification may retry.

The filesystem and the external API cannot commit atomically. This design
chooses a blocked ambiguous attempt over a possible duplicate; it does not
provide exactly-once execution.

Existing published receipts remain unchanged. Legacy failed attempts without a
known ID are treated as uncertain instead of automatically retrying. Never erase
a receipt, reset a cycle or delete the ledger to force another submission.

The newer legacy runner used intent/intentId/intentAt records and appended an
rc{cycle}{language} recovery marker to public captions. Known legacy IDs are
verified against their saved caption when present, otherwise the original
suffixed caption inferred from those intent fields. Pre-intent records use the
base caption. Published receipts remain untouched. New submissions save and use
only the approved base caption, without public implementation markers.

Unknown-ID intent records stay blocked. This intentionally supersedes the old
automatic feed-search reconciliation and its graph.upload/readBack/search test
API: finding similar public captions is not adequate proof of an exact upload.
The replacement test-recovery.mjs exercises legacy state through the actual new
runner and storage interfaces with a fake publisher.

For an unknown outcome, inspect the target Page through authorized access. If
the post is found, an operator can add its verified ID to that existing record
and leave its status uncertain; the runner will perform read-back. A missing
search result alone is not proof that no post was created. Ambiguous cases stay
blocked until an operator resolves them with evidence.

## Local locking

The runner uses an exclusive owner-token lock on a local filesystem. It never
uses file age as proof of abandonment. Proven-dead same-host PID recovery is
serialized by an exclusive recovery guard. Live owners, unknown liveness,
foreign hosts, partial/legacy metadata and abandoned recovery guards fail closed.
An old process cannot release a successor's owner token.

Stop the old runner before replacing its files. Legacy scripts do not understand
the new lock protocol. For manual lock recovery, first establish that no runner
or generator process is active and review the lock owner and ledger; do not
delete a live lock or a lock solely because it is old.

## Validation

Run these commands from the repository directory:

    node scripts/photo-campaign/test-runner.mjs
    node scripts/photo-campaign/test-lock.mjs
    node scripts/photo-campaign/test-recovery.mjs
    node scripts/photo-campaign/runner.mjs --dry-run

The first two use mock publishing and temporary storage. The dry run reads
schedule/ledger state only: it does not read credentials, write receipts, acquire
a lock, generate images or call a provider.

The Windows launcher accepts no arguments for a live run, or the sole
--dry-run argument for a hardcoded Node dry run. Unsupported and multiple
arguments are rejected before Node is invoked. The regression suite checks
launcher source and the actual Node argument parser; actual cmd.exe launcher
execution remains pending operator verification on Windows. The wrapper may
create its log directory and append the dry-run log, but must not publish.

These checks do not verify Windows Task Scheduler execution, the real Facebook
API, anonymous/public visibility, model licensing, or generation quality.
No extra public test posts are needed for these regression tests.
