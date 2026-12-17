# Phase 7F.14 — migration statement comparison and synthetic restoration
Baseline c14063a8e79ff2714af43992d5f2b0aff6a4fe5b; CI 48657532710 job 149549324270 explicitly passed manual restore/rollback/reapply and concurrent approval/rewards. Both browser jobs still running at audit start. PR draft, production HOLD.
Read-only hosted migration history: 120/120 records have statement arrays. Compared all 35 unique-name candidates from prior mapping against repository exact-head migration text, joining recorded statement arrays with LF, normalizing CRLF and trimming outer whitespace only. 23 normalized text matches, 12 differences. This does not establish execution or final schema equivalence; comments, segmentation and SQL differences may explain mismatches. The 70 exact version matches have NOT been content-verified. Three candidate records for ambiguous phase21 migration all differ from repo file (two share same recorded MD5). 13 unmapped repo records still unresolved including confirmed absent manual approval. No production statements executed, no history repairs.
## Normalized matches (repo version -> hosted version)
- 20261008132000 -> 20261008080021
- 202609030001 -> 20260902203400
- 202609030002 -> 20260902210255
- 202609040001 -> 20260903201820
- 202609040002 -> 20260903215420
- 202609040003 -> 20260904020329
- 202609040004 -> 20260904021704
- 202609040005 -> 20260905014653
- 202609050001 -> 20260905025942
- 202609050002 -> 20260905025956
- 202609060002 -> 20260906160100
- 202609060003 -> 20260906160113
- 202609060004 -> 20260906160128
- 202609060005 -> 20260906160138
- 202609060006 -> 20260906160148
- 202609060007 -> 20260906161249
- 202609060008 -> 20260906164736
- 20261002093000 -> 20261001212645
- 20261011162000 -> 20261011163508
- 202610130001 -> 20261012223622
- 202610130002 -> 20261012230850
- 202610160001 -> 20261016030242
- 202610170001 -> 20261017041446
## Differing text (requires semantic/object comparison)
- 20260925125500 -> 20260925125731
- 20261003033000 -> 20261002222239
- 202610050001 -> 20261005173333
- 202608300002 -> 20260830080114
- 202609020002 -> 20260902151904
- 202609020003 -> 20260902180813
- 202609050003 -> 20260905030106
- 202609050004 -> 20260905194402
- 20260925130000 -> 20260925130102
- 20261008163500 -> 20261008112937
- 20261010154500 -> 20261010154320
- 20261010154800 -> 20261010154430
Ambiguous 20261004104600 -> 20261004105756 / 20261004110315 / 20261004111051: all differ. No equivalence asserted. Do not blanket push.
## Synthetic restore rehearsal
New CI step runs pg_dump inside only the dedicated postgres:17 job service, verifies custom archive hash, creates a separate new disposable DB, restores in a single transaction and compares row fingerprints across all fixture tables in public/private/auth/billing_review, function definitions and effective execute ACL, table RLS and effective access, indexes, constraints, triggers and policies. Post-restore synthetic replay rejects duplicate manual approval, recognizes quarantined capture and rejects terminal refund reclaim; transaction rolled back and snapshot rechecked. No archive uploaded. This is a complete synthetic financial fixture restore, NOT a production data backup or full Supabase-compatible restore. No role/cluster-global restore or application traffic replay. Representative sanitized production backup remains needed. No actual payment, user data or external provider. New CI step pending verification. Owner approval and staged forward/rollback plan remain mandatory. 
