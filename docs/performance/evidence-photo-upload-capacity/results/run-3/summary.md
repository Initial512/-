# Photo upload capacity summary

Times in ms (p50 / p95, nearest rank). Memory in MiB of the API process (RSS; footprint is macOS phys_footprint). Container memory was not measured.

## Uploads

| scenario | load 1m | photos ok | requests | 429 (Retry-After) | round trips p50/max (mean) | upload ms | photos/s | MiB/s | API CPU ms/photo | RSS before → peak | footprint peak | photo in flight | PG backends / pool out |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| burst-multi-common-c4 | 6.26 | 24/24 | 96 | 0 | 4/4 (4.0) | 53.0 / 65.0 | 69.759 | 32.231 | 20.1 | 120.4 → 166.9 | 148.6 | 4 | 4 / 4 |
| burst-multi-mib-c4 | 4.04 | 24/24 | 168 | 0 | 7/7 (7.0) | 104.3 / 112.2 | 36.765 | 36.51 | 36.8 | 122.2 → 181.0 | 162.7 | 4 | 4 / 4 |
| burst-multi-nearcap-c4 | 4.57 | 24/24 | 1056 | 0 | 44/44 (44.0) | 630.3 / 763.0 | 6.05 | 48.127 | 218.9 | 189.8 → 585.4 | 555.7 | 4 | 4 / 4 |
| burst-multi-nearcap-c8 | 4.45 | 24/24 | 1084 | 16 (5s×16) | 45/46 (45.17) | 5629.7 / 5670.3 | 1.089 | 8.662 | 236.8 | 189.8 → 489.1 | 411.9 | 4 | 8 / 8 |
| full-multi-common-c1 | 5.3 | 24/24 | 96 | 0 | 4/4 (4.0) | 26.5 / 33.4 | 36.374 | 16.806 | 20.5 | 121.1 → 121.3 | 103.0 | 1 | 1 / 1 |
| full-multi-common-c2 | 5.3 | 24/24 | 96 | 0 | 4/4 (4.0) | 34.5 / 42.6 | 55.851 | 25.805 | 20.2 | 121.3 → 136.2 | 118.0 | 2 | 2 / 2 |
| full-multi-common-c4 | 5.35 | 24/24 | 96 | 0 | 4/4 (4.0) | 54.7 / 79.7 | 68.159 | 31.492 | 20.6 | 120.9 → 167.5 | 149.3 | 4 | 4 / 4 |
| full-multi-common-c8 | 5.35 | 24/24 | 100 | 4 (5s×4) | 4/5 (4.17) | 57.4 / 5073.9 | 4.627 | 2.138 | 26.7 | 120.2 → 170.0 | 151.8 | 4 | 8 / 7 |
| full-multi-common-c16 | 6.49 | 32/32 | 154 | 24 (5s×24) | 4/8 (4.81) | 100.5 / 15158.5 | 2.097 | 0.969 | 42.5 | 120.4 → 175.0 | 156.8 | 4 | 14 / 13 |
| full-multi-mib-c1 | 6.16 | 24/24 | 168 | 0 | 7/7 (7.0) | 36.9 / 38.4 | 26.194 | 26.013 | 29.2 | 122.0 → 122.2 | 103.9 | 1 | 1 / 1 |
| full-multi-mib-c2 | 5.82 | 24/24 | 168 | 0 | 7/7 (7.0) | 59.2 / 71.6 | 33.08 | 32.851 | 33.2 | 122.1 → 142.4 | 124.1 | 2 | 2 / 2 |
| full-multi-mib-c4 | 5.82 | 24/24 | 168 | 0 | 7/7 (7.0) | 107.6 / 119.4 | 36.755 | 36.501 | 36.3 | 122.0 → 179.6 | 161.3 | 4 | 4 / 4 |
| full-multi-mib-c8 | 5.6 | 24/24 | 172 | 4 (5s×4) | 7/8 (7.17) | 94.0 / 5155.2 | 4.495 | 4.464 | 42.1 | 121.8 → 182.1 | 164.0 | 4 | 8 / 7 |
| full-multi-mib-c16 | 5.23 | 32/32 | 249 | 24 (5s×24) | 7/11 (7.78) | 116.6 / 15189.1 | 2.09 | 2.075 | 55.2 | 122.2 → 182.2 | 164.0 | 4 | 12 / 11 |
| full-multi-nearcap-c1 | 3.95 | 24/24 | 1056 | 0 | 44/44 (44.0) | 277.9 / 299.9 | 3.58 | 28.476 | 201.6 | 190.0 → 288.6 | 300.2 | 1 | 1 / 1 |
| full-multi-nearcap-c2 | 3.96 | 24/24 | 1056 | 0 | 44/44 (44.0) | 383.3 / 468.8 | 4.994 | 39.721 | 209.2 | 189.9 → 397.6 | 440.0 | 2 | 2 / 2 |
| full-multi-nearcap-c4 | 3.66 | 24/24 | 1056 | 0 | 44/44 (44.0) | 702.8 / 724.3 | 5.678 | 45.164 | 230.9 | 189.9 → 579.5 | 548.2 | 4 | 4 / 4 |
| full-multi-nearcap-c8 | 4.02 | 24/24 | 1060 | 4 (5s×4) | 44/45 (44.17) | 636.9 / 5753.7 | 3.459 | 27.512 | 222.0 | 189.8 → 523.2 | 485.7 | 4 | 8 / 8 |
| full-multi-nearcap-c16 | 3.84 | 32/32 | 1432 | 24 (5s×24) | 44/47 (44.75) | 645.4 / 15746.6 | 1.953 | 15.535 | 228.2 | 189.8 → 493.5 | 456.3 | 4 | 13 / 12 |
| full-same-common-c2 | 6.23 | 24/24 | 98 | 1 (5s×1) | 4/6 (4.08) | 22.1 / 48.9 | 4.517 | 2.087 | 26.4 | 121.0 → 121.9 | 103.5 | 1 | 2 / 2 |
| full-same-common-c4 | 5.73 | 24/24 | 102 | 6 (5s×6) | 4/7 (4.25) | 25.6 / 10108.3 | 1.576 | 0.728 | 44.8 | 120.2 → 122.2 | 104.0 | 1 | 4 / 4 |
| full-same-mib-c2 | 4.68 | 24/24 | 169 | 1 (5s×1) | 7/8 (7.04) | 34.4 / 62.5 | 4.395 | 4.364 | 35.3 | 122.1 → 123.7 | 104.4 | 1 | 2 / 2 |
| full-same-mib-c4 | 4.39 | 24/24 | 174 | 6 (5s×6) | 7/10 (7.25) | 36.5 / 10103.7 | 1.569 | 1.558 | 49.1 | 122.1 → 125.5 | 105.9 | 1 | 4 / 4 |
| full-same-nearcap-c2 | 4.24 | 24/24 | 1057 | 1 (5s×1) | 44/45 (44.04) | 267.9 / 285.3 | 2.918 | 23.209 | 201.0 | 188.9 → 270.1 | 233.7 | 1 | 2 / 2 |
| full-same-nearcap-c4 | 4.87 | 24/24 | 1063 | 6 (5s×6) | 44/48 (44.29) | 272.4 / 10331.6 | 1.436 | 11.426 | 206.7 | 190.0 → 252.5 | 213.7 | 1 | 4 / 4 |
| resume-multi-common-c1 | 6.65 | 24/24 | 125 | 0 | 5/6 (5.21) | 43.2 / 72.2 | 4.036 | 1.865 | 37.3 | 120.2 → 122.3 | 104.0 | 1 | 1 / 1 |
| resume-multi-common-c4 | 6.4 | 24/24 | 125 | 0 | 5/6 (5.21) | 51.9 / 104.8 | 15.295 | 7.067 | 26.3 | 120.3 → 166.7 | 148.5 | 4 | 4 / 4 |
| resume-multi-common-c8 | 6.37 | 24/24 | 129 | 4 (5s×4) | 5/7 (5.38) | 62.6 / 5119.2 | 4.116 | 1.902 | 32.8 | 120.4 → 154.6 | 136.4 | 4 | 8 / 8 |
| resume-multi-mib-c1 | 4.37 | 24/24 | 197 | 0 | 8/9 (8.21) | 51.3 / 68.9 | 3.932 | 3.905 | 42.5 | 122.1 → 122.9 | 103.9 | 1 | 1 / 1 |
| resume-multi-mib-c4 | 4.23 | 24/24 | 197 | 0 | 8/9 (8.21) | 73.1 / 140.9 | 13.895 | 13.799 | 36.8 | 122.0 → 178.2 | 160.0 | 4 | 4 / 4 |
| resume-multi-mib-c8 | 4.13 | 24/24 | 201 | 4 (5s×4) | 8/10 (8.38) | 113.4 / 5131.9 | 4.043 | 4.015 | 45.8 | 121.9 → 176.7 | 147.0 | 4 | 8 / 7 |
| resume-multi-nearcap-c1 | 4.77 | 24/24 | 1085 | 0 | 45/46 (45.21) | 292.1 / 306.9 | 2.026 | 16.115 | 209.6 | 189.9 → 262.4 | 214.7 | 1 | 1 / 1 |
| resume-multi-nearcap-c4 | 4.53 | 24/24 | 1085 | 0 | 45/46 (45.21) | 580.8 / 722.6 | 4.866 | 38.705 | 234.0 | 190.7 → 511.8 | 490.8 | 4 | 4 / 4 |
| resume-multi-nearcap-c8 | 4.75 | 24/24 | 1089 | 4 (5s×4) | 45/46 (45.38) | 591.5 / 5925.8 | 3.21 | 25.537 | 234.1 | 189.9 → 504.0 | 474.7 | 4 | 7 / 7 |

