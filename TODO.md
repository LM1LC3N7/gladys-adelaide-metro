# TODO

## Decisions

- **Version 0.1.0** set by hand in package.json, the lock, the manifest and
  `docker_image` (first release; the Release workflow takes over after).
  SDK `^0.16.1` (latest on npm, checked 2026-12-10).
- **Base**: gladys-mississauga-transit (the neighbour named by the lot,
  published and reviewed APPROVED at lot 30, r1 fixes included), copied
  whole: `src/app.js` tested outside `index.js`, `src/devices/outage.js`,
  empty / headerless / stale alerts never "Normal", growing pause per source
  after 429/5xx (`Retry-After` kept), bounded bodies, monotonic clock,
  category `transport`. The template's dead code (camera, light, plug,
  motionSensor, switchDevice, weatherStation, the template scenes, widgets and
  weather, and their tests) is gone. `src/network.js`, `gtfs/`, the texts and
  the tests' landmarks differ, plus the additions below.
- **Access re-checked 2026-12-10**: `gtfs.adelaidemetro.com.au/v1/realtime/
trip_updates` (255 KB), `service_alerts` (80 KB), `vehicle_positions` and
  `static/latest/google_transit.zip` (17.9 MB, feed version 1727, valid
  2026-12-04 to 2027-04-09) answer 200 without key, account or form. The API
  description (`gtfsr-feed-v1-swagger-apigateway.yaml`, "BETA release")
  says: trip updates "refreshed every 60 seconds", alerts "every 5 minutes".
- **Licence**: data.sa.gov.au lists the GTFS dataset
  (`https-gtfs-adelaidemetro-com-au`) and the real-time one
  (`adelaide-metro-real-time-passenger-information`) under "Creative Commons
  Attribution" (`cc-by`); the brief and the lot proposal give CC BY 4.0. The
  attribution (source, licence URL, changes made) is in README.md,
  docs/en.md, docs/fr.md, THIRD_PARTY_NOTICES.md (locked by a test) and in the
  "Connected" status line (`NETWORK.attribution`). The developer page of the
  operator's website answers 403 to the VM (not worked around): its own
  terms, if any, are not read.
- **No logo, no brand as a shown name** (lot 31 wave-1 lessons): the
  developer page was not readable, and CC BY grants no trademark. Store name
  "Adelaide Transit" (16 characters), device prefix "Adelaide – ", lines
  device "Adelaide – Trains and trams", `NETWORK.operator` "Adelaide GTFS"
  (the source named in messages), widget labels without the brand. "Adelaide
  Metro" appears only in the attribution and the trademark notice; a test
  (`test/manifest.test.js`) forbids it in the manifest texts and the network
  names. Cover: the generated card of the sisters, without logo. The
  repository name stays `gladys-adelaide-metro`.
- **Stop codes ≠ stop_ids**: riders know the 5-digit `stop_code` of the sign
  (16490 = Adelaide Railway Station), the feeds speak `stop_id` (6665); the
  table maps one to the other. No padding (`stopCodeDigits: null`). Live check
  2026-12-10: 11,384 of 11,384 stop time updates of the TripUpdates named a
  stop_id of the static GTFS that carries a stop_code, and every route_id was
  in routes.txt.
- **Regional coaches left out** (`NETWORK.gtfs.ownAgency`, `ownNetwork()` in
  `scripts/update-stops.mjs`): the archive carries 13 agencies; only the five
  "Adelaide Metro (…)" ones (Rail Commissioner, Tram, SouthLink, Torrens
  Transit, Busways) are in the real time (live check: agencies 2, 3, 4, 5, 8
  only). Stops served only by the others (Stateliner, LinkSA, SeaLink…) and
  their routes are dropped: the table keeps 7,654 stop codes (of the 9,118
  stops of the archive, about 1,460 left out) and 532 routes of 688.
- **Lines device**: the six train lines and the tram, ids `BEL`, `GAW`,
  `OUTHA`, `GRNG`, `SEAFRD`, `FLNDRS`, `TRAM` (forever). A line groups its
  route_ids (GAW = GAW, GAWC, SALIS; OUTHA = OUTHA, OSBORN, PTDOCK; SEAFRD =
  SEAFRD, NOAR; TRAM = GLNELG, BTANIC, FESTVL). The O-Bahn busway is not a
  line here (its routes are ordinary bus routes).
- **Alerts header in local time** (`NETWORK.realtime.alertsTimestamp`): the
  live alerts header is the Adelaide wall clock written as UTC (13:15:40
  "UTC" read at 02:46:02 UTC = 13:16:02 local), while the TripUpdates header
  and the active periods are true UTC. A header more than an hour ahead is
  shifted back by the Adelaide offset (Intl, +10:30 / +9:30) of the instant
  it was written: of the offsets of now and now ± 2 h, the one bringing the
  header closest to now (review r1 I1: the offset of now alone made every
  header written before a DST change "Unknown" for up to 15 min). Tested
  around 2026-10-04, 2027-04-04 and 2027-10-03, headers 0 to 15 min old,
  local and true UTC. A header still more than 5 minutes ahead
  (`FUTURE_FEED_SECONDS`) or stale makes every line unknown, with the cause
  as message; the third such read in a row fails with a `userMessage`
  (`UNTRUSTED_HEADER_READS`), so the outage circuit and the status line say
  it. A fixed feed (true UTC) needs no change.
  Review r2 I1: only the offsets consistent with the instant they imply are
  kept (`zoneOffsetSeconds(TZ, ts - o) === o`), the older one in the repeated
  hour. Accepted trade-off (orchestrator, review r3): in the repeated hour of
  the April change (02:00-03:00 local) a live header reads 60 min old, so the
  lines are `Unknown` until 03:00, once a year, rather than ever taking a feed
  stuck an hour ago for a live one. Said in docs/en.md and docs/fr.md.
