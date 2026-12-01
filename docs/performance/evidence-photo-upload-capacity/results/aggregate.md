# Photo upload capacity, pooled over runs

Runs: run-1, run-2, run-3. Percentiles pool all runs (nearest rank); per-run figures as min–max.

## Success, 429, round trips, upload time, throughput

| scenario | runs | photos ok | ok without 429 | 429 (Retry-After) | round trips mean / max | upload ms p50 / p95 | … without 429 | photos/s | MiB/s | API CPU ms/photo | host load 1m |
|---|---|---|---|---|---|---|---|---|---|---|---|
| burst-multi-common-c4 | 3 | 72/72 | 72/72 | 0 | 4.00 / 4 | 56.0 / 113.2 | 56.0 / 113.2 | 45.43–69.76 | 21.0–32.2 | 20–25 | 4.5–6.3 |
| burst-multi-mib-c4 | 3 | 72/72 | 72/72 | 0 | 7.00 / 7 | 96.9 / 162.6 | 96.9 / 162.6 | 36.77–40.21 | 36.5–39.9 | 34–37 | 4.0–5.9 |
| burst-multi-nearcap-c4 | 3 | 72/72 | 72/72 | 0 | 44.00 / 44 | 624.9 / 771.7 | 624.9 / 771.7 | 6.05–6.22 | 48.1–49.5 | 212–219 | 4.6–5.9 |
| burst-multi-nearcap-c8 | 3 | 72/72 | 25/72 | 48 (5 s) | 45.17 / 47 | 5651.2 / 6028.6 | 651.6 / 1061.9 | 1.05–1.09 | 8.4–8.7 | 237–280 | 4.5–5.9 |
| full-multi-common-c1 | 3 | 72/72 | 72/72 | 0 | 4.00 / 4 | 27.0 / 38.3 | 27.0 / 38.3 | 34.99–38.98 | 16.2–18.0 | 19–21 | 4.6–5.8 |
| full-multi-common-c2 | 3 | 72/72 | 72/72 | 0 | 4.00 / 4 | 34.6 / 47.8 | 34.6 / 47.8 | 48.79–59.88 | 22.5–27.7 | 19–22 | 4.6–5.8 |
| full-multi-common-c4 | 3 | 72/72 | 72/72 | 0 | 4.00 / 4 | 59.5 / 85.1 | 59.5 / 85.1 | 51.63–68.16 | 23.9–31.5 | 21–25 | 4.7–5.8 |
| full-multi-common-c8 | 3 | 72/72 | 60/72 | 12 (5 s) | 4.17 / 5 | 67.2 / 5099.1 | 60.8 / 114.8 | 4.58–4.63 | 2.1–2.1 | 27–33 | 4.7–6.0 |
| full-multi-common-c16 | 3 | 96/96 | 60/96 | 72 (5 s) | 4.86 / 8 | 95.3 / 15139.5 | 74.8 / 105.4 | 2.10–2.11 | 1.0–1.0 | 37–42 | 5.2–6.5 |
| full-multi-mib-c1 | 3 | 72/72 | 72/72 | 0 | 7.00 / 7 | 40.7 / 60.7 | 40.7 / 60.7 | 21.45–26.19 | 21.3–26.0 | 29–34 | 4.5–6.2 |
| full-multi-mib-c2 | 3 | 72/72 | 72/72 | 0 | 7.00 / 7 | 59.3 / 85.1 | 59.3 / 85.1 | 28.53–36.64 | 28.3–36.4 | 31–36 | 4.8–5.8 |
| full-multi-mib-c4 | 3 | 72/72 | 72/72 | 0 | 7.00 / 7 | 112.1 / 178.9 | 112.1 / 178.9 | 26.29–36.76 | 26.1–36.5 | 36–45 | 4.6–5.8 |
| full-multi-mib-c8 | 3 | 72/72 | 60/72 | 12 (5 s) | 7.17 / 8 | 133.2 / 5199.0 | 122.7 / 353.2 | 4.41–4.50 | 4.4–4.5 | 42–55 | 4.7–5.6 |
| full-multi-mib-c16 | 3 | 96/96 | 60/96 | 72 (5 s) | 7.81 / 11 | 129.8 / 15238.5 | 109.8 / 186.7 | 2.08–2.09 | 2.1–2.1 | 55–61 | 4.9–5.2 |
| full-multi-nearcap-c1 | 3 | 72/72 | 72/72 | 0 | 44.00 / 44 | 266.3 / 299.9 | 266.3 / 299.9 | 3.58–4.13 | 28.5–32.8 | 177–202 | 4.0–6.0 |
| full-multi-nearcap-c2 | 3 | 72/72 | 72/72 | 0 | 44.00 / 44 | 381.8 / 468.8 | 381.8 / 468.8 | 4.95–5.62 | 39.4–44.7 | 190–209 | 4.0–5.7 |
| full-multi-nearcap-c4 | 3 | 72/72 | 72/72 | 0 | 44.00 / 44 | 694.4 / 837.7 | 694.4 / 837.7 | 5.36–6.40 | 42.6–50.9 | 208–233 | 3.7–5.9 |
| full-multi-nearcap-c8 | 3 | 72/72 | 60/72 | 12 (5 s) | 44.17 / 45 | 648.4 / 5758.5 | 641.0 / 753.5 | 3.33–3.46 | 26.5–27.5 | 219–228 | 4.0–6.2 |
| full-multi-nearcap-c16 | 3 | 96/96 | 60/96 | 72 (5 s) | 44.78 / 48 | 747.6 / 15797.6 | 655.0 / 866.6 | 1.91–1.95 | 15.2–15.5 | 228–265 | 3.8–6.4 |
| full-same-common-c2 | 3 | 72/72 | 69/72 | 3 (5 s) | 4.06 / 6 | 23.6 / 48.9 | 23.6 / 33.8 | 4.46–4.52 | 2.1–2.1 | 24–28 | 4.6–6.2 |
| full-same-common-c4 | 3 | 72/72 | 63/72 | 18 (5 s) | 4.25 / 7 | 27.9 / 10108.3 | 27.6 / 46.8 | 1.58–1.58 | 0.7–0.7 | 40–45 | 4.8–5.7 |
| full-same-mib-c2 | 3 | 72/72 | 69/72 | 3 (5 s) | 7.06 / 9 | 35.6 / 79.0 | 35.5 / 60.7 | 4.33–4.39 | 4.3–4.4 | 35–40 | 4.7–5.0 |
| full-same-mib-c4 | 3 | 72/72 | 63/72 | 18 (5 s) | 7.25 / 10 | 39.3 / 10103.7 | 38.7 / 56.3 | 1.57–1.57 | 1.6–1.6 | 49–58 | 4.4–5.7 |
| full-same-nearcap-c2 | 3 | 72/72 | 69/72 | 3 (5 s) | 44.04 / 45 | 265.7 / 386.4 | 265.6 / 366.0 | 2.85–2.92 | 22.7–23.2 | 194–208 | 4.2–6.3 |
| full-same-nearcap-c4 | 3 | 72/72 | 63/72 | 18 (5 s) | 44.26 / 48 | 271.1 / 10336.4 | 267.0 / 310.6 | 1.42–1.44 | 11.3–11.5 | 204–209 | 4.9–6.4 |
| resume-multi-common-c1 | 3 | 72/72 | 72/72 | 0 | 5.21 / 6 | 43.6 / 72.2 | 43.6 / 72.2 | 3.99–4.10 | 1.8–1.9 | 34–37 | 4.8–6.7 |
| resume-multi-common-c4 | 3 | 72/72 | 72/72 | 0 | 5.21 / 6 | 57.9 / 103.5 | 57.9 / 103.5 | 14.91–15.29 | 6.9–7.1 | 26–28 | 4.5–6.4 |
| resume-multi-common-c8 | 3 | 72/72 | 60/72 | 12 (5 s) | 5.38 / 7 | 70.4 / 5190.7 | 65.7 / 103.3 | 4.02–4.12 | 1.9–1.9 | 32–38 | 4.5–6.4 |
| resume-multi-mib-c1 | 3 | 72/72 | 72/72 | 0 | 8.21 / 9 | 59.5 / 95.6 | 59.5 / 95.6 | 3.72–3.93 | 3.7–3.9 | 42–52 | 4.4–5.7 |
| resume-multi-mib-c4 | 3 | 72/72 | 72/72 | 0 | 8.21 / 9 | 81.8 / 140.4 | 81.8 / 140.4 | 13.12–13.89 | 13.0–13.8 | 37–42 | 4.2–5.4 |
| resume-multi-mib-c8 | 3 | 72/72 | 60/72 | 12 (5 s) | 8.38 / 10 | 112.8 / 5207.8 | 106.9 / 158.9 | 3.97–4.04 | 3.9–4.0 | 46–52 | 4.1–5.9 |
| resume-multi-nearcap-c1 | 3 | 72/72 | 72/72 | 0 | 45.21 / 46 | 285.6 / 356.1 | 285.6 / 356.1 | 2.03–2.04 | 16.1–16.3 | 207–210 | 4.8–6.5 |
| resume-multi-nearcap-c4 | 3 | 72/72 | 72/72 | 0 | 45.21 / 46 | 554.0 / 722.6 | 554.0 / 722.6 | 4.87–5.40 | 38.7–43.0 | 212–234 | 4.5–6.2 |
| resume-multi-nearcap-c8 | 3 | 72/72 | 60/72 | 12 (5 s) | 45.38 / 47 | 622.4 / 5807.1 | 572.8 / 755.8 | 3.05–3.31 | 24.3–26.4 | 216–243 | 4.7–6.1 |

