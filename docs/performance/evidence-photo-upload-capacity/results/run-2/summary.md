# Photo upload capacity summary

Times in ms (p50 / p95, nearest rank). Memory in MiB of the API process (RSS; footprint is macOS phys_footprint). Container memory was not measured.

## Uploads

| scenario | load 1m | photos ok | requests | 429 (Retry-After) | round trips p50/max (mean) | upload ms | photos/s | MiB/s | API CPU ms/photo | RSS before → peak | footprint peak | photo in flight | PG backends / pool out |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| burst-multi-common-c4 | 4.5 | 24/24 | 96 | 0 | 4/4 (4.0) | 53.7 / 77.2 | 66.993 | 30.953 | 20.5 | 120.6 → 166.9 | 148.7 | 4 | 4 / 4 |
| burst-multi-mib-c4 | 4.81 | 24/24 | 168 | 0 | 7/7 (7.0) | 90.7 / 124.6 | 40.207 | 39.928 | 33.8 | 121.9 → 179.9 | 161.6 | 4 | 4 / 4 |
| burst-multi-nearcap-c4 | 5.44 | 24/24 | 1056 | 0 | 44/44 (44.0) | 603.1 / 772.9 | 6.225 | 49.514 | 211.9 | 189.9 → 546.1 | 558.7 | 4 | 4 / 4 |
| burst-multi-nearcap-c8 | 5.37 | 24/24 | 1084 | 16 (5s×16) | 45/47 (45.17) | 5673.3 / 5743.1 | 1.081 | 8.597 | 248.8 | 190.7 → 499.9 | 473.4 | 4 | 8 / 8 |
| full-multi-common-c1 | 5.77 | 24/24 | 96 | 0 | 4/4 (4.0) | 22.3 / 45.5 | 38.975 | 18.008 | 19.1 | 120.1 → 121.4 | 103.1 | 1 | 1 / 1 |
| full-multi-common-c2 | 5.79 | 24/24 | 96 | 0 | 4/4 (4.0) | 31.8 / 47.8 | 59.877 | 27.665 | 19.1 | 120.1 → 134.9 | 116.6 | 2 | 2 / 2 |
| full-multi-common-c4 | 5.79 | 24/24 | 96 | 0 | 4/4 (4.0) | 57.5 / 80.8 | 65.87 | 30.434 | 21.1 | 120.2 → 167.2 | 148.9 | 4 | 4 / 4 |
| full-multi-common-c8 | 5.97 | 24/24 | 100 | 4 (5s×4) | 4/5 (4.17) | 60.8 / 5094.2 | 4.6 | 2.125 | 28.1 | 120.1 → 168.7 | 150.5 | 4 | 7 / 7 |
| full-multi-common-c16 | 5.73 | 32/32 | 154 | 24 (5s×24) | 4/8 (4.81) | 74.6 / 15116.4 | 2.106 | 0.973 | 37.0 | 120.1 → 168.4 | 150.2 | 4 | 10 / 9 |
| full-multi-mib-c1 | 4.5 | 24/24 | 168 | 0 | 7/7 (7.0) | 43.5 / 60.7 | 21.515 | 21.366 | 34.0 | 122.4 → 124.7 | 106.4 | 1 | 1 / 1 |
| full-multi-mib-c2 | 5.1 | 24/24 | 168 | 0 | 7/7 (7.0) | 51.3 / 88.7 | 36.637 | 36.383 | 31.1 | 122.1 → 141.1 | 122.9 | 2 | 2 / 2 |
| full-multi-mib-c4 | 4.77 | 24/24 | 168 | 0 | 7/7 (7.0) | 100.3 / 156.0 | 34.268 | 34.031 | 37.6 | 122.2 → 182.1 | 163.8 | 4 | 4 / 4 |
| full-multi-mib-c8 | 4.77 | 24/24 | 172 | 4 (5s×4) | 7/8 (7.17) | 127.9 / 5211.1 | 4.409 | 4.378 | 49.4 | 121.9 → 183.7 | 163.0 | 4 | 8 / 7 |
| full-multi-mib-c16 | 4.87 | 32/32 | 249 | 24 (5s×24) | 7/11 (7.78) | 107.9 / 15237.2 | 2.086 | 2.072 | 58.2 | 122.1 → 186.2 | 168.0 | 4 | 12 / 15 |
| full-multi-nearcap-c1 | 4.81 | 24/24 | 1056 | 0 | 44/44 (44.0) | 257.9 / 320.1 | 3.781 | 30.075 | 190.1 | 189.7 → 279.2 | 296.6 | 1 | 1 / 1 |
| full-multi-nearcap-c2 | 4.48 | 24/24 | 1056 | 0 | 44/44 (44.0) | 398.7 / 485.8 | 4.948 | 39.359 | 207.6 | 189.9 → 409.0 | 387.8 | 2 | 2 / 2 |
| full-multi-nearcap-c4 | 4.49 | 24/24 | 1056 | 0 | 44/44 (44.0) | 718.6 / 844.4 | 5.359 | 42.631 | 233.3 | 189.6 → 576.9 | 590.5 | 4 | 4 / 4 |
| full-multi-nearcap-c8 | 4.65 | 24/24 | 1060 | 4 (5s×4) | 44/45 (44.17) | 679.8 / 5759.9 | 3.328 | 26.471 | 228.2 | 189.8 → 535.4 | 489.2 | 4 | 8 / 7 |
| full-multi-nearcap-c16 | 4.63 | 32/32 | 1434 | 24 (5s×24) | 44/48 (44.81) | 706.0 / 15796.9 | 1.94 | 15.431 | 236.4 | 190.0 → 496.6 | 465.0 | 4 | 12 / 12 |
| full-same-common-c2 | 5.68 | 24/24 | 97 | 1 (5s×1) | 4/5 (4.04) | 22.9 / 37.8 | 4.521 | 2.089 | 24.4 | 120.6 → 121.0 | 102.5 | 1 | 2 / 2 |
| full-same-common-c4 | 5.3 | 24/24 | 102 | 6 (5s×6) | 4/7 (4.25) | 28.0 / 10097.8 | 1.578 | 0.729 | 40.0 | 121.8 → 123.0 | 104.7 | 1 | 4 / 4 |
| full-same-mib-c2 | 5.04 | 24/24 | 170 | 1 (5s×1) | 7/9 (7.08) | 36.9 / 79.0 | 4.328 | 4.298 | 39.5 | 122.2 → 124.0 | 105.3 | 1 | 2 / 2 |
| full-same-mib-c4 | 4.81 | 24/24 | 174 | 6 (5s×6) | 7/10 (7.25) | 38.4 / 10098.5 | 1.568 | 1.557 | 57.6 | 122.0 → 124.9 | 106.6 | 1 | 4 / 4 |
| full-same-nearcap-c2 | 5.09 | 24/24 | 1057 | 1 (5s×1) | 44/45 (44.04) | 248.9 / 343.4 | 2.911 | 23.152 | 194.0 | 189.6 → 271.0 | 229.4 | 1 | 2 / 2 |
| full-same-nearcap-c4 | 5.24 | 24/24 | 1062 | 6 (5s×6) | 44/47 (44.25) | 266.9 / 10336.4 | 1.423 | 11.321 | 208.6 | 190.8 → 244.6 | 229.9 | 1 | 4 / 4 |
| resume-multi-common-c1 | 4.81 | 24/24 | 125 | 0 | 5/6 (5.21) | 41.7 / 68.3 | 4.098 | 1.893 | 34.5 | 120.2 → 120.5 | 102.2 | 1 | 1 / 1 |
| resume-multi-common-c4 | 4.9 | 24/24 | 125 | 0 | 5/6 (5.21) | 62.6 / 82.3 | 15.143 | 6.996 | 26.1 | 120.4 → 152.7 | 134.4 | 4 | 4 / 4 |
| resume-multi-common-c8 | 4.67 | 24/24 | 129 | 4 (5s×4) | 5/7 (5.38) | 65.1 / 5103.5 | 4.113 | 1.901 | 31.5 | 120.5 → 163.5 | 135.4 | 4 | 8 / 7 |
| resume-multi-mib-c1 | 5.41 | 24/24 | 197 | 0 | 8/9 (8.21) | 60.9 / 95.4 | 3.777 | 3.751 | 50.8 | 122.2 → 123.7 | 104.5 | 1 | 1 / 1 |
| resume-multi-mib-c4 | 5.09 | 24/24 | 197 | 0 | 8/9 (8.21) | 71.4 / 137.8 | 13.813 | 13.717 | 38.0 | 122.2 → 179.4 | 161.2 | 4 | 4 / 4 |
| resume-multi-mib-c8 | 4.85 | 24/24 | 201 | 4 (5s×4) | 8/9 (8.38) | 108.8 / 5231.1 | 3.972 | 3.944 | 49.9 | 122.2 → 180.9 | 156.4 | 4 | 8 / 8 |
| resume-multi-nearcap-c1 | 5.34 | 24/24 | 1085 | 0 | 45/46 (45.21) | 279.4 / 356.1 | 2.044 | 16.258 | 206.8 | 190.2 → 254.2 | 229.3 | 1 | 1 / 1 |
| resume-multi-nearcap-c4 | 4.8 | 24/24 | 1085 | 0 | 45/46 (45.21) | 513.9 / 674.8 | 5.4 | 42.952 | 211.5 | 189.9 → 485.5 | 494.2 | 4 | 4 / 4 |
| resume-multi-nearcap-c8 | 4.65 | 24/24 | 1089 | 4 (5s×4) | 45/47 (45.38) | 497.0 / 5721.0 | 3.314 | 26.358 | 215.6 | 189.8 → 473.1 | 432.2 | 4 | 8 / 7 |

