# CLAUDE.md

Guidance for Claude Code (and any other contributor) working in this repository.

## What this project is

An **external Gladys Assistant integration** for the public transport of
Adelaide (South Australia): buses, trains and trams of the Adelaide Metro
network. It runs as a Docker container next to a Gladys instance, talks to
Gladys through the official SDK (`@gladysassistant/integration-sdk`, v0.16),
and publishes **read-only** devices: one per watched stop, one for the status
of the six train lines and of the tram.

Unofficial: not affiliated with nor endorsed by Adelaide Metro or the
Government of South Australia. Data: the static GTFS (shipped as a stop table
in `gtfs/`), the GTFS-Realtime trip updates and service alerts (keyless), all
under CC BY 4.0 (attribution in the docs and the status line), and Transitous
(timetable, directions, stop descriptions). **No key anywhere. No logo, and the brand
"Adelaide Metro" names nothing the integration shows** (store name "Adelaide
Transit", device prefix "Adelaide – ", messages say "Adelaide GTFS"); it is
only written in the attribution and the trademark notice. A test locks it.

**Inactive shared code.** Adelaide has no docked bike share in the feeds
(`NETWORK.bike` is null): `src/api/bikes.js` and `src/devices/bikeStation.js`
stay, unused, to keep the code identical to the sister repositories, and so do
the `stopFeed` and `lineAlerts` paths of the TTC and the `scheduleOnly`
timetable path. `NETWORK.realtime.keyless` hides every key setting, button and
message.

**Design goal: usable by somebody who is not technical.** Nothing to type to
start: the house location (`location: true`) gives the suggested stops, there
is no key, and the connection status line (`src/status.js`) says what to do
next. Keep it that way: every new setting needs a default that works, and
every failure a message that says what to do.

**Sister integrations.** `gladys-mississauga-transit` (the base of this one),
`gladys-translink`, `gladys-octranspo`, `gladys-rtc-quebec`, `gladys-ttc`,
`gladys-calgary-transit`, `gladys-edmonton-transit`,
`gladys-york-region-transit` share this code base, derived from `gladys-stm`.
Everything that names the network lives in `src/network.js`, its data in
`gtfs/`, its texts in the manifest and the docs. Added here, for the sisters
too: `realtime.rebuildMs` / `alertsRebuildMs` (minimum intervals per source),
`realtime.alertsTimestamp` and `alertsStaleSeconds` (alerts header clock), the
future-header guard of `src/api/lines.js`, `gtfs.ownAgency` (regional
agencies left out by `update-stops`) and `NETWORK.attribution` (status line).

## Commands

```bash
npm ci
npm test               # node --test --test-timeout=60000, no network access
npm run lint           # eslint
npm run format         # prettier --write .
npm run format:check   # what CI checks
npm run update-stops   # regenerate gtfs/ from the static GTFS (network)
node scripts/mutants.mjs   # mutants of scripts/mutants.json: each must fail the suite
npx github:GladysAssistant/integration-store .   # store admission checks
```

Run `npm test`, `npm run lint` and `npm run format:check` before every commit:
CI (`.github/workflows/ci.yml`) runs the three. The CI minutes are counted:
batch the pushes (one push a day at most, unless asked otherwise).

## Layout

```
index.js                      builds the SDK object, starts src/app.js
src/app.js                    SDK wiring: handlers, lifecycle, status (tested on a fake Gladys)
src/network.js                the network: operator, feeds, clocks, lines, attribution
src/config.js                 defaults, type coercion, watch-list mini-syntax, request estimate
src/configLoader.js           getConfig() on `connected`, tried again until it answers
src/api/http.js               fetch with timeout, User-Agent, pause per source (/data), bounded bodies
src/api/stops.js              the stop table (gtfs/): code → stop_ids, search, nearby, route labels
src/api/gtfsRealtime.js       minimal GTFS-Realtime decoder (watched stops only; alerts)
src/api/board.js              the board of a stop: the feed completed with the timetable
src/api/realtime.js           operator feeds (key or open): reads, caches, dead feeds, errors
src/api/lines.js              line status from the service alerts (GTFS-RT or translated JSON)
src/api/bikes.js              bike share GBFS client, per-cycle cache, station search
src/api/transitous.js         Transitous: timetable of a stop code (30 min cache), descriptions
src/status.js                 the connection status line: what the user must do next
src/devices/index.js          device registry (typed + suggested + created) + manifest actions
src/devices/suggestions.js    the stops and bike stations closest to the house
src/devices/stop.js           one device per watched stop
src/devices/lineStatus.js     the line status device
src/devices/bikeStation.js    one device per watched bike station
src/devices/pollSchedule.js   drops the poll ticks inside the configured interval
src/devices/stateCache.js     drops the states that did not move since the last read
src/devices/publish.js        publishes only to the features the created device has
src/devices/readings.js       last reading per device, shared with the widgets
src/devices/refreshLoop.js    the container's own ticker over the created devices
src/devices/outage.js         reads failing in a row, for 3 min: unknown states, status line
src/scenes/triggers.js        scene events, computed between two polls of a device
src/scenes/actions.js         scene actions: a fresh read handed to the scene
src/widgets/index.js          dashboard widgets
scripts/update-stops.mjs      generates gtfs/ from the static GTFS (ZIP + CSV, no dependency)
gtfs/                         the stop table, shipped with the image
test/                         node:test suites; helpers: fake SDK, fetch stub, GTFS-RT encoder, fixtures
docs/en.md, docs/fr.md        user documentation (re-hosted by Gladys)
gladys-assistant-integration.json   the store manifest
```

Keep the separation: `index.js` holds no transit logic, `src/api/` only reads
the sources, `src/devices/` only turns a reading into features, `src/scenes/`
and `src/widgets/` only turn a blueprint's `read` into events, outputs and
cards.

## Data sources: what is known and how

- **Static GTFS**: `gtfs.adelaidemetro.com.au/v1/static/latest/google_transit.zip`
  (17.9 MB; `static/latest/version.txt` gives the feed version, 1727 on
  2026-12-10, valid 2026-12-04 to 2027-04-09). 9,118 stops: 8,998 with a
  5-digit `stop_code` different from the `stop_id` (code 16490 = stop_id
  6665), and 120 stations (`location_type` 1, no code) the table leaves out.
  Names are in mixed case ("Stop D North Tce - North side"). 13 agencies: the
  five "Adelaide Metro (…)" ones are kept, the regional coaches left out
  (7,654 codes, 532 routes once filtered).
- **Stops gone from the GTFS**: `update-stops` keeps every key in place. One whose
  stop_ids the GTFS has no more goes in `retired` of `gtfs/stops.json`: never
  proposed, still read, "Stop no longer served" while the real time has nothing for it
  (2026-12-31: 7,654 codes, 1 of them retired). Merely suspended stops, still in the GTFS, are not retired.
  `npm run update-stops -- <file.zip>` reads a local archive.
- **New stops** enter the table only when served for 14 days or more (`lastingStopIds`):
  the key of a temporary stop would stay for ever. On 2026-12-31 the 8 new ones were for
  New Year's Eve, until January 1st (four named "Stop Temp …").
- **Routes**: `route_id` equals the short name ("100", "H30", "GAW").
  Trains: BEL, GAW/GAWC/SALIS, OUTHA/OSBORN/PTDOCK, GRNG, SEAFRD/NOAR,
  FLNDRS; tram: GLNELG, BTANIC, FESTVL.
- **Real time**: `gtfs.adelaidemetro.com.au/v1/realtime/trip_updates`, keyless,
  `application/x-google-protobuf`, ~255 KB, "refreshed every 60 seconds"
  (API description `gtfsr-feed-v1-swagger-apigateway.yaml`, "BETA"). Header in
  true UTC. Same stop_ids, trip_ids and route_ids as the static GTFS
  (2026-12-10: 11,384 of 11,384 stop time updates matched); agencies 2, 3, 4,
  5, 8 only. VehiclePositions exists, unused.
- **Line status**: `.../v1/realtime/service_alerts`, "refreshed every 5
  minutes". Its header is the Adelaide wall clock written as UTC (+10:30 in
  summer): `NETWORK.realtime.alertsTimestamp` reads it back. It moved by 15
  minutes between reads: stale after 30. 73 alerts on 2026-12-10, all effect
  UNKNOWN_EFFECT (8), no severity, route-only informed entities, title in plain
  text ("Stop closure - …", "Detour - …"), body in HTML (read as text).