## Request time by kind, client side (ms p50 / p95, 200 only; 429 separately)

| scenario | probe | first chunk | middle chunk | final chunk (validates) | 429 |
|---|---|---|---|---|---|
| burst-multi-common-c4 | 6.7 / 26.8 | 18.6 / 32.1 | 8.8 / 16.7 | 24.2 / 36.4 | — |
| burst-multi-mib-c4 | 6.4 / 23.2 | 16.7 / 41.1 | 10.6 / 13.6 | 31.6 / 35.4 | — |
| burst-multi-nearcap-c4 | 6.8 / 13.7 | 17.1 / 33.4 | 11.0 / 15.0 | 136.7 / 171.8 | — |
| burst-multi-nearcap-c8 | 11.2 / 26.6 | 19.1 / 30.7 | 11.3 / 20.7 | 153.1 / 190.6 | 5.6 / 15.5 |
| full-multi-common-c1 | 2.3 / 5.1 | 5.5 / 9.8 | 4.3 / 5.3 | 13.5 / 17.1 | — |
| full-multi-common-c2 | 3.5 / 9.1 | 8.5 / 14.3 | 6.3 / 8.3 | 16.2 / 19.8 | — |
| full-multi-common-c4 | 6.7 / 19.8 | 17.5 / 30.8 | 11.2 / 17.4 | 24.8 / 38.3 | — |
| full-multi-common-c8 | 8.0 / 20.7 | 20.7 / 38.0 | 11.3 / 19.9 | 26.2 / 42.5 | 12.3 / 19.5 |
| full-multi-common-c16 | 9.2 / 29.4 | 20.9 / 31.7 | 12.9 / 19.1 | 29.7 / 58.3 | 12.3 / 24.2 |
| full-multi-mib-c1 | 2.1 / 6.5 | 4.8 / 10.4 | 3.7 / 5.7 | 17.2 / 21.3 | — |
| full-multi-mib-c2 | 3.2 / 10.0 | 8.4 / 16.1 | 6.0 / 8.5 | 21.6 / 28.9 | — |
| full-multi-mib-c4 | 7.5 / 22.9 | 21.2 / 37.6 | 12.3 / 21.6 | 35.3 / 59.0 | — |
| full-multi-mib-c8 | 8.4 / 23.6 | 20.8 / 47.7 | 12.5 / 39.9 | 35.3 / 53.2 | 11.9 / 17.2 |
| full-multi-mib-c16 | 14.5 / 48.4 | 22.8 / 41.1 | 12.3 / 18.3 | 35.6 / 53.5 | 16.8 / 48.3 |
| full-multi-nearcap-c1 | 2.3 / 3.2 | 5.0 / 9.5 | 3.7 / 5.1 | 85.0 / 91.0 | — |
| full-multi-nearcap-c2 | 3.4 / 8.8 | 8.0 / 13.3 | 6.1 / 8.1 | 100.1 / 114.2 | — |
| full-multi-nearcap-c4 | 7.1 / 25.6 | 17.2 / 43.3 | 11.8 / 15.9 | 143.9 / 162.4 | — |
| full-multi-nearcap-c8 | 7.5 / 25.3 | 17.1 / 29.3 | 11.2 / 14.8 | 141.2 / 151.1 | 12.9 / 22.3 |
| full-multi-nearcap-c16 | 12.7 / 35.9 | 20.8 / 41.7 | 11.7 / 18.7 | 149.0 / 224.4 | 17.0 / 28.7 |
| full-same-common-c2 | 2.2 / 9.3 | 4.9 / 9.9 | 3.7 / 6.4 | 12.4 / 16.9 | 6.2 / 9.0 |
| full-same-common-c4 | 2.7 / 12.8 | 6.1 / 17.7 | 4.6 / 8.3 | 14.0 / 20.1 | 6.8 / 11.2 |
| full-same-mib-c2 | 1.9 / 10.1 | 4.3 / 10.9 | 3.1 / 5.5 | 16.0 / 21.4 | 9.7 / 9.9 |
| full-same-mib-c4 | 2.1 / 14.8 | 4.8 / 17.0 | 3.5 / 7.1 | 17.0 / 21.7 | 9.1 / 15.7 |
| full-same-nearcap-c2 | 2.4 / 8.3 | 5.0 / 11.1 | 3.8 / 5.9 | 87.5 / 108.4 | 6.5 / 8.2 |
| full-same-nearcap-c4 | 2.3 / 8.8 | 5.2 / 11.1 | 3.8 / 5.3 | 87.3 / 95.1 | 4.6 / 9.6 |
| resume-multi-common-c1 | 4.2 / 9.7 | 6.8 / 14.2 | 6.4 / 13.7 | 17.9 / 28.9 | — |
| resume-multi-common-c4 | 5.6 / 15.6 | 12.3 / 25.2 | 8.5 / 18.2 | 24.1 / 35.2 | — |
| resume-multi-common-c8 | 6.6 / 29.9 | 16.2 / 30.4 | 9.7 / 17.7 | 25.8 / 54.0 | 23.8 / 29.4 |
| resume-multi-mib-c1 | 3.6 / 9.6 | 5.5 / 9.4 | 4.3 / 9.7 | 23.0 / 27.6 | — |
| resume-multi-mib-c4 | 4.8 / 16.3 | 11.5 / 28.4 | 7.8 / 15.2 | 27.4 / 46.6 | — |
| resume-multi-mib-c8 | 6.1 / 26.3 | 16.3 / 36.2 | 10.9 / 21.5 | 32.2 / 74.8 | 12.9 / 22.9 |
| resume-multi-nearcap-c1 | 3.2 / 6.2 | 5.4 / 8.4 | 4.0 / 6.0 | 87.2 / 100.6 | — |
| resume-multi-nearcap-c4 | 5.1 / 11.8 | 10.8 / 26.4 | 8.6 / 13.4 | 150.9 / 219.5 | — |
| resume-multi-nearcap-c8 | 6.3 / 22.9 | 14.0 / 48.2 | 9.9 / 15.4 | 143.5 / 221.4 | 10.9 / 16.7 |

