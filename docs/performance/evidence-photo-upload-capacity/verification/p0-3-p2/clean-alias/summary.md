# Photo upload capacity summary

Times in ms (p50 / p95, nearest rank). Memory in MiB of the API process (RSS; footprint is macOS phys_footprint). Container memory was not measured.

## Uploads

| scenario | load 1m | photos ok | requests | 429 (Retry-After) | round trips p50/max (mean) | upload ms | photos/s | MiB/s | API CPU ms/photo | RSS before → peak | footprint peak | photo in flight | PG backends / pool out |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| burst-multi-common-c4 | 5.76 | 24/24 | 96 | 0 | 4/4 (4.0) | 68.9 / 80.3 | 55.257 | 25.531 | 22.0 | 120.4 → 166.9 | 148.6 | 4 | 4 / 4 |
| full-multi-common-c1 | 5.73 | 24/24 | 96 | 0 | 4/4 (4.0) | 39.7 / 61.6 | 23.212 | 10.725 | 28.4 | 120.5 → 122.2 | 103.9 | 1 | 1 / 1 |
| resume-multi-common-c1 | 5.73 | 24/24 | 125 | 0 | 5/6 (5.21) | 46.4 / 87.4 | 3.975 | 1.836 | 39.0 | 121.3 → 122.2 | 103.6 | 1 | 1 / 1 |

## Request latency by kind (client side, 200 only; 429 separately)

| scenario | probe | first | middle | final | rejected_429 | upload ms without 429 | upload ms with 429 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| burst-multi-common-c4 | 7.5 / 15.2 | 19.5 / 29.2 | 9.2 / 16.8 | 27.0 / 38.6 | — | 68.9 / 80.3 | — |
| full-multi-common-c1 | 3.7 / 10.0 | 9.0 / 15.1 | 6.7 / 11.7 | 18.7 / 31.3 | — | 39.7 / 61.6 | — |
| resume-multi-common-c1 | 4.2 / 11.9 | 7.4 / 10.2 | 6.0 / 20.3 | 21.2 / 42.7 | — | 46.4 / 87.4 | — |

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
| burst-multi-common-c4 | 4 | 4 | 3 | transactionid: UPDATE photo_quotas SET object_count=(ph ×15; transactionid: INSERT INTO photo_quotas (scope, scope_i ×6; tuple: UPDATE photo_quotas SET object_count=(ph ×4 | 0 | 0 | 4 / 0 | — |
| full-multi-common-c1 | 1 | 1 | 0 | — | 0 | 0 | 1 / 0 | — |
| resume-multi-common-c1 | 1 | 1 | 0 | — | 0 | 0 | 1 / 0 | — |