- **Accept**: the API gateway serves the protobuf only to an `Accept` whose
  first type is `application/x-google-protobuf` (or `*/*` alone); otherwise
  it answers base64 text as `application/json` (`NETWORK.realtime.accept`).
- **Headsigns**: destinations ("City", "Marion (continues to Glenelg)").
- **The decoder** (`src/api/gtfsRealtime.js`) is the sisters' one,
  cross-checked against `gtfs-realtime-bindings` 2.2.0. Re-run such a check
  if you touch the wire-format code.
- **Transitous**: ids are `au-sa-Adelaide-Metro_<stop_id>`, Adelaide real time
  included (`realTime: true`); trip ids carry a date before the prefix. Usage
  policy: open-source non-commercial, User-Agent with a contact, stay light —
  keep the caches.
- **Politeness** (`src/api/http.js`): every request names the integration;
  a 429, a 5xx or no answer pauses that source (origin + path) for 1 minute
  doubling to 6 hours, never shorter than `Retry-After` (capped at 6 h);
  pauses run on the monotonic clock and are saved in `/data/pauses.json`
  dated on the wall clock; bodies are read up to 8 MB (errors 64 KB).
- Requests in flight together that fail together are one failure
  (`failuresInARow`: only a request sent after the last failure adds to the
  count); a good answer already on its way keeps the pause and puts the count back
  to one.