## Memory (API process, MiB) and connections, per run min–max or max

| scenario | RSS ready | RSS before window | RSS peak | footprint peak | photo in flight | same-account in flight | PG backends | PG active | pool out | pool waits | threads busy |
|---|---|---|---|---|---|---|---|---|---|---|---|
| burst-multi-common-c4 | 116.5–116.8 | 120.3–120.6 | 166.9–167.7 | 148.6–149.5 | 4 | 1 | 4 | 4 | 4 | 0 | 4 |
| burst-multi-mib-c4 | 116.3–116.6 | 121.9–122.2 | 179.9–182.2 | 161.6–164.0 | 4 | 1 | 4 | 4 | 4 | 0 | 4 |
| burst-multi-nearcap-c4 | 116.5–116.6 | 189.8–190.6 | 546.1–585.4 | 533.5–558.7 | 4 | 1 | 4 | 4 | 4 | 0 | 4 |
| burst-multi-nearcap-c8 | 116.4–116.7 | 189.8–190.7 | 464.6–499.9 | 411.9–473.4 | 4 | 1 | 8 | 4 | 8 | 0 | 8 |
| full-multi-common-c1 | 116.2–116.6 | 120.1–121.1 | 120.6–121.4 | 102.3–103.1 | 1 | 1 | 1 | 1 | 1 | 0 | 1 |
| full-multi-common-c2 | 116.3–116.8 | 120.1–121.3 | 134.9–136.2 | 116.6–118.0 | 2 | 1 | 2 | 2 | 2 | 0 | 2 |
| full-multi-common-c4 | 116.4–116.6 | 120.2–120.9 | 166.9–167.5 | 148.6–149.3 | 4 | 1 | 4 | 4 | 4 | 0 | 4 |
| full-multi-common-c8 | 116.3–116.5 | 120.1–120.3 | 168.7–170.0 | 150.5–154.1 | 4 | 1 | 8 | 4 | 8 | 0 | 8 |
| full-multi-common-c16 | 116.3–116.7 | 120.1–120.6 | 168.4–175.0 | 150.2–156.8 | 4 | 1 | 14 | 4 | 13 | 0 | 16 |
| full-multi-mib-c1 | 116.4–116.7 | 122.0–122.4 | 122.2–124.7 | 103.9–106.4 | 1 | 1 | 1 | 1 | 1 | 0 | 1 |
| full-multi-mib-c2 | 116.5–116.6 | 122.1–122.1 | 141.1–142.4 | 122.9–124.1 | 2 | 1 | 2 | 2 | 2 | 0 | 2 |
| full-multi-mib-c4 | 116.5–116.6 | 122.0–122.2 | 179.6–182.1 | 161.3–163.8 | 4 | 1 | 4 | 4 | 4 | 0 | 4 |
| full-multi-mib-c8 | 116.2–116.4 | 121.8–122.5 | 178.9–183.7 | 163.0–164.0 | 4 | 1 | 8 | 4 | 7 | 0 | 8 |
| full-multi-mib-c16 | 116.4–116.9 | 122.1–122.5 | 182.2–186.2 | 162.8–168.0 | 4 | 1 | 16 | 8 | 16 | 0 | 16 |
| full-multi-nearcap-c1 | 116.3–116.6 | 189.7–190.0 | 279.2–320.3 | 293.6–300.2 | 1 | 1 | 1 | 1 | 1 | 0 | 1 |
| full-multi-nearcap-c2 | 116.6–116.6 | 189.9–190.0 | 397.6–432.3 | 387.8–440.0 | 2 | 1 | 2 | 2 | 2 | 0 | 2 |
| full-multi-nearcap-c4 | 116.3–116.6 | 189.6–190.1 | 576.9–587.9 | 548.2–590.5 | 4 | 1 | 4 | 4 | 4 | 0 | 4 |
| full-multi-nearcap-c8 | 116.5–116.5 | 189.8–189.8 | 523.2–535.4 | 476.7–489.2 | 4 | 1 | 8 | 4 | 8 | 0 | 8 |
| full-multi-nearcap-c16 | 116.4–116.7 | 189.8–190.2 | 493.5–528.6 | 456.3–512.6 | 4 | 1 | 13 | 4 | 13 | 0 | 16 |
| full-same-common-c2 | 116.7–116.8 | 120.6–121.0 | 121.0–121.9 | 102.5–103.5 | 1 | 1 | 2 | 1 | 2 | 0 | 2 |
| full-same-common-c4 | 116.2–116.4 | 120.2–121.8 | 121.0–123.0 | 104.0–104.7 | 1 | 1 | 4 | 4 | 4 | 0 | 4 |
| full-same-mib-c2 | 116.6–116.6 | 122.1–122.2 | 123.7–127.9 | 104.4–109.4 | 1 | 1 | 2 | 2 | 2 | 0 | 2 |
| full-same-mib-c4 | 116.3–116.7 | 121.9–122.1 | 122.7–125.5 | 104.4–106.6 | 1 | 1 | 4 | 1 | 4 | 0 | 4 |
| full-same-nearcap-c2 | 116.2–116.9 | 188.9–189.6 | 268.9–271.0 | 229.4–233.7 | 1 | 1 | 2 | 1 | 2 | 0 | 2 |
| full-same-nearcap-c4 | 116.3–116.6 | 190.0–190.8 | 244.6–252.5 | 212.9–229.9 | 1 | 1 | 4 | 1 | 4 | 0 | 4 |
| resume-multi-common-c1 | 116.3–116.6 | 120.2–120.4 | 120.5–122.3 | 102.2–104.0 | 1 | 1 | 1 | 1 | 1 | 0 | 1 |
| resume-multi-common-c4 | 116.5–116.6 | 120.3–120.4 | 138.6–166.7 | 120.3–148.5 | 4 | 1 | 4 | 4 | 4 | 0 | 4 |
| resume-multi-common-c8 | 116.5–116.7 | 120.3–120.5 | 154.6–169.0 | 135.4–150.8 | 4 | 1 | 8 | 4 | 8 | 0 | 8 |
| resume-multi-mib-c1 | 116.5–116.7 | 122.1–122.7 | 122.8–123.7 | 103.9–104.5 | 1 | 1 | 1 | 1 | 1 | 0 | 1 |
| resume-multi-mib-c4 | 116.4–116.8 | 122.0–122.6 | 178.2–179.4 | 160.0–161.2 | 4 | 1 | 4 | 4 | 4 | 0 | 4 |
| resume-multi-mib-c8 | 116.3–116.6 | 121.9–122.2 | 164.6–180.9 | 146.4–156.4 | 4 | 1 | 8 | 4 | 8 | 0 | 8 |
| resume-multi-nearcap-c1 | 116.4–117.2 | 189.9–190.3 | 254.2–263.7 | 214.7–229.3 | 1 | 1 | 1 | 1 | 1 | 0 | 1 |
| resume-multi-nearcap-c4 | 116.4–116.6 | 189.9–190.7 | 485.5–533.6 | 490.8–517.7 | 4 | 1 | 4 | 4 | 4 | 0 | 4 |
| resume-multi-nearcap-c8 | 116.4–116.8 | 189.8–189.9 | 473.1–504.0 | 409.0–474.7 | 4 | 1 | 8 | 4 | 7 | 0 | 8 |

