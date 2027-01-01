// -----------------------------------------------------------------------------
// The transit network this integration serves: the Adelaide Metro network of
// South Australia (buses, trains, trams), as published in open data by the
// Government of South Australia under CC BY 4.0.
//
// Everything that names the operator, its feeds or its lines lives here, so
// the rest of the code reads "the network", "the bike share", "the lines" —
// and the sister integrations (MiWay, TransLink, OC Transpo, TTC, Calgary
// Transit, ETS Edmonton, YRT…) differ from this one by this file, their gtfs/
// folder and their texts, not by their logic.
//
// The brand of the operator is never a name the integration shows (store
// name, device prefix, messages): it is only written in the attribution of the
// data and in the trademark notice of the docs.
// -----------------------------------------------------------------------------

/** The open GTFS and GTFS-Realtime server: no key, no account. */
const FEEDS = 'https://gtfs.adelaidemetro.com.au/v1';

/** The time zone the alerts feed writes its header clock in (see `alertsTimestamp`). */
export const TIME_ZONE = 'Australia/Adelaide';

/** Words of the stop names that stay in capitals once tidied. */
const ACRONYMS = new Set(['SA', 'UNISA', 'RAH', 'TAFE', 'II', 'III']);

/**
 * A name of the feed written in capitals, as riders read it on the signs. A
 * name already in mixed case (every Adelaide stop name, 2026-12) is kept.
 * @param {string} text
 */
export function tidyName(text) {
  const value = String(text ?? '').trim();
  if (/[a-z]/.test(value)) return value;
  return value
    .toLowerCase()
    .replace(/(^|[\s/(&-])(\p{L})/gu, (_, before, letter) => before + letter.toUpperCase())
    .replace(/\b\p{L}+\b/gu, (word) =>
      ACRONYMS.has(word.toUpperCase()) ? word.toUpperCase() : word,
    );
}

const ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  hellip: '…',
};

/**
 * The character of an HTML entity, named or numeric (`&#8217;`, `&#x2019;`);
 * an unknown one is kept as written.
 * @param {string} entity
 * @param {string} name
 */
function readEntity(entity, name) {
  const numeric = /^#(x[0-9a-f]+|\d+)$/i.exec(name);
  if (numeric) {
    const code =
      numeric[1][0].toLowerCase() === 'x' ? parseInt(numeric[1].slice(1), 16) : Number(numeric[1]);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
  }
  return ENTITIES[name.toLowerCase()] ?? entity;
}

/** The longest alert body read: the rest is cut before the regexes run. */
const MAX_ALERT_HTML = 20_000;

/**
 * The plain text of an alert body written in HTML (the Adelaide descriptions
 * are `<div id="component_…"><p>…</p></div>`): tags dropped, entities read,
 * blank runs folded. Same rule as gladys-calgary-transit.
 * @param {string} html
 * @returns {string}
 */
