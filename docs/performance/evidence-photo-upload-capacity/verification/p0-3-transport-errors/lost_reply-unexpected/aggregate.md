# Photo upload capacity, pooled over runs

Runs: out. Percentiles pool all runs (nearest rank); per-run figures as min–max.

## Success, 429, round trips, upload time, throughput

| scenario | runs | photos ok | ok without 429 | 429 (Retry-After) | round trips mean / max | upload ms p50 / p95 | … without 429 | photos/s | MiB/s | API CPU ms/photo | host load 1m |
|---|---|---|---|---|---|---|---|---|---|---|---|
| resume-multi-common-c1 | 1 | 23/24 | 23/23 | 0 | 5.08 / 6 | 37.6 / 46.6 | 37.6 / 46.6 | 4.18 | 1.9 | 32 | 6.5 |

## Request time by kind, client side (ms p50 / p95, 200 only; 429 separately)

| scenario | probe | first chunk | middle chunk | final chunk (validates) | 429 |
|---|---|---|---|---|---|
| resume-multi-common-c1 | 3.5 / 6.3 | 6.0 / 8.7 | 5.0 / 10.2 | 15.1 / 26.7 | — |

## Memory (API process, MiB) and connections, per run min–max or max

| scenario | RSS ready | RSS before window | RSS peak | footprint peak | photo in flight | same-account in flight | PG backends | PG active | pool out | pool waits | threads busy |
|---|---|---|---|---|---|---|---|---|---|---|---|
| resume-multi-common-c1 | 116.8 | 120.5 | 120.7 | 102.4 | 1 | 1 | 1 | 1 | 1 | 0 | 1 |

## Resume offsets (all runs)

| scenario | interruption | photos | offset as expected | resume probe 429 | observed offsets |
|---|---|---|---|---|---|
| resume-multi-common-c1 | abort_body | 5 | 5 | 0 | 196608 |
| resume-multi-common-c1 | close_after_send | 5 | 5 | 0 | 393216 |
| resume-multi-common-c1 | lost_final | 4 | 4 | 0 | 484481 |
| resume-multi-common-c1 | lost_reply | 5 | 4 | 0 | 393216 |
| resume-multi-common-c1 | stop | 5 | 5 | 0 | 196608 |

## Checks (all runs)

A run passes when every photo restores with the fixture SHA-256, /photos/verify confirms it, its row is complete with the expected chunk layout, no chunk is orphaned, the quota counters equal the row aggregates, the site counter equals (photos, bytes, 0 pending), ops/photo_quota_check.py exits 0, the API logs no error, no photo failed and every resume offset was as expected.

| scenario | runs all checks pass | download SHA-256 match | verify confirmed | rows complete | photos | orphan chunks | quota = rows (runs) | site quota = expected (runs) | ops/photo_quota_check.py | API error lines |
|---|---|---|---|---|---|---|---|---|---|---|
| resume-multi-common-c1 | 0/1 | 23 | 23 | 23 | 24 | 0 | 1 | 0 | ['photo quota consistent: 3 scope rows'] | 0 |