- "Departure approaching" fires once per run, passage and threshold (`run`, `planned` of a
  departure), scheduled then tracked included; what fired survives an outage and a
  configuration change (`forgetSceneReading`), not a restart.
- A hole in the reads (`src/devices/outage.js`): an outage is 3 failures and 170 s; the thresholds
  not fired yet are forgotten after 5 min only. A line now unknown keeps its last known status
  (`lastKnownLines`), so its change is announced at the first good read. Gladys refusing the
  states (`PublishError`) is not an outage.

## The board of a stop (`src/api/board.js`)

What holds the two sources together (same code as `gladys-rome-transit`):

- **One bus, one departure.** `pairCalls` pairs each call of the feed with a call of the
  timetable: trip_id and day of service, then, for a trip_id the timetable does not have,
  the start time, the planned minute, the nearest one of the route within 10 minutes.
  `run` is the timetable's name of the bus, whichever source shows it, `planned` which of
  its calls: the scenes follow both.
- **A scheduled departure is hidden** when its run is cancelled, skips the stop, is
  followed past it, or was given here a time that is now over (`lastSeen`).
- **A stop the feed does not list** is judged by its planned time: before the first one
  listed, the vehicle has gone by, unless that one is the start of the trip (`notLeft`).
  The feed has no `delay`, so the time of the first one is the expected one: a bus late to
  leave would hide the next stops (2027-01-01). After the last one, the feed does not say
  yet: it gives about 30 minutes of a trip (median 26 on 2026-12-31, 166 trips of 310
  stopping short of their terminus), even once it is under way. Such a stop keeps its
  scheduled departure. `holesNotServed` is not set: a hole between two listed stops proves nothing.
- **A stop listed twice** by a trip, the later call with the earlier time: that time is
  wrong (`isOutOfOrder`; seen in Brisbane only), unless the two are one rank apart.
