# Photo upload capacity summary

Times in ms (p50 / p95, nearest rank). Memory in MiB of the API process (RSS; footprint is macOS phys_footprint). Container memory was not measured.

## Uploads

| scenario | load 1m | photos ok | requests | 429 (Retry-After) | round trips p50/max (mean) | upload ms | photos/s | MiB/s | API CPU ms/photo | RSS before → peak | footprint peak | photo in flight | PG backends / pool out |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| burst-multi-common-c4 | 4.6 | 24/24 | 96 | 0 | 4/4 (4.0) | 78.4 / 119.4 | 45.428 | 20.989 | 24.9 | 120.3 → 167.7 | 149.5 | 4 | 4 / 4 |
| burst-multi-mib-c4 | 5.87 | 24/24 | 168 | 0 | 7/7 (7.0) | 93.0 / 166.3 | 36.841 | 36.586 | 35.5 | 122.1 → 182.2 | 164.0 | 4 | 4 / 4 |
| burst-multi-nearcap-c4 | 5.93 | 24/24 | 1056 | 0 | 44/44 (44.0) | 629.0 / 770.6 | 6.047 | 48.1 | 215.8 | 190.6 → 580.4 | 533.5 | 4 | 4 / 4 |
| burst-multi-nearcap-c8 | 5.88 | 24/24 | 1084 | 16 (5s×16) | 45/46 (45.17) | 5708.4 / 6071.8 | 1.051 | 8.363 | 280.4 | 190.2 → 464.6 | 426.5 | 4 | 7 / 7 |
| full-multi-common-c1 | 4.6 | 24/24 | 96 | 0 | 4/4 (4.0) | 27.6 / 28.6 | 34.995 | 16.169 | 21.0 | 120.4 → 120.6 | 102.3 | 1 | 1 / 1 |
| full-multi-common-c2 | 4.6 | 24/24 | 96 | 0 | 4/4 (4.0) | 38.8 / 60.5 | 48.79 | 22.543 | 21.9 | 121.2 → 135.7 | 117.4 | 2 | 2 / 2 |
| full-multi-common-c4 | 4.71 | 24/24 | 96 | 0 | 4/4 (4.0) | 77.1 / 89.0 | 51.635 | 23.857 | 24.7 | 120.3 → 166.9 | 148.6 | 4 | 4 / 4 |
| full-multi-common-c8 | 4.71 | 24/24 | 100 | 4 (5s×4) | 4/5 (4.17) | 95.6 / 5102.5 | 4.579 | 2.116 | 33.1 | 120.3 → 169.3 | 154.1 | 4 | 8 / 8 |
| full-multi-common-c16 | 5.23 | 32/32 | 159 | 24 (5s×24) | 4/8 (4.97) | 88.0 / 15137.6 | 2.103 | 0.971 | 42.1 | 120.6 → 172.6 | 155.5 | 4 | 12 / 11 |
| full-multi-mib-c1 | 4.8 | 24/24 | 168 | 0 | 7/7 (7.0) | 42.9 / 54.6 | 21.452 | 21.303 | 33.8 | 122.0 → 123.4 | 105.1 | 1 | 1 / 1 |
| full-multi-mib-c2 | 4.8 | 24/24 | 168 | 0 | 7/7 (7.0) | 67.4 / 85.1 | 28.534 | 28.336 | 36.1 | 122.1 → 141.4 | 123.1 | 2 | 2 / 2 |
| full-multi-mib-c4 | 4.57 | 24/24 | 168 | 0 | 7/7 (7.0) | 132.9 / 185.4 | 26.285 | 26.103 | 45.0 | 122.2 → 180.8 | 162.5 | 4 | 4 / 4 |
| full-multi-mib-c8 | 4.69 | 24/24 | 172 | 4 (5s×4) | 7/8 (7.17) | 155.7 / 5151.6 | 4.411 | 4.381 | 54.7 | 122.5 → 178.9 | 163.5 | 4 | 7 / 7 |
| full-multi-mib-c16 | 5.1 | 32/32 | 252 | 24 (5s×24) | 7/11 (7.88) | 145.0 / 15270.4 | 2.078 | 2.063 | 61.0 | 122.5 → 182.5 | 162.8 | 4 | 16 / 16 |
| full-multi-nearcap-c1 | 5.96 | 24/24 | 1056 | 0 | 44/44 (44.0) | 235.0 / 285.9 | 4.127 | 32.828 | 176.6 | 189.9 → 320.3 | 293.6 | 1 | 1 / 1 |
| full-multi-nearcap-c2 | 5.74 | 24/24 | 1056 | 0 | 44/44 (44.0) | 345.1 / 413.2 | 5.625 | 44.744 | 190.3 | 190.0 → 432.3 | 404.3 | 2 | 2 / 2 |
| full-multi-nearcap-c4 | 5.92 | 24/24 | 1056 | 0 | 44/44 (44.0) | 606.8 / 667.0 | 6.404 | 50.943 | 208.5 | 190.1 → 587.9 | 561.1 | 4 | 4 / 4 |
| full-multi-nearcap-c8 | 6.24 | 24/24 | 1060 | 4 (5s×4) | 44/45 (44.17) | 627.6 / 5680.5 | 3.433 | 27.311 | 219.0 | 189.8 → 525.5 | 476.7 | 4 | 8 / 8 |
| full-multi-nearcap-c16 | 6.4 | 32/32 | 1433 | 24 (5s×24) | 44/48 (44.78) | 863.2 / 15936.0 | 1.906 | 15.162 | 265.0 | 190.2 → 528.6 | 512.6 | 4 | 13 / 13 |
| full-same-common-c2 | 4.58 | 24/24 | 97 | 1 (5s×1) | 4/5 (4.04) | 28.6 / 47.1 | 4.461 | 2.061 | 28.5 | 120.6 → 121.2 | 102.9 | 1 | 2 / 2 |
| full-same-common-c4 | 4.77 | 24/24 | 102 | 6 (5s×6) | 4/7 (4.25) | 32.8 / 10066.3 | 1.576 | 0.728 | 41.5 | 120.3 → 121.0 | 104.2 | 1 | 4 / 4 |
| full-same-mib-c2 | 4.8 | 24/24 | 169 | 1 (5s×1) | 7/8 (7.04) | 37.3 / 62.8 | 4.346 | 4.316 | 39.8 | 122.2 → 127.9 | 109.4 | 1 | 2 / 2 |
| full-same-mib-c4 | 5.71 | 24/24 | 174 | 6 (5s×6) | 7/10 (7.25) | 41.7 / 10089.3 | 1.566 | 1.555 | 57.8 | 121.9 → 122.7 | 104.4 | 1 | 3 / 3 |
| full-same-nearcap-c2 | 6.33 | 24/24 | 1057 | 1 (5s×1) | 44/45 (44.04) | 273.9 / 386.4 | 2.854 | 22.705 | 208.2 | 189.5 → 268.9 | 231.9 | 1 | 2 / 2 |
| full-same-nearcap-c4 | 6.44 | 24/24 | 1062 | 6 (5s×6) | 44/47 (44.25) | 259.4 / 10303.4 | 1.442 | 11.474 | 204.0 | 190.2 → 247.8 | 212.9 | 1 | 4 / 4 |
| resume-multi-common-c1 | 4.96 | 24/24 | 125 | 0 | 5/6 (5.21) | 46.3 / 82.3 | 3.987 | 1.842 | 36.1 | 120.4 → 120.9 | 103.8 | 1 | 1 / 1 |
| resume-multi-common-c4 | 4.51 | 24/24 | 125 | 0 | 5/6 (5.21) | 59.8 / 100.8 | 14.913 | 6.891 | 27.6 | 120.3 → 138.6 | 120.3 | 4 | 4 / 4 |
| resume-multi-common-c8 | 4.51 | 24/24 | 129 | 4 (5s×4) | 5/7 (5.38) | 86.1 / 5204.6 | 4.016 | 1.856 | 38.2 | 120.3 → 169.0 | 150.8 | 4 | 8 / 8 |
| resume-multi-mib-c1 | 5.71 | 24/24 | 197 | 0 | 8/9 (8.21) | 64.5 / 99.4 | 3.721 | 3.695 | 52.4 | 122.7 → 122.8 | 104.5 | 1 | 1 / 1 |
| resume-multi-mib-c4 | 5.41 | 24/24 | 197 | 0 | 8/9 (8.21) | 88.7 / 138.5 | 13.121 | 13.03 | 42.2 | 122.6 → 179.1 | 160.9 | 4 | 4 / 4 |
| resume-multi-mib-c8 | 5.86 | 24/24 | 201 | 4 (5s×4) | 8/10 (8.38) | 118.8 / 5196.6 | 3.984 | 3.957 | 51.7 | 122.2 → 164.6 | 146.4 | 4 | 8 / 8 |
| resume-multi-nearcap-c1 | 6.48 | 24/24 | 1085 | 0 | 45/46 (45.21) | 277.0 / 377.1 | 2.028 | 16.134 | 207.8 | 190.3 → 263.7 | 215.7 | 1 | 1 / 1 |
| resume-multi-nearcap-c4 | 6.22 | 24/24 | 1085 | 0 | 45/46 (45.21) | 515.5 / 728.4 | 5.324 | 42.348 | 213.8 | 190.0 → 533.6 | 517.7 | 4 | 4 / 4 |
| resume-multi-nearcap-c8 | 6.12 | 24/24 | 1089 | 4 (5s×4) | 45/47 (45.38) | 699.0 / 5800.9 | 3.052 | 24.278 | 242.6 | 189.8 → 486.1 | 409.0 | 4 | 7 / 7 |