## Resume offsets (all runs)

| scenario | interruption | photos | offset as expected | resume probe 429 | observed offsets |
|---|---|---|---|---|---|
| resume-multi-common-c1 | abort_body | 15 | 15 | 0 | 196608 |
| resume-multi-common-c1 | close_after_send | 15 | 15 | 0 | 393216 |
| resume-multi-common-c1 | lost_final | 12 | 12 | 0 | 484481 |
| resume-multi-common-c1 | lost_reply | 15 | 15 | 0 | 393216 |
| resume-multi-common-c1 | stop | 15 | 15 | 0 | 196608 |
| resume-multi-common-c4 | abort_body | 15 | 15 | 0 | 196608 |
| resume-multi-common-c4 | close_after_send | 15 | 15 | 0 | 393216 |
| resume-multi-common-c4 | lost_final | 12 | 12 | 0 | 484481 |
| resume-multi-common-c4 | lost_reply | 15 | 15 | 0 | 393216 |
| resume-multi-common-c4 | stop | 15 | 15 | 0 | 196608 |
| resume-multi-common-c8 | abort_body | 15 | 15 | 0 | 196608 |
| resume-multi-common-c8 | close_after_send | 15 | 15 | 0 | 393216 |
| resume-multi-common-c8 | lost_final | 12 | 12 | 0 | 484481 |
| resume-multi-common-c8 | lost_reply | 15 | 15 | 0 | 393216 |
| resume-multi-common-c8 | stop | 15 | 15 | 0 | 196608 |
| resume-multi-mib-c1 | abort_body | 15 | 15 | 0 | 589824 |
| resume-multi-mib-c1 | close_after_send | 15 | 15 | 0 | 786432 |
| resume-multi-mib-c1 | lost_final | 12 | 12 | 0 | 1041316 |
| resume-multi-mib-c1 | lost_reply | 15 | 15 | 0 | 786432 |
| resume-multi-mib-c1 | stop | 15 | 15 | 0 | 589824 |
| resume-multi-mib-c4 | abort_body | 15 | 15 | 0 | 589824 |
| resume-multi-mib-c4 | close_after_send | 15 | 15 | 0 | 786432 |
| resume-multi-mib-c4 | lost_final | 12 | 12 | 0 | 1041316 |
| resume-multi-mib-c4 | lost_reply | 15 | 15 | 0 | 786432 |
| resume-multi-mib-c4 | stop | 15 | 15 | 0 | 589824 |
| resume-multi-mib-c8 | abort_body | 15 | 15 | 0 | 589824 |
| resume-multi-mib-c8 | close_after_send | 15 | 15 | 0 | 786432 |
| resume-multi-mib-c8 | lost_final | 12 | 12 | 0 | 1041316 |
| resume-multi-mib-c8 | lost_reply | 15 | 15 | 0 | 786432 |
| resume-multi-mib-c8 | stop | 15 | 15 | 0 | 589824 |
| resume-multi-nearcap-c1 | abort_body | 15 | 15 | 0 | 4128768 |
| resume-multi-nearcap-c1 | close_after_send | 15 | 15 | 0 | 4325376 |
| resume-multi-nearcap-c1 | lost_final | 12 | 12 | 0 | 8340706 |
| resume-multi-nearcap-c1 | lost_reply | 15 | 15 | 0 | 4325376 |
| resume-multi-nearcap-c1 | stop | 15 | 15 | 0 | 4128768 |
| resume-multi-nearcap-c4 | abort_body | 15 | 15 | 0 | 4128768 |
| resume-multi-nearcap-c4 | close_after_send | 15 | 15 | 0 | 4325376 |
| resume-multi-nearcap-c4 | lost_final | 12 | 12 | 0 | 8340706 |
| resume-multi-nearcap-c4 | lost_reply | 15 | 15 | 0 | 4325376 |
| resume-multi-nearcap-c4 | stop | 15 | 15 | 0 | 4128768 |
| resume-multi-nearcap-c8 | abort_body | 15 | 15 | 0 | 4128768 |
| resume-multi-nearcap-c8 | close_after_send | 15 | 15 | 0 | 4325376 |
| resume-multi-nearcap-c8 | lost_final | 12 | 12 | 0 | 8340706 |
| resume-multi-nearcap-c8 | lost_reply | 15 | 15 | 0 | 4325376 |
| resume-multi-nearcap-c8 | stop | 15 | 15 | 0 | 4128768 |