export function htmlToText(html) {
  return String(html ?? '')
    .slice(0, MAX_ALERT_HTML)
    .replace(/<\/?(p|li|ul|div|br)\b[^<>]*>/gi, ' ')
    .replace(/<[^<>]*>/g, '')
    .replace(/&(#?\w+);/g, readEntity)
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * The offset of a time zone from UTC, in seconds, at an instant.
 * @param {string} timeZone
 * @param {number} epochSeconds
 * @returns {number | null} null when the runtime cannot tell
 */
export function zoneOffsetSeconds(timeZone, epochSeconds) {
  try {
    const name = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' })
      .formatToParts(new Date(epochSeconds * 1000))
      .find((part) => part.type === 'timeZoneName')?.value;
    if (name === 'GMT') return 0;
    const match = /^GMT([+-])(\d{2}):(\d{2})$/.exec(name ?? '');
    if (!match) return null;
    const seconds = Number(match[2]) * 3600 + Number(match[3]) * 60;
    return match[1] === '-' ? -seconds : seconds;
  } catch {
    return null;
  }
}

/**
 * A header clock that reads more than an hour ahead of now is taken for the
 * Adelaide wall clock written as UTC.
 */
const LOCAL_AS_UTC_MIN_AHEAD = 60 * 60;

/** The prefix of the operator's agencies in agency.txt: "Adelaide Metro (Torrens Transit)". */
const OWN_AGENCY = /^Adelaide Metro\b/;

export const NETWORK = {
  /**
   * How the messages name the source of the data: the open feed, not the
   * operator's brand ("Adelaide GTFS did not answer well lately…").
   */
  operator: 'Adelaide GTFS',
  /** The device names start with it: "Adelaide – Adelaide Railway Station". */
  stopPrefix: 'Adelaide – ',
  /** The language of the texts when the user did not choose one. */
  defaultLanguage: 'en',
  /** Adelaide stop numbers (the "stop_code" of the signs) all have five digits: no padding. */
  stopCodeDigits: null,

  /**
   * The static GTFS the stop table (gtfs/stops.json, gtfs/routes.json) is
   * generated from, by `npm run update-stops`, published under CC BY 4.0
   * (data.sa.gov.au, dataset "https-gtfs-adelaidemetro-com-au").
   */
  gtfs: {
    url: `${FEEDS}/static/latest/google_transit.zip`,
    // The licence the redistributed stop table stays under; written into gtfs/*.json.
    termsUrl: 'https://creativecommons.org/licenses/by/4.0/',
    // The names are already in mixed case ("Stop D North Tce - North side").
    stopName: (row) => tidyName(row.stop_name),
    keepStop: () => true,
    /**
     * The archive also carries the regional coaches of South Australia
     * (Stateliner, LinkSA, SeaLink…), which the real-time feed never names: a
     * stop served only by them is left out of the table. A stop also served by
     * an Adelaide Metro route stays.
     * @param {Record<string, string>} agency a row of agency.txt
     */
    ownAgency: (agency) => OWN_AGENCY.test(agency.agency_name ?? ''),
    // Every Adelaide Metro route is in the TripUpdates.
    scheduleOnlyRoutes: [],
    // The short names are what riders read ("100", "H30", "GAW").
    routeLabel: () => null,
  },

  /** Transitous ids are the GTFS ids behind this prefix: `au-sa-Adelaide-Metro_6665`. */
  transitousPrefix: 'au-sa-Adelaide-Metro_',

  /**
   * Whether a departure of Transitous is one of Adelaide Metro: the regional coaches
   * (LinkSA, Stateliner…) also call at 114 stops of the table, and the real-time feed
   * never names them (`gtfs.ownAgency`).
   * @param {{ agencyName?: string }} entry
   */
  ownDeparture: ({ agencyName }) => !agencyName || OWN_AGENCY.test(agencyName),

  /**
   * The stop whose timetable tells that Transitous covers today, when a quieter one says
   * nothing (src/api/transitous.js): Stop S1 Grenfell St - South side, never more than
   * 4 h 25 without a departure in the whole GTFS (2026-12-24 to 2027-04-09).
   */
  timetableLandmark: '13333',

  /**
   * The Adelaide real time, open: no key, no account. The TripUpdates
   * ("stop predictions are refreshed every 60 seconds") cover the buses,
   * trains and trams of the network with the stop_ids, trip_ids and route_ids
   * of the static GTFS; the service alerts are "refreshed every 5 minutes"
   * (the header moved every 15 minutes on 2026-12-10).
   */
  realtime: {
    keyless: true,
    keyLabel: null,
    portal: 'https://gtfs.adelaidemetro.com.au/',
    tripUpdatesUrl: `${FEEDS}/realtime/trip_updates`,
    alertsUrl: `${FEEDS}/realtime/service_alerts`,
    /**
     * The media type asked for. The Adelaide API gateway answers the
     * protobuf itself only when `application/x-google-protobuf` (or `*\/*`
     * alone) comes first; to `application/x-protobuf, …` or
     * `application/octet-stream` it answers the same bytes base64-encoded as
     * `application/json` (checked 2026-12-10), which no decoder reads.
     */
    accept: 'application/x-google-protobuf, */*;q=0.8',
    /** The TripUpdates are rebuilt every 60 s: never read faster. */
    rebuildMs: 60_000,
    /**
     * Without the TripUpdates (down, frozen), the timetable alone gives the departures,
     * all "~", and says so (src/api/board.js). The feed lists each trip about half an
     * hour ahead, not to its terminus (166 trips of 310 on 2026-12-31): a stop further on
     * keeps its scheduled departure.
     */
    timetableBackup: true,
    /**
     * The `stop_sequence` of every terminus (GTFS of 2027-01-01: 45,396 trips of 45,397, no
     * other stop has it). The feed stops short of it, and gives no `delay`.
     */
    terminusSequence: 999,
    /** The service alerts are rebuilt every 5 minutes: never read faster. */
    alertsRebuildMs: 5 * 60_000,
    /**
     * An alerts header older than this says nothing about now. The header of
     * the Adelaide alerts moved by 15 minutes (13:00:39 then 13:15:40 local
     * on 2026-12-10): twice that.
     */
    alertsStaleSeconds: 30 * 60,
    /**
     * The request of one feed: nothing to add.
     * @param {string} url
     */
    authorize: (url) => ({ url, headers: {} }),
    /**
     * The header clock of the alerts feed, in UTC seconds. The Adelaide feed
     * writes its local wall clock as if it were UTC (2026-12-10: header
     * 13:15:40 "UTC" read at 02:46:02 UTC, 13:16:02 in Adelaide), while its
     * TripUpdates header and every active period are true UTC. A header more
     * than an hour ahead is shifted back by the Adelaide offset of the instant
     * it was written; anything else is kept, so a fixed feed needs no change
     * here. Around a daylight saving change, the offset of now is not the one
     * of a header written a few minutes before: of the offsets Adelaide had in
     * the two hours around now, only those coherent with the instant they
     * imply are kept (the offset in force when that instant came). Two may
     * remain (the repeated hour of the return to winter time): the oldest
     * instant is taken, so a stale header is never made younger (2026-10-04
     * 03:00: a header written at 01:55 +9:30, read at 03:05 +10:30, is 10
     * minutes old, not 70; written at 03:10 +10:30, read at 04:30, it is 80
     * minutes old, not 20).
     * @param {number} timestamp
     * @param {number} nowSeconds
     */
    alertsTimestamp: (timestamp, nowSeconds) => {
      if (timestamp - nowSeconds <= LOCAL_AS_UTC_MIN_AHEAD) return timestamp;
      const offsets = [-7200, 0, 7200]
        .map((shift) => zoneOffsetSeconds(TIME_ZONE, nowSeconds + shift))
        .filter((offset) => offset !== null);
      if (offsets.length === 0) return timestamp;
      const coherent = [...new Set(offsets)].filter(
        (offset) => zoneOffsetSeconds(TIME_ZONE, timestamp - offset) === offset,
      );
      if (coherent.length === 0) return timestamp;
      const best = Math.max(...coherent);
      return timestamp - best;
    },
    /**
     * The Adelaide alerts carry their title in plain text and their body in
     * HTML: the body is read as text (it is the message when the title is
     * empty).
     * @param {{ timestamp: number, alerts: object[] }} feed
     */
    tidyAlerts: (feed) => ({
      ...feed,
      alerts: feed.alerts.map((alert) => ({
        ...alert,
        descriptionText: (alert.descriptionText ?? []).map((entry) => ({
          ...entry,
          text: htmlToText(entry?.text),
        })),
      })),
    }),
  },

  /**
   * The train lines and the tram whose alerts make the "lines" device.
   * `routeIds` are the GTFS route_id values (a line has a route per
   * terminus: GAW, GAWC and SALIS are the Gawler line). The `id` keys are
   * forever: Gladys keys the features, the history and the scenes on them.
   */
  lines: [
    { id: 'BEL', routeIds: ['BEL'], name: { en: 'Belair line', fr: 'Ligne de Belair' } },
    {
      id: 'GAW',
      routeIds: ['GAW', 'GAWC', 'SALIS'],
      name: { en: 'Gawler line', fr: 'Ligne de Gawler' },
    },
    {
      id: 'OUTHA',
      routeIds: ['OUTHA', 'OSBORN', 'PTDOCK'],
      name: { en: 'Outer Harbor line', fr: 'Ligne d’Outer Harbor' },
    },
    { id: 'GRNG', routeIds: ['GRNG'], name: { en: 'Grange line', fr: 'Ligne de Grange' } },
    {
      id: 'SEAFRD',
      routeIds: ['SEAFRD', 'NOAR'],
      name: { en: 'Seaford line', fr: 'Ligne de Seaford' },
    },
    { id: 'FLNDRS', routeIds: ['FLNDRS'], name: { en: 'Flinders line', fr: 'Ligne de Flinders' } },
    {
      id: 'TRAM',
      routeIds: ['GLNELG', 'BTANIC', 'FESTVL'],
      name: { en: 'Tram', fr: 'Tramway' },
    },
  ],
  /** "Trains and trams" in the device and widget names. */
  linesName: { en: 'Trains and trams', fr: 'Trains et tramway' },

  /**
   * The attribution the CC BY 4.0 licence asks for, said in the status line
   * once the devices publish (the docs carry the full notice).
   */
  attribution: {
    en: 'Data: Adelaide Metro, Government of South Australia, CC BY 4.0.',
    fr: 'Données : Adelaide Metro, gouvernement d’Australie-Méridionale, CC BY 4.0.',
  },

  /** No docked bike share in the feeds. */
  bike: null,

  /** The search example of the "Find a stop" answers: a network landmark. */
  examples: { search: 'Adelaide Railway Station' },
};
