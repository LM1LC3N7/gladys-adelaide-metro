// -----------------------------------------------------------------------------
// Payloads shared by the suites. The Transitous ones follow
// api.transitous.org (trimmed to the fields the integration reads); the
// alerts are GTFS-Realtime, encoded by the test encoder.
//
// Stops are network landmarks of the stop table (gtfs/stops.json). The stop
// code of the sign (five digits) is NOT the GTFS stop_id the feeds use:
//   code 13294 = stop_id 3407    Stop D North Tce - North side   (281, 288…)
//   code 13298 = stop_id 3411    Stop W2 North Tce - South side  (613…)
//   code 13297 = stop_id 3410    Stop W1 North Tce - South side
//   code 16490 = stop_id 6665    Adelaide Railway Station        (GAW, BEL, SEAFRD…)
//   code 17753 = stop_id 100655  Adelaide Railway Station Tram Stop (GLNELG, BTANIC)
// The stations (location_type 1) have no stop_code: not in the table.
// Route ids are the short names riders read ("281", "GAW"). The lines of the
// lines device are the train lines BEL, GAW, OUTHA, GRNG, SEAFRD, FLNDRS and
// the TRAM.
// -----------------------------------------------------------------------------

import { NETWORK } from '../../src/network.js';
import { encodeFeed } from './gtfsRealtimeEncoder.js';

// --- Service alerts ------------------------------------------------------------

/** The route_id of a line of NETWORK.lines. */
export const routeOf = (lineId) => NETWORK.lines.find((line) => line.id === lineId).routeIds[0];

/** An alert about a whole route (route_id only, the way Adelaide writes them). */
export function lineAlert(
  lineId,
  text = 'Gawler line: buses replace trains between Salisbury and Gawler Central.',
  extra = {},
) {
  return {
    effect: 1, // NO_SERVICE
    severity: 3,
    informedEntities: [{ agencyId: '1', routeId: routeOf(lineId) }],
    headerText: [{ text, language: 'en' }],
    ...extra,
  };
}

/**
 * An alerts feed, encoded. Dated now by default: a feed older than 10 minutes
 * makes every line unknown (src/api/lines.js).
 */
export function alertsFeed(alerts = [], timestamp = Math.floor(Date.now() / 1000)) {
  return encodeFeed({
    timestamp,
    entities: alerts.map((alert, index) => ({ id: `alert-${index}`, alert })),
  });
}

// --- Transitous ---------------------------------------------------------------

/**
 * /v5/stoptimes for one stop: departures `minutes` from `now` (ms). The
 * default route is the 281, leaving from Stop D North Tce - North side.
 */
export function stopTimesPayload(now, entries) {
  const iso = (ms) => new Date(ms).toISOString();
  const prefix = NETWORK.transitousPrefix;
  return {
    stopTimes: entries.map(
      (
        {
          minutes,
          routeId = '281',
          shortName = '281',
          headsign = 'Downtown',
          stopId = '3407',
          delayMinutes = 0,
          cancelled = false,
          realTime = false,
          pickupType = 'NORMAL',
          tripId,
          agencyName,
          date = '20261011',
          startTime = '04:31',
        },
        index,
      ) => ({
        place: {
          name: 'Stop D North Tce - North side',
          stopId: `${prefix}${stopId}`,
          departure: iso(now + (minutes + delayMinutes) * 60_000),
          scheduledDeparture: iso(now + minutes * 60_000),
          pickupType,
        },
        realTime,
        headsign,
        tripId: `${date}_${startTime}_${prefix}${tripId ?? `T${index}`}`,
        routeId: `${prefix}${routeId}`,
        routeShortName: shortName,
        agencyName,
        cancelled,
        tripCancelled: false,
      }),
    ),
  };
}