## Checks (all runs)

A run passes when every photo restores with the fixture SHA-256, /photos/verify confirms it, its row is complete with the expected chunk layout, no chunk is orphaned, the quota counters equal the row aggregates, the site counter equals (photos, bytes, 0 pending), ops/photo_quota_check.py exits 0, the API logs no error, no photo failed and every resume offset was as expected.

| scenario | runs all checks pass | download SHA-256 match | verify confirmed | rows complete | photos | orphan chunks | quota = rows (runs) | site quota = expected (runs) | ops/photo_quota_check.py | API error lines |
|---|---|---|---|---|---|---|---|---|---|---|
| burst-multi-common-c4 | 3/3 | 72 | 72 | 72 | 72 | 0 | 3 | 3 | ['photo quota consistent: 6 scope rows'] | 0 |
| burst-multi-mib-c4 | 3/3 | 72 | 72 | 72 | 72 | 0 | 3 | 3 | ['photo quota consistent: 6 scope rows'] | 0 |
| burst-multi-nearcap-c4 | 3/3 | 72 | 72 | 72 | 72 | 0 | 3 | 3 | ['photo quota consistent: 6 scope rows'] | 0 |
| burst-multi-nearcap-c8 | 3/3 | 72 | 72 | 72 | 72 | 0 | 3 | 3 | ['photo quota consistent: 10 scope rows'] | 0 |
| full-multi-common-c1 | 3/3 | 72 | 72 | 72 | 72 | 0 | 3 | 3 | ['photo quota consistent: 3 scope rows'] | 0 |
| full-multi-common-c2 | 3/3 | 72 | 72 | 72 | 72 | 0 | 3 | 3 | ['photo quota consistent: 4 scope rows'] | 0 |
| full-multi-common-c4 | 3/3 | 72 | 72 | 72 | 72 | 0 | 3 | 3 | ['photo quota consistent: 6 scope rows'] | 0 |
| full-multi-common-c8 | 3/3 | 72 | 72 | 72 | 72 | 0 | 3 | 3 | ['photo quota consistent: 10 scope rows'] | 0 |
| full-multi-common-c16 | 3/3 | 96 | 96 | 96 | 96 | 0 | 3 | 3 | ['photo quota consistent: 18 scope rows'] | 0 |
| full-multi-mib-c1 | 3/3 | 72 | 72 | 72 | 72 | 0 | 3 | 3 | ['photo quota consistent: 3 scope rows'] | 0 |
| full-multi-mib-c2 | 3/3 | 72 | 72 | 72 | 72 | 0 | 3 | 3 | ['photo quota consistent: 4 scope rows'] | 0 |
| full-multi-mib-c4 | 3/3 | 72 | 72 | 72 | 72 | 0 | 3 | 3 | ['photo quota consistent: 6 scope rows'] | 0 |
| full-multi-mib-c8 | 3/3 | 72 | 72 | 72 | 72 | 0 | 3 | 3 | ['photo quota consistent: 10 scope rows'] | 0 |
| full-multi-mib-c16 | 3/3 | 96 | 96 | 96 | 96 | 0 | 3 | 3 | ['photo quota consistent: 18 scope rows'] | 0 |
| full-multi-nearcap-c1 | 3/3 | 72 | 72 | 72 | 72 | 0 | 3 | 3 | ['photo quota consistent: 3 scope rows'] | 0 |
| full-multi-nearcap-c2 | 3/3 | 72 | 72 | 72 | 72 | 0 | 3 | 3 | ['photo quota consistent: 4 scope rows'] | 0 |
| full-multi-nearcap-c4 | 3/3 | 72 | 72 | 72 | 72 | 0 | 3 | 3 | ['photo quota consistent: 6 scope rows'] | 0 |
| full-multi-nearcap-c8 | 3/3 | 72 | 72 | 72 | 72 | 0 | 3 | 3 | ['photo quota consistent: 10 scope rows'] | 0 |
| full-multi-nearcap-c16 | 3/3 | 96 | 96 | 96 | 96 | 0 | 3 | 3 | ['photo quota consistent: 18 scope rows'] | 0 |
| full-same-common-c2 | 3/3 | 72 | 72 | 72 | 72 | 0 | 3 | 3 | ['photo quota consistent: 3 scope rows'] | 0 |
| full-same-common-c4 | 3/3 | 72 | 72 | 72 | 72 | 0 | 3 | 3 | ['photo quota consistent: 3 scope rows'] | 0 |
| full-same-mib-c2 | 3/3 | 72 | 72 | 72 | 72 | 0 | 3 | 3 | ['photo quota consistent: 3 scope rows'] | 0 |
| full-same-mib-c4 | 3/3 | 72 | 72 | 72 | 72 | 0 | 3 | 3 | ['photo quota consistent: 3 scope rows'] | 0 |
| full-same-nearcap-c2 | 3/3 | 72 | 72 | 72 | 72 | 0 | 3 | 3 | ['photo quota consistent: 3 scope rows'] | 0 |
| full-same-nearcap-c4 | 3/3 | 72 | 72 | 72 | 72 | 0 | 3 | 3 | ['photo quota consistent: 3 scope rows'] | 0 |
| resume-multi-common-c1 | 3/3 | 72 | 72 | 72 | 72 | 0 | 3 | 3 | ['photo quota consistent: 3 scope rows'] | 0 |
| resume-multi-common-c4 | 3/3 | 72 | 72 | 72 | 72 | 0 | 3 | 3 | ['photo quota consistent: 6 scope rows'] | 0 |
| resume-multi-common-c8 | 3/3 | 72 | 72 | 72 | 72 | 0 | 3 | 3 | ['photo quota consistent: 10 scope rows'] | 0 |
| resume-multi-mib-c1 | 3/3 | 72 | 72 | 72 | 72 | 0 | 3 | 3 | ['photo quota consistent: 3 scope rows'] | 0 |
| resume-multi-mib-c4 | 3/3 | 72 | 72 | 72 | 72 | 0 | 3 | 3 | ['photo quota consistent: 6 scope rows'] | 0 |
| resume-multi-mib-c8 | 3/3 | 72 | 72 | 72 | 72 | 0 | 3 | 3 | ['photo quota consistent: 10 scope rows'] | 0 |
| resume-multi-nearcap-c1 | 3/3 | 72 | 72 | 72 | 72 | 0 | 3 | 3 | ['photo quota consistent: 3 scope rows'] | 0 |
| resume-multi-nearcap-c4 | 3/3 | 72 | 72 | 72 | 72 | 0 | 3 | 3 | ['photo quota consistent: 6 scope rows'] | 0 |
| resume-multi-nearcap-c8 | 3/3 | 72 | 72 | 72 | 72 | 0 | 3 | 3 | ['photo quota consistent: 10 scope rows'] | 0 |