- **Alerts stale after 30 min** (`alertsStaleSeconds`), not 10: the header
  moved by 15 minutes between two reads (13:00:39 then 13:15:40), and was
  12 minutes old once.
- **Every live alert is a notice**: on 2026-12-10 the 73 alerts all had
  effect UNKNOWN_EFFECT (8), no severity, cause UNKNOWN, route-only informed
  entities, and none named a train or tram route. A real train disruption
  would show as a notice unless the feed sets an effect or SEVERE; not
  guessed from the title (see Next). Bodies are HTML: read as text
  (`htmlToText`, Calgary's rule, regexes made linear with `[^<>]`).
- **Intervals never faster than the source**: departures default 60 s,
  minimum 60 s (`MIN_POLL_FREQUENCY` from `NETWORK.realtime.rebuildMs`,
  `FEED_REBUILD_MS` 60 s); lines default 300 s, minimum 300 s
  (`MIN_LINES_POLL_FREQUENCY`, `normalizePollFrequency` takes a minimum per
  source). The brief's 30 s default yields to the rule of the open data (a
  60 s feed read every 30 s brings nothing).
- **Accept header** (`NETWORK.realtime.accept`): the API gateway answers
  the protobuf only when `application/x-google-protobuf` (or `*/*` alone)
  comes first; to the sisters' `application/x-protobuf, …` it answered the
  same bytes base64-encoded as `application/json` (2026-12-10: 338 KB instead
  of 254 KB, "unsupported wire type 3" in the decoder). Found by the live
  check after the first `gi install`; locked by two tests and a mutant. A
  base64 answer is a decode error (never "Normal").
- **Headsigns** are destinations ("City", "Marion (continues to Glenelg)"):
  no `tidyHeadsign` hook.
- **Transitous** prefix `au-sa-Adelaide-Metro_` (checked live 2026-12-10:
  real time included, `realTime: true`).
- **Tests**: no real response is committed; fixtures are synthetic. The live
  feeds were read from the VM to check ids, alert shapes and the header clock.
- **Workflows**: the template's `.github/` is kept, nothing changed by hand.
- **Dockerfile**: copies `gtfs/`, `LICENSE` and `THIRD_PARTY_NOTICES.md`.
- **No `keywords`** in the manifest; `countries: ["AU"]` with
  `gladys_version: ">=5.3.0"`.

- **Review r1 (cadence and feeds)**: the poll schedule tolerates a tenth of
  the interval but at most 5 s (`readFloorMs`: 60 s -> 55 s, 300 s -> 295 s,
  no alerts read at 270 s); the TripUpdates cache lasts 1 s less than that
  floor (`feedMaxAgeMs`, 54 s), so a tick let through always reads (no 120 s
  gap). The cache keeps the feed bytes: a device added within the interval
  decodes them again (one read for three devices). A TripUpdates header over
  30 min old (`DEAD_FEED_SECONDS`) fails the read with a message; a JSON
  answer of the gateway says so. HTML entities: typographic and numeric ones
  read. Trademark notice worded "are or may be" (the developer page was not
  readable). The "disrupted" trigger stays tied to the effect (no title
  guessing until a real train alert is seen); the docs say to use "notice".

## Next

- Mutants: `scripts/mutants.json` (the shared ones and those of the
  Adelaide additions). Run them again after a change of a guard.
- Watch a real train or tram alert: if the feed keeps UNKNOWN_EFFECT for
  "Buses replace trains", consider reading the title ("Bus replacement",
  "No trains") as a disruption, like gladys-calgary-transit does.
- If the operator fixes the alerts header to true UTC, nothing to do.
- Vehicle positions (`/v1/realtime/vehicle_positions`) if a "where is my bus"
  feature is wanted.

## Next patch

- Review r3 minors: test the no-consistent-offset branch of `alertsTimestamp`; a clearer
  message than "not updated for 60 min" during the repeated April hour.
- The memory of a removed stop stays until the restart (`src/scenes/triggers.js`).
- **Known limit of `update-stops`**: `lastingStopIds` keeps a new stop only when served for
  `LASTING_DAYS` (14) days or more. In the last 14 days of the timetable that refuses every
  new stop: run it with a GTFS that has more than 14 days left.
- **Known limits of the scheduled departures**: one may be a trip that does not run, when
  the feed says nothing of it. At the first read after a start, a vehicle that went by
  early while the feed no longer lists the stop may show until its scheduled time.

Next patch: check in scripts/update-stops.mjs that the last stop of the trips still has the sequence 999 (src: terminusSequence); add tests for the surviving mutants of review-horaire-au-r1.md