- **The last stop a trip lists** is its terminus only when its `stop_sequence` is 999
  (`terminusSequence`: every terminus has it, and only them), the timetable is known there
  and has no departure of the trip. Without that number, a bus 30 minutes late at the last
  stop listed (route 801, 2027-01-01) was taken for a loop back at its start, and hidden.
- **Regional coaches**: Transitous also gives the departures of LinkSA, Stateliner… at 114
  stops of the table. The feed never has them: left out (`NETWORK.ownDeparture`).
- **What is unknown is said** (`incomplete`, or an error with a `userMessage`), never "no
  departure": timetable down, run out, not covering today (`NETWORK.timetableLandmark`
  tells it from a quiet stop).
- **A feed down** (`timetableBackup`): the last good read stands in for 5 minutes, then the
  timetable alone shows and the board carries `realtimeDown`. Both missing: an error.
- **A wrong stop number, a removed stop, a stop Transitous does not have**
  (`DeparturesUnavailableError`) are no outage: the device says which. A removed stop reads
  the feed only, never Transitous.
- **A message that stays on screen** (a line in an outage) is the `lastingMessage` of the
  error, without the minutes the `userMessage` counts.

## The scenes "departure approaching"

Gladys compares an event only with the fields **stored in the scene**: a field added to a
trigger later matches every value in the scenes made before. So `departure_approaching`
never gets a new field that splits its events: it stays "tracked live", and the choice is on
`departure_approaching_tracking`. `test/approaching.test.js` checks both.

## Conventions

- ES modules, Node >= 22, no runtime dependency besides the SDK. Do not add
  one without a strong reason (the 256 MB sandbox is why the GTFS-RT decoder is
  hand-written).
- Prettier decides formatting; ESLint decides the rest.
- Comments explain **why**, in full sentences, in English.
- Every user-visible string in the manifest, actions and widgets is bilingual
  (`{ en, fr }`); text features follow the `language` setting.
- **External ids, feature keys, manifest keys are forever**: Gladys keys the
  devices, their history, the scenes and the dashboards on them. The line ids
  of `src/network.js` (`BEL`, `GAW`, `OUTHA`, `GRNG`, `SEAFRD`, `FLNDRS`,
  `TRAM`) are feature keys.
- **Features follow the core model.** Every feature has a numeric `min` and
  `max` (0/0 for text, `src/devices/featureRange.js`), `read_only` and
  `has_feedback`: Gladys answers HTTP 422 otherwise
  (`test/helpers/coreFeature.js` checks every device kind). Every device
  carries `poll_frequency` and `should_poll: true`: Gladys 5.3 polls them,
  and `src/devices/refreshLoop.js` covers the devices created before.
- **Created devices** are rebuilt from their params (`stop_code`, `routes`,
  `station_id`): never rename those params.
- **Versions belong to the Release workflow**: never edit `version` in
  `package.json` / the manifest, nor the `docker_image` tag, by hand.
- **Changelog**: every user-visible change adds a line under
  `## [Unreleased]` in `CHANGELOG.md`.
- **Never commit a personal stop**: use network landmarks in examples and
  tests (code 13294 = stop_id 3407, Stop D North Tce - North side, with the
  281 and the 288; 13298 = 3411, Stop W2 North Tce; 16490 = 6665, Adelaide
  Railway Station, with the trains; 17753 = 100655, Adelaide Railway Station
  Tram Stop, as the house).
- Tests never touch the network: `test/helpers/stubFetch.js` routes `fetch`.
  They do read the real `gtfs/` table: a regeneration that drops a landmark
  shows there.

## Roadmap ideas

- Vehicle positions (`gtfs.adelaidemetro.com.au/v1/realtime/vehicle_positions`), if
  a "where is my bus" feature is wanted.
- Port the guards of `src/api/http.js` and `src/configLoader.js` to the
  sister repositories.
- Ask the Transitous team for an explicit OK before the integration gets many
  users (their policy asks to be contacted for heavy use).
- Screenshots in the user documentation.
