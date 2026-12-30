# Phase 06 — Performance report

For the technical team. State of 30 December 2026, final code.

**No request failed or took longer than 5 seconds, up to 25 at the same time.** One slow case was found and corrected. The weak point is unchanged: many very active customers at once.

These are measurements on a developer computer, **not a promise for the server**. Repeat the short test below there.

## How it was measured

- **Data,** as in Phase 05: 20,000 products, 12,000 of them approved face care; 20,000 customers; 100,000 orders with 300,000 lines; 504,840 events.
- One API process. The customers of the test run in the same process, so its memory includes them.
- **MySQL 8.0.46 in a Docker container**, the version reported for the test server. Phase 05 used 8.0.30 directly on the computer. In the container every query travels a little further, about 0.4 ms. **Requests with many short queries therefore look slower than in Phase 05, although their code is the same.** Compare the number of queries, not only the times.

## One request at a time

| Request | Phase 05, median | Median | p95 | Queries, before → now |
|---|---|---|---|---|
| Home, guest | 9 ms | 17 ms | 24 ms | 11 → 11 |
| Home, little activity | 71 ms | 88 ms | 136 ms | 34 → 34 |
| Home, more than 600 activities | 281 ms | 295 ms | 349 ms | 66 → 96 ¹ |
| Product page with similar products, guest | 69 ms | 79 ms | 103 ms | 26 → 26 |
| Product page, customer | 112 ms | 140 ms | 167 ms | 59 → 59 |
| Older `GET /recommendations` | 1,862 ms ² | **317 ms** | 360 ms | 32 → 32 |
| Making a routine | 128 ms | 168 ms | 210 ms | 86 → 90 |
| Current routine | 12 ms | 33 ms | 58 ms | 47 → 47 |
| Alternatives of a step | – | 60 ms | 72 ms | 42 |
| 20 new views | 10 ms | 18 ms | 22 ms | 10 → 10 |
| Best sellers | 53 ms | 44 ms | 56 ms | 7 → 7 |

¹ The customers in this test now also have a routine, so the page contains one more section.
² MySQL 8.0.30 is slow with statements of thousands of values. On 8.0.46 it was 442 ms before Phase 05.

## Several at the same time

| Request | 10: median | 10: p95 | 10: per second | 25: median | 25: p95 | 25: per second |
|---|---|---|---|---|---|---|
| Home, guest | 69 ms | 84 ms | 140 | 173 ms | 209 ms | 142 |
| Home, little activity | 390 ms | 520 ms | 24 | 1,126 ms | 1,249 ms | 22 |
| Home, very active | 1,120 ms | 1,346 ms | 8.7 | 2,546 ms | 2,586 ms | 9.8 |
| Product page, guest | 291 ms | 348 ms | 33 | 705 ms | 773 ms | 35 |
| Product page, customer | 685 ms | 773 ms | 14 | 1,424 ms | 1,530 ms | 18 |
| Older `GET /recommendations` | 1,184 ms | 1,357 ms | 8.2 | 2,722 ms | 3,044 ms | 8.9 |
| Making a routine | 1,039 ms | 1,120 ms | 9.4 | 2,453 ms | 2,571 ms | 10.5 |
| Alternatives | 349 ms | 382 ms | 28 | 783 ms | 927 ms | 31 |

In Phase 05, 10 very active customers at once had a median of 925 ms and 10.6 pages a second. More than 25 were not tried, because other projects were using the computer.

**Corrected in this phase:** 25 customers making their first routine at once blocked each other in the database.

| 25 at once | Before | After |
|---|---|---|
| Median | 3,054 ms | 2,453 ms |
| p95 | 4,981 ms | 2,571 ms |
| Longest | 6,720 ms | 2,577 ms |
| Refused | 2 of 50 | 0 |

## Dashboard

| Page | Phase 05, median | Median | p95 | Queries |
|---|---|---|---|---|
| Overview | 136 ms | 105 ms | 134 ms | 7 |
| Recommendation analytics, 30 days | 89 ms | 75 ms | 90 ms | 13 |
| The same, 366 days | 85 ms | 76 ms | 96 ms | 13 |
| Products of the sections, 366 days | 266 ms | 238 ms | 280 ms | 3 |
| Routine analytics, 366 days | 6 ms | 14 ms | 20 ms | 8 |
| Questionnaire analytics, 366 days | 4 ms | 7 ms | 11 ms | 7 |
| System health | 7 ms | 10 ms | 20 ms | 10 |
| Approval center | 169 ms | 143 ms | 163 ms | 8 |
| File with up to 10,000 products | 1,729 ms | 1,508 ms | 1,594 ms | 120 |

10 customers on the home page while 4 administrators work: median 1,685 ms, p95 1,944 ms (Phase 05: 1,109 ms with 4 administrators).

## Background calculation and memory

| | Phase 05 | Now |
|---|---|---|
| First run | 9.3 s | 6.2 s |
| Repeated run | 5.9 s | 5.1 s |
| Additional memory of the first run | 292 MB | 296 MB |
| Highest memory of the process during it | 525 MB | 539 MB |
| Results | 19,932 products, 13,316 pairs, 98,008 rows | The same |
| Highest memory of the process with 25 at once, test customers included | – | 1,153 MB |

**Plan 1.5 GB of memory for the API process** with this much data. A limit in PM2 below 1 GB would restart it under load.

## What to expect and what to do

| Situation | Measure |
|---|---|
| Personal home sections become slow | The page itself does not wait for them. Lower "products compared" in the settings; then more CPU |
| More than about 10 very active customers a second | A second API process. Request limits then count twice |
| The older list is slow | Check that MySQL is 8.0.46 or later |

## Short test on the server

After deployment, with both features off, at a quiet time. It only reads and needs no customer.

```bash
API=http://127.0.0.1:<PORT>/api/v1
PRODUCT=<id of a visible product>

for path in /health/ready /features /recommendations/home "/recommendations/products/$PRODUCT" "/products?limit=20"; do
  for i in $(seq 1 20); do curl -s -o /dev/null -w '%{http_code} %{time_total}\n' "$API$path"; done |
    sort -k2 -n | awk -v p="$path" '{t[NR]=$2; if ($1!=200) bad++} END {printf "%-55s median %.3f s  p95 %.3f s  not 200: %d\n", p, t[int((NR+1)/2)], t[int(NR*0.95)], bad}'
done

# 10 at the same time
seq 1 100 | xargs -P 10 -I{} curl -s -o /dev/null -w '%{http_code} %{time_total}\n' "$API/recommendations/home" |
  sort -k2 -n | awk '{t[NR]=$2; if ($1!=200) bad++} END {printf "10 at once: median %.3f s  p95 %.3f s  not 200: %d\n", t[50], t[95], bad}'

pm2 list          # memory and restarts
free -m; df -h
```

| Good | Look closer |
|---|---|
| No answer other than 200 | Any other answer |
| Home for guests below 0.2 s, p95 below 0.5 s | Three times as much |
| Memory below 1 GB and not growing after an hour | Growing, or restarts in PM2 |
| System health: last calculation successful | Failed, or reported as out of date |

Repeat it before releasing "Personalized recommendations", then with several **test** customers that have a profile.