## Request latency by kind (client side, 200 only; 429 separately)

| scenario | probe | first | middle | final | rejected_429 | upload ms without 429 | upload ms with 429 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| burst-multi-common-c4 | 6.0 / 13.0 | 16.6 / 21.2 | 6.8 / 11.6 | 23.5 / 24.4 | — | 53.0 / 65.0 | — |
| burst-multi-mib-c4 | 6.6 / 10.2 | 16.7 / 25.3 | 11.8 / 13.5 | 34.1 / 35.5 | — | 104.3 / 112.2 | — |
| burst-multi-nearcap-c4 | 7.1 / 21.3 | 20.9 / 37.1 | 11.1 / 15.4 | 139.3 / 153.2 | — | 630.3 / 763.0 | — |
| burst-multi-nearcap-c8 | 12.1 / 24.6 | 18.0 / 27.3 | 10.4 / 12.2 | 142.7 / 160.4 | 4.7 / 12.4 | 603.6 / 649.3 | 5638.7 / 5702.6 |
| full-multi-common-c1 | 2.4 / 4.1 | 5.5 / 9.1 | 4.3 / 5.3 | 13.5 / 15.7 | — | 26.5 / 33.4 | — |
| full-multi-common-c2 | 3.5 / 5.5 | 9.2 / 11.7 | 6.0 / 7.7 | 15.7 / 18.4 | — | 34.5 / 42.6 | — |
| full-multi-common-c4 | 5.9 / 20.6 | 16.1 / 26.4 | 9.6 / 14.1 | 23.6 / 26.3 | — | 54.7 / 79.7 | — |
| full-multi-common-c8 | 6.4 / 14.2 | 15.7 / 23.7 | 9.3 / 13.4 | 24.0 / 27.8 | 8.2 / 9.1 | 56.5 / 68.6 | 5071.7 / 5074.3 |
| full-multi-common-c16 | 11.7 / 49.0 | 22.4 / 32.8 | 12.8 / 23.7 | 30.4 / 61.8 | 22.0 / 37.4 | 95.3 / 108.9 | 10139.0 / 15160.4 |
| full-multi-mib-c1 | 1.9 / 2.2 | 4.5 / 4.7 | 3.3 / 3.9 | 16.3 / 16.6 | — | 36.9 / 38.4 | — |
| full-multi-mib-c2 | 3.3 / 7.1 | 8.6 / 11.4 | 6.0 / 7.2 | 21.7 / 27.3 | — | 59.2 / 71.6 | — |
| full-multi-mib-c4 | 7.2 / 10.0 | 18.7 / 24.8 | 11.7 / 14.3 | 35.2 / 40.2 | — | 107.6 / 119.4 | — |
| full-multi-mib-c8 | 7.1 / 26.7 | 17.3 / 36.7 | 10.1 / 12.1 | 29.1 / 35.4 | 13.2 / 14.4 | 93.6 / 121.7 | 5153.4 / 5157.1 |
| full-multi-mib-c16 | 17.1 / 25.0 | 19.3 / 31.5 | 11.2 / 14.2 | 33.6 / 46.1 | 12.5 / 16.8 | 102.1 / 123.6 | 10161.1 / 15191.8 |
| full-multi-nearcap-c1 | 2.5 / 2.8 | 5.3 / 8.6 | 4.0 / 5.3 | 86.4 / 91.0 | — | 277.9 / 299.9 | — |
| full-multi-nearcap-c2 | 3.9 / 6.2 | 7.9 / 11.4 | 6.3 / 8.7 | 102.3 / 114.2 | — | 383.3 / 468.8 | — |
| full-multi-nearcap-c4 | 7.5 / 10.6 | 16.6 / 26.9 | 12.2 / 14.8 | 150.9 / 163.2 | — | 702.8 / 724.3 | — |
| full-multi-nearcap-c8 | 7.2 / 12.8 | 15.1 / 22.0 | 11.0 / 14.8 | 139.7 / 154.8 | 7.0 / 7.9 | 635.9 / 666.3 | 5753.4 / 5759.8 |
| full-multi-nearcap-c16 | 7.9 / 34.2 | 18.2 / 30.1 | 11.2 / 14.2 | 140.9 / 157.9 | 19.0 / 26.8 | 635.9 / 744.7 | 10723.3 / 15749.0 |
| full-same-common-c2 | 1.9 / 9.5 | 4.6 / 10.3 | 3.4 / 6.8 | 11.6 / 16.9 | 3.0 / 3.0 | 22.1 / 26.5 | 5065.9 / 5065.9 |
| full-same-common-c4 | 2.4 / 17.2 | 5.7 / 18.9 | 3.9 / 9.4 | 13.2 / 21.9 | 7.4 / 11.2 | 25.3 / 42.6 | 10108.3 / 15106.6 |
| full-same-mib-c2 | 1.7 / 9.8 | 4.0 / 10.4 | 3.0 / 4.9 | 15.7 / 19.7 | 9.7 / 9.7 | 34.4 / 35.5 | 5081.6 / 5081.6 |
| full-same-mib-c4 | 1.9 / 14.4 | 4.4 / 16.5 | 3.2 / 7.2 | 16.0 / 20.4 | 7.6 / 13.5 | 36.4 / 54.5 | 10103.7 / 15114.8 |
| full-same-nearcap-c2 | 2.5 / 3.8 | 5.1 / 6.3 | 3.9 / 4.8 | 88.3 / 93.2 | 6.5 / 6.5 | 267.9 / 284.9 | 5297.1 / 5297.1 |
| full-same-nearcap-c4 | 2.2 / 4.5 | 5.3 / 7.3 | 3.9 / 5.1 | 87.8 / 91.4 | 2.2 / 9.6 | 272.2 / 292.8 | 10331.6 / 15324.3 |
| resume-multi-common-c1 | 4.0 / 13.3 | 6.6 / 12.2 | 5.4 / 15.8 | 18.8 / 26.3 | — | 43.2 / 72.2 | — |
| resume-multi-common-c4 | 5.2 / 22.4 | 9.5 / 23.4 | 7.2 / 19.5 | 22.4 / 32.1 | — | 51.9 / 104.8 | — |
| resume-multi-common-c8 | 5.6 / 29.2 | 11.9 / 29.8 | 9.8 / 16.5 | 23.1 / 30.5 | 25.3 / 27.1 | 53.4 / 98.5 | 5116.5 / 5132.0 |
| resume-multi-mib-c1 | 3.0 / 7.0 | 5.4 / 6.9 | 4.2 / 6.8 | 18.7 / 24.6 | — | 51.3 / 68.9 | — |
| resume-multi-mib-c4 | 4.3 / 21.3 | 11.8 / 28.4 | 7.5 / 13.5 | 22.3 / 38.6 | — | 73.1 / 140.9 | — |
| resume-multi-mib-c8 | 6.2 / 14.8 | 16.8 / 31.3 | 10.9 / 20.0 | 35.2 / 46.1 | 8.9 / 9.2 | 101.4 / 150.6 | 5131.0 / 5132.3 |
| resume-multi-nearcap-c1 | 2.9 / 3.6 | 5.5 / 6.7 | 4.2 / 5.2 | 87.8 / 94.6 | — | 292.1 / 306.9 | — |
| resume-multi-nearcap-c4 | 5.5 / 10.1 | 13.4 / 21.8 | 9.6 / 13.9 | 159.9 / 224.1 | — | 580.8 / 722.6 | — |
| resume-multi-nearcap-c8 | 5.3 / 24.8 | 14.0 / 48.2 | 9.6 / 14.9 | 153.6 / 277.9 | 7.7 / 9.5 | 590.4 / 744.2 | 5920.5 / 5934.6 |

