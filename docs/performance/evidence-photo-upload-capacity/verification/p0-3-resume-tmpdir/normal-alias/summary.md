# Photo upload capacity summary

Times in ms (p50 / p95, nearest rank). Memory in MiB of the API process (RSS; footprint is macOS phys_footprint). Container memory was not measured.

## Uploads

| scenario | load 1m | photos ok | requests | 429 (Retry-After) | round trips p50/max (mean) | upload ms | photos/s | MiB/s | API CPU ms/photo | RSS before → peak | footprint peak | photo in flight | PG backends / pool out |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| resume-multi-common-c1 | 4.8 | 24/24 | 125 | 0 | 5/6 (5.21) | 40.7 / 65.7 | 4.087 | 1.888 | 35.3 | 120.6 → 123.7 | 105.4 | 1 | 1 / 1 |

## Request latency by kind (client side, 200 only; 429 separately)

| scenario | probe | first | middle | final | rejected_429 | upload ms without 429 | upload ms with 429 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| resume-multi-common-c1 | 3.9 / 10.9 | 5.9 / 9.6 | 4.7 / 14.4 | 17.6 / 33.1 | — | 40.7 / 65.7 | — |

## Resume offsets

| scenario | interruption | photos | offset as expected | resume probe 429 | observed offsets |
| --- | --- | --- | --- | --- | --- |
| resume-multi-common-c1 | abort_body | 5 | 5 | 0 | 196608×5 |
| resume-multi-common-c1 | close_after_send | 5 | 5 | 0 | 393216×5 |
| resume-multi-common-c1 | lost_final | 4 | 4 | 0 | 484481×4 |
| resume-multi-common-c1 | lost_reply | 5 | 5 | 0 | 393216×5 |
| resume-multi-common-c1 | stop | 5 | 5 | 0 | 196608×5 |

## Checks after each scenario

| scenario | download SHA-256 | verify confirmed | rows complete | orphan chunks | quota = rows | site quota (objects, bytes, pending) | expected | quota tool | API error lines | API exit |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| resume-multi-common-c1 | 24/24 | 24/24 | 24/24 | 0 | True | [25, 12112025, 0] | [25, 12112025, 0] | 0: photo quota consistent: 3 scope rows | 0 | SIGTERM/SIGTERM |

## Database and server probes

| scenario | PG active max | PG idle in tx max | PG lock waits max | lock-wait samples by statement | pool overflow max | pool waits | threads busy / waiting | rejected by |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| resume-multi-common-c1 | 1 | 1 | 0 | — | 0 | 0 | 1 / 0 | — |