## Request latency by kind (client side, 200 only; 429 separately)

| scenario | probe | first | middle | final | rejected_429 | upload ms without 429 | upload ms with 429 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| burst-multi-common-c4 | 9.3 / 32.3 | 23.4 / 41.1 | 9.6 / 17.4 | 32.0 / 40.0 | — | 78.4 / 119.4 | — |
| burst-multi-mib-c4 | 6.4 / 23.1 | 16.2 / 55.5 | 10.4 / 17.9 | 30.7 / 34.3 | — | 93.0 / 166.3 | — |
| burst-multi-nearcap-c4 | 6.7 / 11.1 | 16.2 / 25.6 | 11.3 / 15.0 | 135.6 / 155.2 | — | 629.0 / 770.6 | — |
| burst-multi-nearcap-c8 | 11.2 / 14.3 | 21.5 / 51.5 | 13.5 / 25.8 | 156.5 / 196.1 | 6.7 / 10.1 | 708.1 / 1101.2 | 5739.9 / 6080.1 |
| full-multi-common-c1 | 2.5 / 2.9 | 5.9 / 6.3 | 4.6 / 4.9 | 14.1 / 14.7 | — | 27.6 / 28.6 | — |
| full-multi-common-c2 | 3.9 / 10.6 | 9.6 / 16.2 | 7.0 / 8.5 | 17.8 / 21.7 | — | 38.8 / 60.5 | — |
| full-multi-common-c4 | 7.6 / 17.9 | 21.2 / 30.8 | 14.0 / 18.0 | 29.4 / 39.2 | — | 77.1 / 89.0 | — |
| full-multi-common-c8 | 11.5 / 20.9 | 27.4 / 40.1 | 15.1 / 24.8 | 29.4 / 44.4 | 15.8 / 19.5 | 91.1 / 120.3 | 5100.7 / 5102.6 |
| full-multi-common-c16 | 11.8 / 22.4 | 21.3 / 33.1 | 13.9 / 19.1 | 31.1 / 43.0 | 8.7 / 18.7 | 79.4 / 97.1 | 10118.4 / 15139.5 |
| full-multi-mib-c1 | 2.3 / 3.4 | 5.1 / 7.2 | 3.9 / 6.9 | 17.8 / 21.3 | — | 42.9 / 54.6 | — |
| full-multi-mib-c2 | 4.0 / 8.0 | 10.3 / 16.1 | 7.0 / 9.2 | 24.5 / 28.9 | — | 67.4 / 85.1 | — |
| full-multi-mib-c4 | 10.5 / 20.2 | 26.1 / 37.6 | 16.0 / 21.9 | 47.7 / 61.2 | — | 132.9 / 185.4 | — |
| full-multi-mib-c8 | 9.4 / 21.8 | 25.8 / 79.0 | 16.6 / 62.1 | 44.4 / 75.2 | 11.9 / 17.2 | 152.1 / 358.9 | 5150.0 / 5156.8 |
| full-multi-mib-c16 | 13.9 / 59.2 | 25.8 / 39.8 | 14.7 / 24.8 | 40.2 / 54.8 | 17.5 / 49.2 | 126.8 / 189.4 | 10301.6 / 15271.5 |
| full-multi-nearcap-c1 | 2.0 / 2.3 | 4.5 / 6.1 | 3.2 / 4.2 | 82.9 / 85.0 | — | 235.0 / 285.9 | — |
| full-multi-nearcap-c2 | 3.2 / 10.1 | 7.5 / 23.4 | 5.5 / 6.9 | 96.6 / 124.8 | — | 345.1 / 413.2 | — |
| full-multi-nearcap-c4 | 6.2 / 26.5 | 14.4 / 29.9 | 10.7 / 13.7 | 134.1 / 143.9 | — | 606.8 / 667.0 | — |
| full-multi-nearcap-c8 | 7.1 / 29.2 | 18.5 / 30.0 | 10.6 / 13.4 | 138.0 / 150.6 | 20.7 / 22.3 | 621.6 / 689.4 | 5678.6 / 5682.3 |
| full-multi-nearcap-c16 | 14.1 / 37.4 | 25.9 / 56.2 | 12.6 / 22.6 | 177.4 / 248.0 | 26.1 / 30.6 | 851.0 / 878.8 | 11023.0 / 15966.2 |
| full-same-common-c2 | 2.6 / 5.3 | 6.1 / 7.8 | 4.7 / 6.4 | 14.6 / 16.9 | 9.0 / 9.0 | 28.6 / 33.8 | 5048.7 / 5048.7 |
| full-same-common-c4 | 3.0 / 7.9 | 7.3 / 11.7 | 5.3 / 7.0 | 16.5 / 19.7 | 4.8 / 7.0 | 32.4 / 40.2 | 10066.3 / 15062.1 |
| full-same-mib-c2 | 2.0 / 10.1 | 4.3 / 10.9 | 3.3 / 6.2 | 16.5 / 24.2 | 9.9 / 9.9 | 37.3 / 60.7 | 5094.8 / 5094.8 |
| full-same-mib-c4 | 2.2 / 15.3 | 4.9 / 12.4 | 3.9 / 7.1 | 17.4 / 21.7 | 9.1 / 10.6 | 41.3 / 46.5 | 10089.3 / 15122.3 |
| full-same-nearcap-c2 | 2.4 / 8.3 | 5.2 / 11.1 | 4.0 / 6.5 | 89.3 / 111.5 | 8.2 / 8.2 | 273.9 / 380.5 | 5388.9 / 5388.9 |
| full-same-nearcap-c4 | 2.3 / 8.9 | 5.0 / 12.5 | 3.7 / 5.1 | 86.6 / 96.1 | 4.6 / 7.5 | 251.4 / 312.7 | 10303.4 / 15310.9 |
| resume-multi-common-c1 | 4.3 / 7.8 | 7.9 / 19.4 | 6.6 / 21.5 | 18.6 / 31.4 | — | 46.3 / 82.3 | — |
| resume-multi-common-c4 | 5.5 / 20.9 | 11.1 / 25.7 | 8.5 / 20.3 | 23.6 / 37.9 | — | 59.8 / 100.8 | — |
| resume-multi-common-c8 | 8.0 / 38.1 | 23.1 / 31.0 | 10.0 / 74.6 | 28.8 / 60.3 | 25.1 / 29.4 | 78.5 / 108.3 | 5204.1 / 5220.9 |
| resume-multi-mib-c1 | 4.9 / 10.7 | 5.8 / 12.9 | 4.8 / 10.2 | 24.5 / 27.6 | — | 64.5 / 99.4 | — |
| resume-multi-mib-c4 | 5.3 / 22.8 | 11.6 / 27.9 | 9.3 / 14.8 | 30.1 / 51.0 | — | 88.7 / 138.5 | — |
| resume-multi-mib-c8 | 6.3 / 27.5 | 16.0 / 40.3 | 12.0 / 20.9 | 31.3 / 47.1 | 19.9 / 22.9 | 114.3 / 170.2 | 5196.5 / 5197.2 |
| resume-multi-nearcap-c1 | 3.4 / 5.8 | 5.3 / 8.4 | 3.9 / 6.8 | 86.0 / 102.8 | — | 277.0 / 377.1 | — |
| resume-multi-nearcap-c4 | 4.2 / 16.6 | 10.1 / 26.1 | 8.1 / 13.6 | 149.6 / 187.8 | — | 515.5 / 728.4 | — |
| resume-multi-nearcap-c8 | 6.7 / 15.1 | 16.9 / 28.2 | 11.6 / 16.8 | 146.7 / 209.8 | 10.9 / 13.0 | 676.9 / 762.6 | 5799.4 / 5807.1 |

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
| burst-multi-common-c4 | 4 | 4 | 3 | transactionid: UPDATE photo_quotas SET object_count=(ph ×18; transactionid: INSERT INTO photo_quotas (scope, scope_i ×8; extend: INSERT INTO meal_photo_chunks (user_id, ×2; tuple: UPDATE photo_quotas SET object_count=(ph ×1 | 0 | 0 | 4 / 0 | — |
| burst-multi-mib-c4 | 4 | 4 | 3 | transactionid: UPDATE photo_quotas SET object_count=(ph ×16; transactionid: INSERT INTO photo_quotas (scope, scope_i ×5; tuple: UPDATE photo_quotas SET object_count=(ph ×3; extend: INSERT INTO meal_photo_chunks (user_id, ×1 | 0 | 0 | 4 / 0 | — |
| burst-multi-nearcap-c4 | 4 | 4 | 4 | transactionid: UPDATE photo_quotas SET object_count=(ph ×48; extend: INSERT INTO meal_photo_chunks (user_id, ×45; tuple: UPDATE photo_quotas SET object_count=(ph ×13; transactionid: INSERT INTO photo_quotas (scope, scope_i ×6 | 0 | 0 | 4 / 0 | — |
| burst-multi-nearcap-c8 | 4 | 4 | 3 | transactionid: UPDATE photo_quotas SET object_count=(ph ×54; extend: INSERT INTO meal_photo_chunks (user_id, ×31; tuple: UPDATE photo_quotas SET object_count=(ph ×9; transactionid: INSERT INTO photo_quotas (scope, scope_i ×8 | 0 | 0 | 8 / 0 | {'photo:route': 16} |
| full-multi-common-c1 | 1 | 1 | 0 | — | 0 | 0 | 1 / 0 | — |
| full-multi-common-c2 | 2 | 2 | 1 | transactionid: INSERT INTO photo_quotas (scope, scope_i ×1 | 0 | 0 | 2 / 0 | — |
| full-multi-common-c4 | 4 | 4 | 3 | transactionid: UPDATE photo_quotas SET object_count=(ph ×15; transactionid: INSERT INTO photo_quotas (scope, scope_i ×5; tuple: UPDATE photo_quotas SET object_count=(ph ×2; extend: INSERT INTO meal_photo_chunks (user_id, ×1 | 0 | 0 | 4 / 0 | — |
| full-multi-common-c8 | 4 | 4 | 3 | transactionid: UPDATE photo_quotas SET object_count=(ph ×22; transactionid: INSERT INTO photo_quotas (scope, scope_i ×10; tuple: UPDATE photo_quotas SET object_count=(ph ×3; extend: INSERT INTO meal_photo_chunks (user_id, ×1 | 0 | 0 | 8 / 0 | {'photo:route': 4} |
| full-multi-common-c16 | 4 | 5 | 3 | transactionid: UPDATE photo_quotas SET object_count=(ph ×25; transactionid: INSERT INTO photo_quotas (scope, scope_i ×10; tuple: UPDATE photo_quotas SET object_count=(ph ×3; extend: INSERT INTO meal_photo_chunks (user_id, ×2 | 2 | 0 | 14 / 0 | {'photo:route': 24} |
| full-multi-mib-c1 | 1 | 1 | 0 | — | 0 | 0 | 1 / 0 | — |
| full-multi-mib-c2 | 2 | 2 | 1 | transactionid: INSERT INTO photo_quotas (scope, scope_i ×2; transactionid: UPDATE photo_quotas SET object_count=(ph ×2; extend: INSERT INTO meal_photo_chunks (user_id, ×1 | 0 | 0 | 2 / 0 | — |
| full-multi-mib-c4 | 4 | 4 | 2 | transactionid: UPDATE photo_quotas SET object_count=(ph ×21; transactionid: INSERT INTO photo_quotas (scope, scope_i ×7; tuple: UPDATE photo_quotas SET object_count=(ph ×4 | 0 | 0 | 4 / 0 | — |
| full-multi-mib-c8 | 4 | 4 | 3 | transactionid: UPDATE photo_quotas SET object_count=(ph ×29; transactionid: INSERT INTO photo_quotas (scope, scope_i ×7; tuple: UPDATE photo_quotas SET object_count=(ph ×7; extend: INSERT INTO meal_photo_chunks (user_id, ×3 | 0 | 0 | 8 / 0 | {'photo:route': 4} |
| full-multi-mib-c16 | 8 | 8 | 3 | transactionid: UPDATE photo_quotas SET object_count=(ph ×21; transactionid: INSERT INTO photo_quotas (scope, scope_i ×15; tuple: UPDATE photo_quotas SET object_count=(ph ×5; extend: INSERT INTO meal_photo_chunks (user_id, ×3 | 6 | 0 | 16 / 0 | {'photo:route': 24} |
| full-multi-nearcap-c1 | 1 | 1 | 0 | — | 0 | 0 | 1 / 0 | — |
| full-multi-nearcap-c2 | 2 | 2 | 2 | transactionid: UPDATE photo_quotas SET object_count=(ph ×11; extend: INSERT INTO meal_photo_chunks (user_id, ×7 | 0 | 0 | 2 / 0 | — |
| full-multi-nearcap-c4 | 4 | 4 | 3 | transactionid: UPDATE photo_quotas SET object_count=(ph ×42; extend: INSERT INTO meal_photo_chunks (user_id, ×24; tuple: UPDATE photo_quotas SET object_count=(ph ×12; transactionid: INSERT INTO photo_quotas (scope, scope_i ×7 | 0 | 0 | 4 / 0 | — |
| full-multi-nearcap-c8 | 4 | 4 | 3 | transactionid: UPDATE photo_quotas SET object_count=(ph ×45; extend: INSERT INTO meal_photo_chunks (user_id, ×43; transactionid: INSERT INTO photo_quotas (scope, scope_i ×10; tuple: UPDATE photo_quotas SET object_count=(ph ×10 | 0 | 0 | 8 / 0 | {'photo:route': 4} |
| full-multi-nearcap-c16 | 4 | 4 | 3 | transactionid: UPDATE photo_quotas SET object_count=(ph ×73; extend: INSERT INTO meal_photo_chunks (user_id, ×54; tuple: UPDATE photo_quotas SET object_count=(ph ×20; transactionid: INSERT INTO photo_quotas (scope, scope_i ×15 | 4 | 0 | 16 / 0 | {'photo:route': 24} |
| full-same-common-c2 | 1 | 1 | 0 | — | 0 | 0 | 2 / 0 | {'photo:account': 1} |
| full-same-common-c4 | 1 | 1 | 0 | — | 0 | 0 | 4 / 0 | {'photo:account': 6} |
| full-same-mib-c2 | 1 | 1 | 0 | — | 0 | 0 | 2 / 0 | {'photo:account': 1} |
| full-same-mib-c4 | 1 | 2 | 0 | — | 0 | 0 | 4 / 0 | {'photo:account': 6} |
| full-same-nearcap-c2 | 1 | 1 | 0 | — | 0 | 0 | 2 / 0 | {'photo:account': 1} |
| full-same-nearcap-c4 | 1 | 1 | 0 | — | 0 | 0 | 4 / 0 | {'photo:account': 6} |
| resume-multi-common-c1 | 1 | 1 | 0 | — | 0 | 0 | 1 / 0 | — |
| resume-multi-common-c4 | 2 | 4 | 2 | transactionid: UPDATE photo_quotas SET object_count=(ph ×5; tuple: UPDATE photo_quotas SET object_count=(ph ×1; extend: INSERT INTO meal_photo_chunks (user_id, ×1; transactionid: INSERT INTO photo_quotas (scope, scope_i ×1 | 0 | 0 | 4 / 0 | — |
| resume-multi-common-c8 | 4 | 4 | 3 | transactionid: UPDATE photo_quotas SET object_count=(ph ×7; transactionid: INSERT INTO photo_quotas (scope, scope_i ×6; tuple: UPDATE photo_quotas SET object_count=(ph ×1 | 0 | 0 | 8 / 0 | {'photo:route': 4} |
| resume-multi-mib-c1 | 1 | 1 | 0 | — | 0 | 0 | 1 / 0 | — |
| resume-multi-mib-c4 | 4 | 4 | 3 | transactionid: UPDATE photo_quotas SET object_count=(ph ×7; transactionid: INSERT INTO photo_quotas (scope, scope_i ×6; tuple: UPDATE photo_quotas SET object_count=(ph ×1; extend: INSERT INTO meal_photo_chunks (user_id, ×1 | 0 | 0 | 4 / 0 | — |
| resume-multi-mib-c8 | 4 | 4 | 2 | transactionid: UPDATE photo_quotas SET object_count=(ph ×11; transactionid: INSERT INTO photo_quotas (scope, scope_i ×4; extend: INSERT INTO meal_photo_chunks (user_id, ×3 | 0 | 0 | 8 / 0 | {'photo:route': 4} |
| resume-multi-nearcap-c1 | 1 | 1 | 0 | — | 0 | 0 | 1 / 0 | — |
| resume-multi-nearcap-c4 | 4 | 4 | 3 | transactionid: UPDATE photo_quotas SET object_count=(ph ×32; extend: INSERT INTO meal_photo_chunks (user_id, ×32; tuple: UPDATE photo_quotas SET object_count=(ph ×6; transactionid: INSERT INTO photo_quotas (scope, scope_i ×3 | 0 | 0 | 4 / 0 | — |
| resume-multi-nearcap-c8 | 4 | 4 | 3 | transactionid: UPDATE photo_quotas SET object_count=(ph ×33; extend: INSERT INTO meal_photo_chunks (user_id, ×19; tuple: UPDATE photo_quotas SET object_count=(ph ×11; transactionid: INSERT INTO photo_quotas (scope, scope_i ×4 | 0 | 0 | 8 / 0 | {'photo:route': 4} |