## Resume offsets

| scenario | interruption | photos | offset as expected | resume probe 429 | observed offsets |
| --- | --- | --- | --- | --- | --- |
| resume-multi-common-c1 | abort_body | 5 | 5 | 0 | 196608×5 |
| resume-multi-common-c1 | close_after_send | 5 | 5 | 0 | 393216×5 |
| resume-multi-common-c1 | lost_final | 4 | 4 | 0 | 484481×4 |
| resume-multi-common-c1 | lost_reply | 5 | 5 | 0 | 393216×5 |
| resume-multi-common-c1 | stop | 5 | 5 | 0 | 196608×5 |
| resume-multi-common-c4 | abort_body | 5 | 5 | 0 | 196608×5 |
| resume-multi-common-c4 | close_after_send | 5 | 5 | 0 | 393216×5 |
| resume-multi-common-c4 | lost_final | 4 | 4 | 0 | 484481×4 |
| resume-multi-common-c4 | lost_reply | 5 | 5 | 0 | 393216×5 |
| resume-multi-common-c4 | stop | 5 | 5 | 0 | 196608×5 |
| resume-multi-common-c8 | abort_body | 5 | 5 | 0 | 196608×5 |
| resume-multi-common-c8 | close_after_send | 5 | 5 | 0 | 393216×5 |
| resume-multi-common-c8 | lost_final | 4 | 4 | 0 | 484481×4 |
| resume-multi-common-c8 | lost_reply | 5 | 5 | 0 | 393216×5 |
| resume-multi-common-c8 | stop | 5 | 5 | 0 | 196608×5 |
| resume-multi-mib-c1 | abort_body | 5 | 5 | 0 | 589824×5 |
| resume-multi-mib-c1 | close_after_send | 5 | 5 | 0 | 786432×5 |
| resume-multi-mib-c1 | lost_final | 4 | 4 | 0 | 1041316×4 |
| resume-multi-mib-c1 | lost_reply | 5 | 5 | 0 | 786432×5 |
| resume-multi-mib-c1 | stop | 5 | 5 | 0 | 589824×5 |
| resume-multi-mib-c4 | abort_body | 5 | 5 | 0 | 589824×5 |
| resume-multi-mib-c4 | close_after_send | 5 | 5 | 0 | 786432×5 |
| resume-multi-mib-c4 | lost_final | 4 | 4 | 0 | 1041316×4 |
| resume-multi-mib-c4 | lost_reply | 5 | 5 | 0 | 786432×5 |
| resume-multi-mib-c4 | stop | 5 | 5 | 0 | 589824×5 |
| resume-multi-mib-c8 | abort_body | 5 | 5 | 0 | 589824×5 |
| resume-multi-mib-c8 | close_after_send | 5 | 5 | 0 | 786432×5 |
| resume-multi-mib-c8 | lost_final | 4 | 4 | 0 | 1041316×4 |
| resume-multi-mib-c8 | lost_reply | 5 | 5 | 0 | 786432×5 |
| resume-multi-mib-c8 | stop | 5 | 5 | 0 | 589824×5 |
| resume-multi-nearcap-c1 | abort_body | 5 | 5 | 0 | 4128768×5 |
| resume-multi-nearcap-c1 | close_after_send | 5 | 5 | 0 | 4325376×5 |
| resume-multi-nearcap-c1 | lost_final | 4 | 4 | 0 | 8340706×4 |
| resume-multi-nearcap-c1 | lost_reply | 5 | 5 | 0 | 4325376×5 |
| resume-multi-nearcap-c1 | stop | 5 | 5 | 0 | 4128768×5 |
| resume-multi-nearcap-c4 | abort_body | 5 | 5 | 0 | 4128768×5 |
| resume-multi-nearcap-c4 | close_after_send | 5 | 5 | 0 | 4325376×5 |
| resume-multi-nearcap-c4 | lost_final | 4 | 4 | 0 | 8340706×4 |
| resume-multi-nearcap-c4 | lost_reply | 5 | 5 | 0 | 4325376×5 |
| resume-multi-nearcap-c4 | stop | 5 | 5 | 0 | 4128768×5 |
| resume-multi-nearcap-c8 | abort_body | 5 | 5 | 0 | 4128768×5 |
| resume-multi-nearcap-c8 | close_after_send | 5 | 5 | 0 | 4325376×5 |
| resume-multi-nearcap-c8 | lost_final | 4 | 4 | 0 | 8340706×4 |
| resume-multi-nearcap-c8 | lost_reply | 5 | 5 | 0 | 4325376×5 |
| resume-multi-nearcap-c8 | stop | 5 | 5 | 0 | 4128768×5 |

