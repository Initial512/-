# Photo upload capacity summary

Times in ms (p50 / p95, nearest rank). Memory in MiB of the API process (RSS; footprint is macOS phys_footprint). Container memory was not measured.

## Uploads

| scenario | load 1m | photos ok | requests | 429 (Retry-After) | round trips p50/max (mean) | upload ms | photos/s | MiB/s | API CPU ms/photo | RSS before → peak | footprint peak | photo in flight | PG backends / pool out |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| burst-multi-common-c4 | 5.62 | 24/24 | 96 | 0 | 4/4 (4.0) | 80.7 / 97.4 | 45.402 | 20.977 | 25.4 | 120.4 → 169.2 | 151.0 | 4 | 4 / 4 |
| full-multi-common-c1 | 5.26 | 24/24 | 96 | 0 | 4/4 (4.0) | 34.1 / 54.5 | 28.626 | 13.226 | 24.3 | 120.7 → 123.1 | 104.8 | 1 | 1 / 1 |
| resume-multi-common-c1 | 5.64 | 24/24 | 125 | 0 | 5/6 (5.21) | 44.6 / 58.9 | 4.036 | 1.865 | 35.6 | 120.4 → 121.7 | 103.1 | 1 | 1 / 1 |

## Request latency by kind (client side, 200 only; 429 separately)

| scenario | probe | first | middle | final | rejected_429 | upload ms without 429 | upload ms with 429 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| burst-multi-common-c4 | 9.2 / 12.6 | 23.2 / 41.1 | 11.8 / 24.9 | 33.8 / 39.5 | — | 80.7 / 97.4 | — |
| full-multi-common-c1 | 3.0 / 8.0 | 7.5 / 13.2 | 5.1 / 8.7 | 14.9 / 24.0 | — | 34.1 / 54.5 | — |
| resume-multi-common-c1 | 4.6 / 6.8 | 8.3 / 15.2 | 6.5 / 13.4 | 18.1 / 23.0 | — | 44.6 / 58.9 | — |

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
| burst-multi-common-c4 | 24/24 | 24/24 | 24/24 | 0 | True | [25, 12112025, 0] | [25, 12112025, 0] | 0: photo quota consistent: 6 scope rows | 0 | SIGTERM/SIGTERM |
| full-multi-common-c1 | 24/24 | 24/24 | 24/24 | 0 | True | [25, 12112025, 0] | [25, 12112025, 0] | 0: photo quota consistent: 3 scope rows | 0 | SIGTERM/SIGTERM |
| resume-multi-common-c1 | 24/24 | 24/24 | 24/24 | 0 | True | [25, 12112025, 0] | [25, 12112025, 0] | 0: photo quota consistent: 3 scope rows | 0 | SIGTERM/SIGTERM |

## Database and server probes

| scenario | PG active max | PG idle in tx max | PG lock waits max | lock-wait samples by statement | pool overflow max | pool waits | threads busy / waiting | rejected by |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| burst-multi-common-c4 | 4 | 4 | 3 | transactionid: UPDATE photo_quotas SET object_count=(ph ×23; transactionid: INSERT INTO photo_quotas (scope, scope_i ×10; tuple: UPDATE photo_quotas SET object_count=(ph ×5 | 0 | 0 | 4 / 0 | — |
| full-multi-common-c1 | 1 | 1 | 0 | — | 0 | 0 | 1 / 0 | — |
| resume-multi-common-c1 | 1 | 1 | 0 | — | 0 | 0 | 1 / 0 | — |