## Request latency by kind (client side, 200 only; 429 separately)

| scenario | probe | first | middle | final | rejected_429 | upload ms without 429 | upload ms with 429 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| burst-multi-common-c4 | 5.9 / 17.1 | 17.2 / 24.4 | 7.6 / 12.2 | 23.6 / 25.2 | — | 53.7 / 77.2 | — |
| burst-multi-mib-c4 | 6.2 / 24.7 | 17.2 / 26.4 | 9.9 / 11.9 | 30.5 / 32.5 | — | 90.7 / 124.6 | — |
| burst-multi-nearcap-c4 | 6.4 / 9.8 | 16.5 / 23.0 | 10.7 / 13.4 | 134.2 / 180.7 | — | 603.1 / 772.9 | — |
| burst-multi-nearcap-c8 | 8.9 / 40.4 | 17.3 / 27.8 | 11.2 / 14.6 | 148.2 / 165.2 | 5.2 / 16.0 | 651.6 / 707.3 | 5717.9 / 10767.2 |
| full-multi-common-c1 | 2.0 / 5.1 | 4.5 / 10.2 | 3.4 / 5.7 | 11.7 / 18.3 | — | 22.3 / 45.5 | — |
| full-multi-common-c2 | 3.0 / 7.5 | 7.9 / 13.0 | 5.5 / 7.0 | 14.9 / 18.5 | — | 31.8 / 47.8 | — |
| full-multi-common-c4 | 6.0 / 16.9 | 16.9 / 27.4 | 9.9 / 13.8 | 24.6 / 27.9 | — | 57.5 / 80.8 | — |
| full-multi-common-c8 | 6.9 / 20.7 | 17.9 / 30.5 | 10.5 / 15.5 | 26.2 / 29.9 | 13.1 / 14.5 | 58.9 / 81.8 | 5094.1 / 5094.4 |
| full-multi-common-c16 | 8.1 / 20.4 | 19.1 / 30.8 | 12.5 / 18.1 | 29.1 / 33.8 | 10.6 / 14.6 | 68.1 / 78.8 | 10099.9 / 15119.2 |
| full-multi-mib-c1 | 2.2 / 7.0 | 5.1 / 10.4 | 3.9 / 5.9 | 17.6 / 28.4 | — | 43.5 / 60.7 | — |
| full-multi-mib-c2 | 2.9 / 11.4 | 7.5 / 19.1 | 5.1 / 7.2 | 19.7 / 21.4 | — | 51.3 / 88.7 | — |
| full-multi-mib-c4 | 6.5 / 30.2 | 18.4 / 39.1 | 11.4 / 26.8 | 32.9 / 41.9 | — | 100.3 / 156.0 | — |
| full-multi-mib-c8 | 7.9 / 15.5 | 20.1 / 31.5 | 12.9 / 33.0 | 33.2 / 50.0 | 8.7 / 9.0 | 122.7 / 144.9 | 5201.4 / 5212.4 |
| full-multi-mib-c16 | 14.5 / 46.2 | 21.8 / 47.7 | 11.8 / 15.8 | 34.7 / 42.7 | 21.2 / 32.1 | 104.5 / 131.0 | 10241.1 / 15238.5 |
| full-multi-nearcap-c1 | 2.2 / 3.2 | 4.9 / 9.5 | 3.7 / 5.2 | 85.3 / 92.4 | — | 257.9 / 320.1 | — |
| full-multi-nearcap-c2 | 3.6 / 8.5 | 8.4 / 13.3 | 6.5 / 8.1 | 101.4 / 106.6 | — | 398.7 / 485.8 | — |
| full-multi-nearcap-c4 | 7.1 / 24.9 | 18.0 / 58.7 | 12.6 / 19.7 | 143.1 / 158.3 | — | 718.6 / 844.4 | — |
| full-multi-nearcap-c8 | 8.2 / 20.8 | 18.4 / 29.3 | 11.7 / 15.4 | 144.6 / 150.6 | 12.9 / 14.6 | 674.7 / 756.0 | 5758.5 / 5761.8 |
| full-multi-nearcap-c16 | 9.6 / 27.8 | 20.8 / 36.9 | 11.7 / 16.1 | 141.3 / 162.8 | 10.0 / 16.9 | 689.4 / 709.5 | 10702.4 / 15797.6 |
| full-same-common-c2 | 2.1 / 6.6 | 4.7 / 8.4 | 3.7 / 5.9 | 12.1 / 16.0 | 6.2 / 6.2 | 22.9 / 25.0 | 5054.6 / 5054.6 |
| full-same-common-c4 | 2.7 / 12.3 | 6.0 / 16.7 | 4.5 / 6.9 | 14.3 / 19.0 | 7.0 / 8.8 | 27.7 / 47.5 | 10097.8 / 15085.2 |
| full-same-mib-c2 | 2.0 / 13.1 | 4.5 / 9.4 | 3.2 / 5.6 | 16.0 / 21.4 | 5.3 / 5.3 | 36.9 / 56.6 | 5080.4 / 5080.4 |
| full-same-mib-c4 | 2.1 / 13.7 | 4.7 / 17.6 | 3.3 / 7.8 | 16.4 / 22.9 | 8.0 / 15.7 | 37.1 / 56.3 | 10098.5 / 15124.7 |
| full-same-nearcap-c2 | 2.0 / 9.9 | 4.9 / 12.6 | 3.5 / 5.0 | 84.9 / 93.5 | 6.0 / 6.0 | 248.9 / 324.8 | 5308.7 / 5308.7 |
| full-same-nearcap-c4 | 2.2 / 6.9 | 5.2 / 8.5 | 3.7 / 5.8 | 87.0 / 95.1 | 2.2 / 5.8 | 264.1 / 300.0 | 10336.4 / 15424.0 |
| resume-multi-common-c1 | 4.0 / 9.1 | 6.0 / 13.2 | 6.4 / 13.2 | 17.3 / 26.0 | — | 41.7 / 68.3 | — |
| resume-multi-common-c4 | 5.9 / 13.5 | 15.7 / 21.4 | 8.6 / 14.9 | 25.6 / 34.7 | — | 62.6 / 82.3 | — |
| resume-multi-common-c8 | 6.4 / 15.3 | 15.1 / 26.8 | 6.8 / 12.8 | 24.3 / 33.2 | 9.2 / 9.5 | 56.5 / 77.0 | 5100.9 / 5104.2 |
| resume-multi-mib-c1 | 3.9 / 10.0 | 5.4 / 9.0 | 4.2 / 11.8 | 23.3 / 31.9 | — | 60.9 / 95.4 | — |
| resume-multi-mib-c4 | 4.3 / 15.7 | 9.1 / 24.0 | 6.1 / 15.5 | 24.1 / 46.6 | — | 71.4 / 137.8 | — |
| resume-multi-mib-c8 | 5.8 / 26.4 | 16.3 / 31.8 | 9.6 / 21.5 | 34.9 / 77.1 | 12.9 / 14.8 | 100.7 / 158.9 | 5215.7 / 5256.0 |
| resume-multi-nearcap-c1 | 3.9 / 6.3 | 5.3 / 8.5 | 3.9 / 5.9 | 86.3 / 93.2 | — | 279.4 / 356.1 | — |
| resume-multi-nearcap-c4 | 5.1 / 18.1 | 9.9 / 27.1 | 8.4 / 12.0 | 139.6 / 218.4 | — | 513.9 / 674.8 | — |
| resume-multi-nearcap-c8 | 5.5 / 25.8 | 12.4 / 50.1 | 8.6 / 13.0 | 137.5 / 178.9 | 12.7 / 16.7 | 479.1 / 661.6 | 5718.7 / 5724.8 |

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
| burst-multi-common-c4 | 4 | 4 | 2 | transactionid: UPDATE photo_quotas SET object_count=(ph ×11; transactionid: INSERT INTO photo_quotas (scope, scope_i ×5; tuple: UPDATE photo_quotas SET object_count=(ph ×3 | 0 | 0 | 4 / 0 | — |
| burst-multi-mib-c4 | 4 | 4 | 2 | transactionid: UPDATE photo_quotas SET object_count=(ph ×16; transactionid: INSERT INTO photo_quotas (scope, scope_i ×4; tuple: UPDATE photo_quotas SET object_count=(ph ×2 | 0 | 0 | 4 / 0 | — |
| burst-multi-nearcap-c4 | 4 | 4 | 3 | transactionid: UPDATE photo_quotas SET object_count=(ph ×46; extend: INSERT INTO meal_photo_chunks (user_id, ×28; tuple: UPDATE photo_quotas SET object_count=(ph ×14; transactionid: INSERT INTO photo_quotas (scope, scope_i ×4 | 0 | 0 | 4 / 0 | — |
| burst-multi-nearcap-c8 | 4 | 4 | 3 | transactionid: UPDATE photo_quotas SET object_count=(ph ×45; tuple: UPDATE photo_quotas SET object_count=(ph ×20; extend: INSERT INTO meal_photo_chunks (user_id, ×19; transactionid: INSERT INTO photo_quotas (scope, scope_i ×8 | 0 | 0 | 8 / 0 | {'photo:route': 16} |
| full-multi-common-c1 | 1 | 1 | 0 | — | 0 | 0 | 1 / 0 | — |
| full-multi-common-c2 | 2 | 2 | 1 | transactionid: INSERT INTO photo_quotas (scope, scope_i ×3 | 0 | 0 | 2 / 0 | — |
| full-multi-common-c4 | 4 | 4 | 3 | transactionid: UPDATE photo_quotas SET object_count=(ph ×15; transactionid: INSERT INTO photo_quotas (scope, scope_i ×4; tuple: UPDATE photo_quotas SET object_count=(ph ×3; extend: INSERT INTO meal_photo_chunks (user_id, ×1 | 0 | 0 | 4 / 0 | — |
| full-multi-common-c8 | 4 | 4 | 3 | transactionid: UPDATE photo_quotas SET object_count=(ph ×13; transactionid: INSERT INTO photo_quotas (scope, scope_i ×7; tuple: UPDATE photo_quotas SET object_count=(ph ×2 | 0 | 0 | 8 / 0 | {'photo:route': 4} |
| full-multi-common-c16 | 4 | 5 | 3 | transactionid: UPDATE photo_quotas SET object_count=(ph ×15; transactionid: INSERT INTO photo_quotas (scope, scope_i ×10; tuple: UPDATE photo_quotas SET object_count=(ph ×2; extend: INSERT INTO meal_photo_chunks (user_id, ×2 | 0 | 0 | 15 / 0 | {'photo:route': 24} |
| full-multi-mib-c1 | 1 | 1 | 0 | — | 0 | 0 | 1 / 0 | — |
| full-multi-mib-c2 | 2 | 2 | 1 | transactionid: INSERT INTO photo_quotas (scope, scope_i ×2 | 0 | 0 | 2 / 0 | — |
| full-multi-mib-c4 | 4 | 4 | 3 | transactionid: UPDATE photo_quotas SET object_count=(ph ×22; transactionid: INSERT INTO photo_quotas (scope, scope_i ×7; tuple: UPDATE photo_quotas SET object_count=(ph ×4; extend: INSERT INTO meal_photo_chunks (user_id, ×4 | 0 | 0 | 4 / 0 | — |
| full-multi-mib-c8 | 4 | 4 | 3 | transactionid: UPDATE photo_quotas SET object_count=(ph ×15; transactionid: INSERT INTO photo_quotas (scope, scope_i ×6; tuple: UPDATE photo_quotas SET object_count=(ph ×5; extend: INSERT INTO meal_photo_chunks (user_id, ×4 | 0 | 0 | 8 / 0 | {'photo:route': 4} |
| full-multi-mib-c16 | 4 | 6 | 4 | transactionid: UPDATE photo_quotas SET object_count=(ph ×21; transactionid: INSERT INTO photo_quotas (scope, scope_i ×10; tuple: UPDATE photo_quotas SET object_count=(ph ×7; extend: INSERT INTO meal_photo_chunks (user_id, ×4 | 5 | 0 | 16 / 0 | {'photo:route': 24} |
| full-multi-nearcap-c1 | 1 | 1 | 0 | — | 0 | 0 | 1 / 0 | — |
| full-multi-nearcap-c2 | 2 | 2 | 2 | extend: INSERT INTO meal_photo_chunks (user_id, ×21; transactionid: UPDATE photo_quotas SET object_count=(ph ×16; transactionid: INSERT INTO photo_quotas (scope, scope_i ×1 | 0 | 0 | 2 / 0 | — |
| full-multi-nearcap-c4 | 4 | 4 | 3 | transactionid: UPDATE photo_quotas SET object_count=(ph ×76; extend: INSERT INTO meal_photo_chunks (user_id, ×42; transactionid: INSERT INTO photo_quotas (scope, scope_i ×12; tuple: UPDATE photo_quotas SET object_count=(ph ×9 | 0 | 0 | 4 / 0 | — |
| full-multi-nearcap-c8 | 4 | 4 | 4 | transactionid: UPDATE photo_quotas SET object_count=(ph ×43; extend: INSERT INTO meal_photo_chunks (user_id, ×34; tuple: UPDATE photo_quotas SET object_count=(ph ×10; transactionid: INSERT INTO photo_quotas (scope, scope_i ×4 | 0 | 0 | 8 / 0 | {'photo:route': 4} |
| full-multi-nearcap-c16 | 4 | 5 | 3 | transactionid: UPDATE photo_quotas SET object_count=(ph ×57; extend: INSERT INTO meal_photo_chunks (user_id, ×54; tuple: UPDATE photo_quotas SET object_count=(ph ×17; transactionid: INSERT INTO photo_quotas (scope, scope_i ×9 | 2 | 0 | 15 / 0 | {'photo:route': 24} |
| full-same-common-c2 | 1 | 1 | 0 | — | 0 | 0 | 2 / 0 | {'photo:account': 1} |
| full-same-common-c4 | 1 | 1 | 0 | — | 0 | 0 | 4 / 0 | {'photo:account': 6} |
| full-same-mib-c2 | 2 | 1 | 0 | — | 0 | 0 | 2 / 0 | {'photo:account': 1} |
| full-same-mib-c4 | 1 | 1 | 0 | — | 0 | 0 | 4 / 0 | {'photo:account': 6} |
| full-same-nearcap-c2 | 1 | 1 | 0 | — | 0 | 0 | 2 / 0 | {'photo:account': 1} |
| full-same-nearcap-c4 | 1 | 1 | 0 | — | 0 | 0 | 4 / 0 | {'photo:account': 6} |
| resume-multi-common-c1 | 1 | 1 | 0 | — | 0 | 0 | 1 / 0 | — |
| resume-multi-common-c4 | 3 | 3 | 2 | transactionid: UPDATE photo_quotas SET object_count=(ph ×4; transactionid: INSERT INTO photo_quotas (scope, scope_i ×2 | 0 | 0 | 4 / 0 | — |
| resume-multi-common-c8 | 3 | 4 | 1 | transactionid: UPDATE photo_quotas SET object_count=(ph ×6; transactionid: INSERT INTO photo_quotas (scope, scope_i ×1 | 0 | 0 | 8 / 0 | {'photo:route': 4} |
| resume-multi-mib-c1 | 1 | 1 | 0 | — | 0 | 0 | 1 / 0 | — |
| resume-multi-mib-c4 | 4 | 4 | 3 | transactionid: UPDATE photo_quotas SET object_count=(ph ×7; transactionid: INSERT INTO photo_quotas (scope, scope_i ×5; extend: INSERT INTO meal_photo_chunks (user_id, ×3; tuple: UPDATE photo_quotas SET object_count=(ph ×1 | 0 | 0 | 4 / 0 | — |
| resume-multi-mib-c8 | 4 | 4 | 2 | transactionid: UPDATE photo_quotas SET object_count=(ph ×8; transactionid: INSERT INTO photo_quotas (scope, scope_i ×3; tuple: UPDATE photo_quotas SET object_count=(ph ×2; extend: INSERT INTO meal_photo_chunks (user_id, ×1 | 0 | 0 | 8 / 0 | {'photo:route': 4} |
| resume-multi-nearcap-c1 | 1 | 1 | 0 | — | 0 | 0 | 1 / 0 | — |
| resume-multi-nearcap-c4 | 4 | 4 | 3 | extend: INSERT INTO meal_photo_chunks (user_id, ×27; transactionid: UPDATE photo_quotas SET object_count=(ph ×24; transactionid: INSERT INTO photo_quotas (scope, scope_i ×5; tuple: UPDATE photo_quotas SET object_count=(ph ×4 | 0 | 0 | 4 / 0 | — |
| resume-multi-nearcap-c8 | 4 | 4 | 3 | transactionid: UPDATE photo_quotas SET object_count=(ph ×35; extend: INSERT INTO meal_photo_chunks (user_id, ×29; tuple: UPDATE photo_quotas SET object_count=(ph ×17; transactionid: INSERT INTO photo_quotas (scope, scope_i ×5 | 0 | 0 | 8 / 0 | {'photo:route': 4} |
