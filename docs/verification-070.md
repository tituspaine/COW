# COW Mobile 0.7.0 release evidence

28 December 2026 · [Game commit](https://github.com/tituspaine/COW/commit/d5a4683d2e1283a7c8c12133d8ec3e92884d0fc6) · [Independent release and voice checks](https://github.com/tituspaine/COW/actions/runs/52269842976)

## What ran

- 109 Node tests passed, including action, breach, clock and ground handling regressions. A mobile-sized Chromium browser rendered all three maps, walked out before joining, switched to ROOK and consumed both throwables in practice. Software rendering is unsuitable for measuring iPhone frame times.
- The production match smoke test verified opposing seats, movement, ammunition, relay configuration and recovery of the same seat with microphone off.
- The independent release check matched 45 files. A pair of automated clients on different providers received synthetic signal over the match Radio fallback. A separate two-browser test forced TURN and measured two-way audio energy after connection, recovery and match reconnect. Neither test used human speech or an actual iPhone moving from Wi-Fi to cellular.
- Two local simultaneous 24-seat simulation runs exposed timer drift under load. Some local stages ran slower than wall time and neither timed test reached the complete results screen before its cutoff. The new clock bounds catch-up to three ticks per callback. A long stall can still slow the clock.
- The [open city comparison](../third-party/city-tile.md) passed against a real Dutch tile at two levels of detail. It is a source geometry benchmark. The maps retain their existing boundaries and interiors.

## Private production District session

Twenty-four automated clients connected through one test host to a new unlisted match. Each joined through the ordinary match API, used the normal player delta decoder and sent movement, aiming, fire, jump, reload and equipment inputs. All seats had their gear and squad checked. A radio and signaling test verified that another squad did not receive either test message. The match timer had begun while clients were enrolling.

All 24 clients received a match finish across six stages. At the end, the slowest client averaged 20 state messages per second over the sample. The largest gap between received states was 2,453 ms. That stall is visible in the telemetry even though average cadence was on target. The capture cannot isolate the server, network or test host as its cause. Message cadence does not measure rendering speed. The high volume of kills comes from scripted close-range engagements and warrants a separate human pacing and spawn review.

| Elapsed s | Objective | Active | Min average Hz | Largest gap ms | Finished |
|---:|---|---:|---:|---:|---:|
| 0 | Ticket hall | 24 | 0 | 409 | 0 |
| 20 | Ticket hall | 24 | 19.77 | 573 | 0 |
| 40 | Ticket hall | 24 | 19.86 | 1039 | 0 |
| 60 | Ticket hall | 24 | 19.82 | 1452 | 0 |
| 66 | North market | 24 | 19.85 | 1452 | 0 |
| 86 | North market | 24 | 19.8 | 1452 | 0 |
| 106 | North market | 24 | 19.98 | 1452 | 0 |
| 126 | North market | 24 | 19.99 | 1452 | 0 |
| 146 | Freight exchange | 24 | 19.93 | 1452 | 0 |
| 166 | Freight exchange | 24 | 19.66 | 2340 | 0 |
| 186 | Freight exchange | 24 | 19.84 | 2340 | 0 |
| 206 | Freight exchange | 24 | 19.9 | 2453 | 0 |
| 226 | Freight exchange | 24 | 19.81 | 2453 | 0 |
| 227 | South square | 24 | 19.89 | 2453 | 0 |
| 247 | South square | 24 | 19.99 | 2453 | 0 |
| 267 | South square | 24 | 19.96 | 2453 | 0 |
| 287 | South square | 24 | 20 | 2453 | 0 |
| 306 | Customs yard | 24 | 19.99 | 2453 | 0 |
| 326 | Customs yard | 24 | 19.99 | 2453 | 0 |
| 346 | Customs yard | 24 | 19.96 | 2453 | 0 |
| 366 | Customs yard | 24 | 19.99 | 2453 | 0 |
| 385 | Ferry boarding | 24 | 19.99 | 2453 | 0 |
| 405 | Ferry boarding | 24 | 19.98 | 2453 | 0 |
| 425 | Ferry boarding | 24 | 19.99 | 2453 | 0 |
| 445 | Ferry boarding | 24 | 20 | 2453 | 0 |
| 465 | Ferry boarding | 24 | 20 | 2453 | 24 |

Active counts sockets that were open and recently updated within 2.5 seconds. The largest gap is cumulative. Minimum average Hz starts at zero on the first sample. Physical device frame pacing, heat, battery drain, touch latency and the quality of speech on cellular remain unverified.