## Checks after each scenario

| scenario | download SHA-256 | verify confirmed | rows complete | orphan chunks | quota = rows | site quota (objects, bytes, pending) | expected | quota tool | API error lines | API exit |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| burst-multi-common-c4 | 24/24 | 24/24 | 24/24 | 0 | True | [25, 12112025, 0] | [25, 12112025, 0] | 0: photo quota consistent: 6 scope rows | 0 | SIGTERM/SIGTERM |
| burst-multi-mib-c4 | 24/24 | 24/24 | 24/24 | 0 | True | [25, 26032900, 0] | [25, 26032900, 0] | 0: photo quota consistent: 6 scope rows | 0 | SIGTERM/SIGTERM |
| burst-multi-nearcap-c4 | 24/24 | 24/24 | 24/24 | 0 | True | [25, 208517650, 0] | [25, 208517650, 0] | 0: photo quota consistent: 6 scope rows | 0 | SIGTERM/SIGTERM |
| burst-multi-nearcap-c8 | 24/24 | 24/24 | 24/24 | 0 | True | [25, 208517650, 0] | [25, 208517650, 0] | 0: photo quota consistent: 10 scope rows | 0 | SIGTERM/SIGTERM |
| full-multi-common-c1 | 24/24 | 24/24 | 24/24 | 0 | True | [25, 12112025, 0] | [25, 12112025, 0] | 0: photo quota consistent: 3 scope rows | 0 | SIGTERM/SIGTERM |
| full-multi-common-c2 | 24/24 | 24/24 | 24/24 | 0 | True | [25, 12112025, 0] | [25, 12112025, 0] | 0: photo quota consistent: 4 scope rows | 0 | SIGTERM/SIGTERM |
| full-multi-common-c4 | 24/24 | 24/24 | 24/24 | 0 | True | [25, 12112025, 0] | [25, 12112025, 0] | 0: photo quota consistent: 6 scope rows | 0 | SIGTERM/SIGTERM |
| full-multi-common-c8 | 24/24 | 24/24 | 24/24 | 0 | True | [25, 12112025, 0] | [25, 12112025, 0] | 0: photo quota consistent: 10 scope rows | 0 | SIGTERM/SIGTERM |
| full-multi-common-c16 | 32/32 | 32/32 | 32/32 | 0 | True | [33, 15987873, 0] | [33, 15987873, 0] | 0: photo quota consistent: 18 scope rows | 0 | SIGTERM/SIGTERM |
| full-multi-mib-c1 | 24/24 | 24/24 | 24/24 | 0 | True | [25, 26032900, 0] | [25, 26032900, 0] | 0: photo quota consistent: 3 scope rows | 0 | SIGTERM/SIGTERM |
| full-multi-mib-c2 | 24/24 | 24/24 | 24/24 | 0 | True | [25, 26032900, 0] | [25, 26032900, 0] | 0: photo quota consistent: 4 scope rows | 0 | SIGTERM/SIGTERM |
| full-multi-mib-c4 | 24/24 | 24/24 | 24/24 | 0 | True | [25, 26032900, 0] | [25, 26032900, 0] | 0: photo quota consistent: 6 scope rows | 0 | SIGTERM/SIGTERM |
| full-multi-mib-c8 | 24/24 | 24/24 | 24/24 | 0 | True | [25, 26032900, 0] | [25, 26032900, 0] | 0: photo quota consistent: 10 scope rows | 0 | SIGTERM/SIGTERM |
| full-multi-mib-c16 | 32/32 | 32/32 | 32/32 | 0 | True | [33, 34363428, 0] | [33, 34363428, 0] | 0: photo quota consistent: 18 scope rows | 0 | SIGTERM/SIGTERM |
| full-multi-nearcap-c1 | 24/24 | 24/24 | 24/24 | 0 | True | [25, 208517650, 0] | [25, 208517650, 0] | 0: photo quota consistent: 3 scope rows | 0 | SIGTERM/SIGTERM |
| full-multi-nearcap-c2 | 24/24 | 24/24 | 24/24 | 0 | True | [25, 208517650, 0] | [25, 208517650, 0] | 0: photo quota consistent: 4 scope rows | 0 | SIGTERM/SIGTERM |
| full-multi-nearcap-c4 | 24/24 | 24/24 | 24/24 | 0 | True | [25, 208517650, 0] | [25, 208517650, 0] | 0: photo quota consistent: 6 scope rows | 0 | SIGTERM/SIGTERM |
| full-multi-nearcap-c8 | 24/24 | 24/24 | 24/24 | 0 | True | [25, 208517650, 0] | [25, 208517650, 0] | 0: photo quota consistent: 10 scope rows | 0 | SIGTERM/SIGTERM |
| full-multi-nearcap-c16 | 32/32 | 32/32 | 32/32 | 0 | True | [33, 275243298, 0] | [33, 275243298, 0] | 0: photo quota consistent: 18 scope rows | 0 | SIGTERM/SIGTERM |
| full-same-common-c2 | 24/24 | 24/24 | 24/24 | 0 | True | [25, 12112025, 0] | [25, 12112025, 0] | 0: photo quota consistent: 3 scope rows | 0 | SIGTERM/SIGTERM |
| full-same-common-c4 | 24/24 | 24/24 | 24/24 | 0 | True | [25, 12112025, 0] | [25, 12112025, 0] | 0: photo quota consistent: 3 scope rows | 0 | SIGTERM/SIGTERM |
| full-same-mib-c2 | 24/24 | 24/24 | 24/24 | 0 | True | [25, 26032900, 0] | [25, 26032900, 0] | 0: photo quota consistent: 3 scope rows | 0 | SIGTERM/SIGTERM |
| full-same-mib-c4 | 24/24 | 24/24 | 24/24 | 0 | True | [25, 26032900, 0] | [25, 26032900, 0] | 0: photo quota consistent: 3 scope rows | 0 | SIGTERM/SIGTERM |
| full-same-nearcap-c2 | 24/24 | 24/24 | 24/24 | 0 | True | [25, 208517650, 0] | [25, 208517650, 0] | 0: photo quota consistent: 3 scope rows | 0 | SIGTERM/SIGTERM |
| full-same-nearcap-c4 | 24/24 | 24/24 | 24/24 | 0 | True | [25, 208517650, 0] | [25, 208517650, 0] | 0: photo quota consistent: 3 scope rows | 0 | SIGTERM/SIGTERM |
| resume-multi-common-c1 | 24/24 | 24/24 | 24/24 | 0 | True | [25, 12112025, 0] | [25, 12112025, 0] | 0: photo quota consistent: 3 scope rows | 0 | SIGTERM/SIGTERM |
| resume-multi-common-c4 | 24/24 | 24/24 | 24/24 | 0 | True | [25, 12112025, 0] | [25, 12112025, 0] | 0: photo quota consistent: 6 scope rows | 0 | SIGTERM/SIGTERM |
| resume-multi-common-c8 | 24/24 | 24/24 | 24/24 | 0 | True | [25, 12112025, 0] | [25, 12112025, 0] | 0: photo quota consistent: 10 scope rows | 0 | SIGTERM/SIGTERM |
| resume-multi-mib-c1 | 24/24 | 24/24 | 24/24 | 0 | True | [25, 26032900, 0] | [25, 26032900, 0] | 0: photo quota consistent: 3 scope rows | 0 | SIGTERM/SIGTERM |
| resume-multi-mib-c4 | 24/24 | 24/24 | 24/24 | 0 | True | [25, 26032900, 0] | [25, 26032900, 0] | 0: photo quota consistent: 6 scope rows | 0 | SIGTERM/SIGTERM |
| resume-multi-mib-c8 | 24/24 | 24/24 | 24/24 | 0 | True | [25, 26032900, 0] | [25, 26032900, 0] | 0: photo quota consistent: 10 scope rows | 0 | SIGTERM/SIGTERM |
| resume-multi-nearcap-c1 | 24/24 | 24/24 | 24/24 | 0 | True | [25, 208517650, 0] | [25, 208517650, 0] | 0: photo quota consistent: 3 scope rows | 0 | SIGTERM/SIGTERM |
| resume-multi-nearcap-c4 | 24/24 | 24/24 | 24/24 | 0 | True | [25, 208517650, 0] | [25, 208517650, 0] | 0: photo quota consistent: 6 scope rows | 0 | SIGTERM/SIGTERM |
| resume-multi-nearcap-c8 | 24/24 | 24/24 | 24/24 | 0 | True | [25, 208517650, 0] | [25, 208517650, 0] | 0: photo quota consistent: 10 scope rows | 0 | SIGTERM/SIGTERM |

