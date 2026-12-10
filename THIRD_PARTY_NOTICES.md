# Third-party notices

Adelaide Transit for Gladys (gladys-adelaide-metro)
Copyright 2026 the gladys-adelaide-metro contributors, Apache License 2.0
(see LICENSE).

## Code

This product includes software adapted from:

- gladys-transport-commun-lyonnais
  (https://github.com/prohand/gladys-transport-commun-lyonnais), licensed
  under the Apache License 2.0: src/devices/pollSchedule.js, stateCache.js,
  readings.js, featureRange.js, publish.js, refreshLoop.js, and the
  structure of index.js, src/devices/index.js, src/scenes/ and src/widgets/.
- integration-template-js
  (https://github.com/GladysAssistant/integration-template-js), licensed
  under the Apache License 2.0: the GitHub workflows, the release script, the
  Dockerfile and the lint configuration.
- gladys-mississauga-transit
  (https://github.com/LM1LC3N7/gladys-mississauga-transit), gladys-calgary-transit
  (the HTML-to-text reading of the alert bodies), gladys-stm and their sister
  integrations, licensed under the Apache License 2.0: the rest of the code.

The only runtime dependency, @gladysassistant/integration-sdk, is licensed
under the Apache License 2.0.

## Data

This product includes data derived from the Adelaide Metro static GTFS
(gtfs/stops.json, gtfs/routes.json).

Source: Adelaide Metro, Department for Infrastructure and Transport,
Government of South Australia — General Transit Feed and GTFS-Realtime feeds
(https://gtfs.adelaidemetro.com.au/), published on data.sa.gov.au
(https://data.sa.gov.au/data/dataset/https-gtfs-adelaidemetro-com-au).

Licence: Creative Commons Attribution 4.0 International (CC BY 4.0),
https://creativecommons.org/licenses/by/4.0/

Changes made: the stop table keeps the stop code, name, position and GTFS
stop_ids of each stop, and the short name of each route; the stops served only
by the regional coach operators of the archive (Stateliner, LinkSA, SeaLink,
and the other agencies whose name does not start with "Adelaide Metro") and
their routes are left out. At run time, alert bodies are converted from HTML
to plain text. The data are provided "as is", without warranty. Their use here
does not imply that Adelaide Metro or the Government of South Australia
participates in, sponsors, approves or endorses this software.

Data sources read at run time (not distributed with this software):

- GTFS-Realtime trip updates and service alerts
  (https://gtfs.adelaidemetro.com.au/v1/realtime/trip_updates,
  https://gtfs.adelaidemetro.com.au/v1/realtime/service_alerts), under the
  same licence;
- Transitous (https://transitous.org/sources/), community routing service
  built on the same timetables and OpenStreetMap (© OpenStreetMap
  contributors, ODbL).

## Trademarks

Adelaide Metro and its logo are or may be trademarks of the Government of South
Australia; this integration is unofficial, not affiliated with nor endorsed by
it. No logo is used, and the brand names nothing the integration shows.
