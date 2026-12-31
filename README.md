# Adelaide Transit for Gladys

External integration for [Gladys Assistant](https://gladysassistant.com) that
brings the public transport of Adelaide (South Australia) into your smart
home, from the open data of the Government of South Australia:

- **next bus, train and tram departures** for every stop, in real time, completed with
  the timetable;
- **status of the six train lines and of the tram** (Belair, Gawler, Outer
  Harbor, Grange, Seaford, Flinders, Tram), from the open service alerts.

**Nothing to configure, no key, no account:** the integration reads the
location of the house from Gladys and offers the closest stops in the
Discover tab, named the way people know them ("Adelaide – Stop D North Tce -
North side (281 → Paradise)").

**Unofficial**: not affiliated with, nor endorsed by, Adelaide Metro or the
Government of South Australia. Adelaide Metro and its logo are or may be trademarks of
the Government of South Australia; no logo is used, and the brand names
nothing the integration shows (store entry, devices, widgets, messages): it
only names the source of the data.

**Data**: Adelaide Metro, Department for Infrastructure and Transport,
Government of South Australia, licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
([data.sa.gov.au](https://data.sa.gov.au/data/dataset/https-gtfs-adelaidemetro-com-au)).

User documentation: [français](docs/fr.md) · [English](docs/en.md).

## What you get in Gladys

| Kind                  | Content                                                                                                     |
| --------------------- | ----------------------------------------------------------------------------------------------------------- |
| Devices               | one per stop (minutes to wait, route, summary), one for the trains and the tram (status + message per line) |
| Dashboard widgets     | departures board, train and tram status                                                                     |
| Scene triggers        | departure approaching (1–15 min), tracked live or also scheduled, line disrupted / restored / notice        |
| Scene actions         | read the next departures of a stop, read the status of a line                                               |
| Configuration buttons | find a stop by name                                                                                         |

Requires Gladys **5.3.0** or later.

## How it works

- **The stop table** (`gtfs/stops.json`, `gtfs/routes.json`) is generated
  from the static GTFS (`gtfs.adelaidemetro.com.au/v1/static/latest/google_transit.zip`)
  by `npm run update-stops` and ships with the image. It answers the stop
  search and the "near my home" suggestions without any request. A stop is
  known by the 5-digit number of its sign (`stop_code`), which is not the
  `stop_id` of the feeds: the table maps one to the other. The regional coaches
  of the archive (Stateliner, LinkSA, SeaLink…), which the real-time feed does
  not cover, are left out.
- **Departures**: the GTFS-Realtime trip updates
  (`gtfs.adelaidemetro.com.au/v1/realtime/trip_updates`, open, no key), read
  once a minute for every watched stop at once (never under 60 s: the feed is
  rebuilt every 60 s).
- **Train and tram status**: the GTFS-Realtime service alerts
  (`gtfs.adelaidemetro.com.au/v1/realtime/service_alerts`), every 5 minutes
  (rebuilt every 5 minutes). Their header writes the Adelaide wall clock as if
  it were UTC: a header more than an hour ahead is read back by the Adelaide
  offset; still ahead after that, or older than 30 minutes, every line is
  unknown. The alert bodies are HTML, read as text.
- **Timetable, directions and stop descriptions**: [Transitous](https://transitous.org/sources/):
  the timetable of a stop is asked for once every half hour and completes the real time
  (`src/api/board.js`), which only announces about 30 minutes of each trip.
- **Politeness**: a User-Agent naming the integration, one read of each feed
  per interval whatever the number of stops, bodies bounded (8 MB), and a
  pause per source after a 429, a 5xx or no answer (1 minute doubling up to
  6 hours, `Retry-After` kept), saved in `/data/pauses.json`.

## Development

```bash
npm install
npm test               # node --test, no network access
npm run lint           # ESLint
npm run format:check   # Prettier, as the CI runs it
npm run update-stops   # regenerate gtfs/ from the static GTFS
node scripts/mutants.mjs   # the mutants of scripts/mutants.json, each must fail a test
npx github:GladysAssistant/integration-store .   # store admission checks
```

The project follows the official
[integration template](https://github.com/GladysAssistant/integration-template-js):
Node 22+, ES modules, the Gladys SDK as the only runtime dependency, a Docker
image published to GHCR by the Release workflow. It shares its code with
[gladys-mississauga-transit](https://github.com/LM1LC3N7/gladys-mississauga-transit),
[gladys-york-region-transit](https://github.com/LM1LC3N7/gladys-york-region-transit),
[gladys-stm](https://github.com/LM1LC3N7/gladys-stm) and the other networks of
the family: the network lives in `src/network.js`. See [CLAUDE.md](CLAUDE.md)
for the architecture and the conventions.

### Publishing a version

1. In GitHub: **Actions → Release → Run workflow**. It bumps the version
   everywhere, rolls the changelog, tags, builds the multi-arch image
   (`linux/amd64`, `linux/arm64`) and creates the GitHub Release.
2. The first time only: make the GHCR package **public**
   (`github.com/LM1LC3N7/gladys-adelaide-metro/pkgs/container/gladys-adelaide-metro`
   → Package settings → Change visibility). The store refuses an image it
   cannot pull.
3. Add the topic `gladys-assistant-integration` to the repository: the store
   indexer picks the integration up within the hour.

## Data and licences

- Stop list, real time and alerts: Adelaide Metro, Department for
  Infrastructure and Transport, Government of South Australia, published on
  [data.sa.gov.au](https://data.sa.gov.au/data/dataset/https-gtfs-adelaidemetro-com-au)
  under the Creative Commons Attribution 4.0 licence
  (https://creativecommons.org/licenses/by/4.0/). Changes made: the stop list
  keeps the numbers, names and positions of the stops only and leaves out the
  stops served only by the regional coaches; alert bodies are converted from
  HTML to text. Provided "as is", without warranty; no endorsement implied.
- Adelaide Metro and its logo are or may be trademarks of the Government of South
  Australia; this integration is unofficial, not affiliated with nor endorsed
  by it.
- Timetable, directions and stop descriptions: [Transitous](https://transitous.org/sources/)
  (free community service; the integration sends a User-Agent naming it, asks for the
  timetable of a stop every half hour, and caches every description for a day).
- Code: Apache License 2.0. Parts of `src/devices/` are adapted from
  [prohand/gladys-transport-commun-lyonnais](https://github.com/prohand/gladys-transport-commun-lyonnais)
  (Apache-2.0), see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