## Database and server probes

| scenario | PG active max | PG idle in tx max | PG lock waits max | lock-wait samples by statement | pool overflow max | pool waits | threads busy / waiting | rejected by |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| burst-multi-common-c4 | 4 | 4 | 2 | transactionid: UPDATE photo_quotas SET object_count=(ph ×13; transactionid: INSERT INTO photo_quotas (scope, scope_i ×3; tuple: UPDATE photo_quotas SET object_count=(ph ×2 | 0 | 0 | 4 / 0 | — |
| burst-multi-mib-c4 | 4 | 4 | 3 | transactionid: UPDATE photo_quotas SET object_count=(ph ×18; transactionid: INSERT INTO photo_quotas (scope, scope_i ×5; tuple: UPDATE photo_quotas SET object_count=(ph ×2; extend: INSERT INTO meal_photo_chunks (user_id, ×2 | 0 | 0 | 4 / 0 | — |
| burst-multi-nearcap-c4 | 4 | 4 | 3 | transactionid: UPDATE photo_quotas SET object_count=(ph ×29; extend: INSERT INTO meal_photo_chunks (user_id, ×24; transactionid: INSERT INTO photo_quotas (scope, scope_i ×8; tuple: UPDATE photo_quotas SET object_count=(ph ×6 | 0 | 0 | 4 / 0 | — |
| burst-multi-nearcap-c8 | 4 | 4 | 4 | transactionid: UPDATE photo_quotas SET object_count=(ph ×45; extend: INSERT INTO meal_photo_chunks (user_id, ×31; tuple: UPDATE photo_quotas SET object_count=(ph ×8; transactionid: INSERT INTO photo_quotas (scope, scope_i ×6 | 0 | 0 | 8 / 0 | {'photo:route': 16} |
| full-multi-common-c1 | 1 | 1 | 0 | — | 0 | 0 | 1 / 0 | — |
| full-multi-common-c2 | 2 | 2 | 1 | transactionid: INSERT INTO photo_quotas (scope, scope_i ×3 | 0 | 0 | 2 / 0 | — |
| full-multi-common-c4 | 4 | 4 | 3 | transactionid: UPDATE photo_quotas SET object_count=(ph ×10; transactionid: INSERT INTO photo_quotas (scope, scope_i ×7; tuple: UPDATE photo_quotas SET object_count=(ph ×2 | 0 | 0 | 4 / 0 | — |
| full-multi-common-c8 | 3 | 4 | 2 | transactionid: UPDATE photo_quotas SET object_count=(ph ×15; tuple: UPDATE photo_quotas SET object_count=(ph ×2 | 0 | 0 | 8 / 0 | {'photo:route': 4} |
| full-multi-common-c16 | 4 | 4 | 3 | transactionid: UPDATE photo_quotas SET object_count=(ph ×21; transactionid: INSERT INTO photo_quotas (scope, scope_i ×11; tuple: UPDATE photo_quotas SET object_count=(ph ×5; extend: INSERT INTO meal_photo_chunks (user_id, ×2 | 4 | 0 | 16 / 0 | {'photo:route': 24} |
| full-multi-mib-c1 | 1 | 1 | 0 | — | 0 | 0 | 1 / 0 | — |
| full-multi-mib-c2 | 2 | 2 | 1 | transactionid: INSERT INTO photo_quotas (scope, scope_i ×2 | 0 | 0 | 2 / 0 | — |
| full-multi-mib-c4 | 4 | 4 | 3 | transactionid: UPDATE photo_quotas SET object_count=(ph ×16; transactionid: INSERT INTO photo_quotas (scope, scope_i ×10; tuple: UPDATE photo_quotas SET object_count=(ph ×2; extend: INSERT INTO meal_photo_chunks (user_id, ×1 | 0 | 0 | 4 / 0 | — |
| full-multi-mib-c8 | 4 | 4 | 3 | transactionid: UPDATE photo_quotas SET object_count=(ph ×12; transactionid: INSERT INTO photo_quotas (scope, scope_i ×9; extend: INSERT INTO meal_photo_chunks (user_id, ×1; tuple: UPDATE photo_quotas SET object_count=(ph ×1 | 0 | 0 | 8 / 0 | {'photo:route': 4} |
| full-multi-mib-c16 | 4 | 7 | 3 | transactionid: UPDATE photo_quotas SET object_count=(ph ×22; transactionid: INSERT INTO photo_quotas (scope, scope_i ×10; tuple: UPDATE photo_quotas SET object_count=(ph ×1 | 2 | 0 | 16 / 0 | {'photo:route': 24} |
| full-multi-nearcap-c1 | 1 | 1 | 0 | — | 0 | 0 | 1 / 0 | — |
| full-multi-nearcap-c2 | 2 | 2 | 2 | extend: INSERT INTO meal_photo_chunks (user_id, ×16; transactionid: UPDATE photo_quotas SET object_count=(ph ×16 | 0 | 0 | 2 / 0 | — |
| full-multi-nearcap-c4 | 4 | 4 | 3 | transactionid: UPDATE photo_quotas SET object_count=(ph ×37; extend: INSERT INTO meal_photo_chunks (user_id, ×23; transactionid: INSERT INTO photo_quotas (scope, scope_i ×9; tuple: UPDATE photo_quotas SET object_count=(ph ×8 | 0 | 0 | 4 / 0 | — |
| full-multi-nearcap-c8 | 4 | 4 | 3 | transactionid: UPDATE photo_quotas SET object_count=(ph ×38; extend: INSERT INTO meal_photo_chunks (user_id, ×32; transactionid: INSERT INTO photo_quotas (scope, scope_i ×9; tuple: UPDATE photo_quotas SET object_count=(ph ×9 | 0 | 0 | 8 / 0 | {'photo:route': 4} |
| full-multi-nearcap-c16 | 4 | 6 | 3 | transactionid: UPDATE photo_quotas SET object_count=(ph ×59; extend: INSERT INTO meal_photo_chunks (user_id, ×30; tuple: UPDATE photo_quotas SET object_count=(ph ×17; transactionid: INSERT INTO photo_quotas (scope, scope_i ×13 | 3 | 0 | 16 / 0 | {'photo:route': 24} |
| full-same-common-c2 | 1 | 1 | 0 | — | 0 | 0 | 2 / 0 | {'photo:account': 1} |
| full-same-common-c4 | 4 | 1 | 0 | — | 0 | 0 | 4 / 0 | {'photo:account': 6} |
| full-same-mib-c2 | 1 | 1 | 0 | — | 0 | 0 | 2 / 0 | {'photo:account': 1} |
| full-same-mib-c4 | 1 | 2 | 0 | — | 0 | 0 | 4 / 0 | {'photo:account': 6} |
| full-same-nearcap-c2 | 1 | 1 | 0 | — | 0 | 0 | 2 / 0 | {'photo:account': 1} |
| full-same-nearcap-c4 | 1 | 1 | 0 | — | 0 | 0 | 4 / 0 | {'photo:account': 6} |
| resume-multi-common-c1 | 1 | 1 | 0 | — | 0 | 0 | 1 / 0 | — |
| resume-multi-common-c4 | 4 | 4 | 3 | transactionid: INSERT INTO photo_quotas (scope, scope_i ×4; transactionid: UPDATE photo_quotas SET object_count=(ph ×3; tuple: UPDATE photo_quotas SET object_count=(ph ×2 | 0 | 0 | 4 / 0 | — |
| resume-multi-common-c8 | 3 | 5 | 2 | transactionid: INSERT INTO photo_quotas (scope, scope_i ×4; transactionid: UPDATE photo_quotas SET object_count=(ph ×2; tuple: UPDATE photo_quotas SET object_count=(ph ×1 | 0 | 0 | 8 / 0 | {'photo:route': 4} |
| resume-multi-mib-c1 | 1 | 1 | 0 | — | 0 | 0 | 1 / 0 | — |
| resume-multi-mib-c4 | 4 | 3 | 3 | transactionid: INSERT INTO photo_quotas (scope, scope_i ×7; transactionid: UPDATE photo_quotas SET object_count=(ph ×6; tuple: UPDATE photo_quotas SET object_count=(ph ×1 | 0 | 0 | 4 / 0 | — |
| resume-multi-mib-c8 | 4 | 3 | 2 | transactionid: UPDATE photo_quotas SET object_count=(ph ×9; transactionid: INSERT INTO photo_quotas (scope, scope_i ×8; tuple: UPDATE photo_quotas SET object_count=(ph ×2; extend: INSERT INTO meal_photo_chunks (user_id, ×2 | 0 | 0 | 8 / 0 | {'photo:route': 4} |
| resume-multi-nearcap-c1 | 1 | 1 | 0 | — | 0 | 0 | 1 / 0 | — |
| resume-multi-nearcap-c4 | 4 | 4 | 3 | transactionid: UPDATE photo_quotas SET object_count=(ph ×25; extend: INSERT INTO meal_photo_chunks (user_id, ×14; tuple: UPDATE photo_quotas SET object_count=(ph ×7; transactionid: INSERT INTO photo_quotas (scope, scope_i ×3 | 0 | 0 | 4 / 0 | — |
| resume-multi-nearcap-c8 | 4 | 4 | 2 | transactionid: UPDATE photo_quotas SET object_count=(ph ×27; extend: INSERT INTO meal_photo_chunks (user_id, ×21; tuple: UPDATE photo_quotas SET object_count=(ph ×6; transactionid: INSERT INTO photo_quotas (scope, scope_i ×1 | 0 | 0 | 7 / 0 | {'photo:route': 4} |
