// -----------------------------------------------------------------------------
// The operator's real-time client: departures, the shared feed cache, the
// stop table mapping, the refusals.
// -----------------------------------------------------------------------------

import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeConfig } from '../src/config.js';
import {
  clearRealtimeCache,
  fetchFeed,
  getTripUpdates,
  realtimeErrorFor,
  RealtimeApiError,
  redact,
  setPolledStops,
  STALE_FEED_MAX_MS,
  FEED_REBUILD_MS,
  DEAD_FEED_SECONDS,
} from '../src/api/realtime.js';
import {
  clearPollSchedule,
  dueForRead,
  readFailed,
  readFloorMs,
} from '../src/devices/pollSchedule.js';
import { GtfsRealtimeDecodeError } from '../src/api/gtfsRealtime.js';
import { NETWORK } from '../src/network.js';
import { encodeFeed } from './helpers/gtfsRealtimeEncoder.js';
import { boardOf, clearBoardMemory, fetchBoard } from '../src/api/board.js';
import { stopTimesPayload } from './helpers/fixtures.js';
import { clearPauses } from '../src/api/http.js';
import { clearTransitousCache } from '../src/api/transitous.js';
import { restoreFetch, stubFetch } from './helpers/stubFetch.js';

const NOW_MS = 1_760_100_000_000;
const NOW = NOW_MS / 1000;
const FEED = new URL(NETWORK.realtime.tripUpdatesUrl).pathname;

// Code 13294 (stop_id 3407) is Stop D North Tce - North side, served by the 281
// and the 288; code 13298 (stop_id 3411) is Stop W2 North Tce - South side,
// served by the 613. No key: the feeds are open.
const config = normalizeConfig({ stops: '13294, 13294@288, 13298' });

/** The departures the feed alone tells, without a timetable. */
const NO_TIMETABLE = { departures: [], until: -Infinity };
const trackedOf = (read, stop, now) => boardOf(read, NO_TIMETABLE, stop, now).departures;
const fetchDepartures = async (settings, stop, { now, mono }) =>
  trackedOf(await fetchFeed(settings, stop, { now, mono }), stop, Math.floor(now / 1000));

function feed(timestamp = NOW) {
  return encodeFeed({
    timestamp,
    entities: [
      {
        tripUpdate: {
          trip: { tripId: 'late', routeId: '281' },
          stopTimeUpdates: [{ stopId: '3407', departure: { time: NOW + 600, delay: 400 } }],
        },
      },
      {
        tripUpdate: {
          trip: { tripId: 'soon', routeId: '288' },
          stopTimeUpdates: [
            { stopId: '3407', arrival: { time: NOW + 125 } },
            { stopId: '99999', arrival: { time: NOW + 300 } },
          ],
        },
      },
      {
        tripUpdate: {
          trip: { tripId: 'nine', routeId: '613' },
          stopTimeUpdates: [{ stopId: '3411', arrival: { time: NOW + 60 } }],
        },
      },
      {
        tripUpdate: {
          trip: { tripId: 'cancelled', routeId: '281', scheduleRelationship: 3 },
          stopTimeUpdates: [{ stopId: '3407', arrival: { time: NOW + 200 } }],
        },
      },
      {
        tripUpdate: {
          trip: { tripId: 'skips', routeId: '281' },
          stopTimeUpdates: [
            { stopId: '3407', scheduleRelationship: 1, arrival: { time: NOW + 90 } },
          ],
        },
      },
      {
        tripUpdate: {
          trip: { tripId: 'gone', routeId: '281' },
          stopTimeUpdates: [{ stopId: '3407', arrival: { time: NOW - 120 } }],
        },
      },
    ],
  });
}

beforeEach(() => {
  clearRealtimeCache();
  clearTransitousCache();
  clearBoardMemory();
});
afterEach(() => restoreFetch());

test('departures are mapped from stop codes, named, sorted and filtered', async () => {
  stubFetch({ [FEED]: feed() });
  const [stop, stopRoute411, other] = config.watched.stops;

  const board = await fetchDepartures(config, stop, { now: NOW_MS, mono: NOW_MS });
  assert.deepEqual(
    board.map((departure) => [departure.tripId, departure.route, departure.minutes]),
    [
      ['soon', '288', 2],
      ['late', '281', 10],
    ],
  );
  assert.equal(board[1].delaySeconds, 400);
  assert.equal(board[0].realtime, true);

  // The route filter keeps the 2 and drops the 17 calling at the same stop.
  const filtered = await fetchDepartures(config, stopRoute411, { now: NOW_MS, mono: NOW_MS });
  assert.deepEqual(
    filtered.map((departure) => departure.tripId),
    ['soon'],
  );

  // The route label drops the zeros of the route_id.
  const nine = await fetchDepartures(config, other, { now: NOW_MS, mono: NOW_MS });
  assert.deepEqual(
    nine.map((departure) => [departure.route, departure.minutes]),
    [['613', 1]],
  );
});

test('one read of the open feed serves every stop', async () => {
  const calls = stubFetch({ [FEED]: feed() });
  for (const stop of config.watched.stops) {
    await fetchDepartures(config, stop, { now: NOW_MS, mono: NOW_MS });
  }
  await fetchDepartures(config, config.watched.stops[0], {
    now: NOW_MS + 30_000,
    mono: NOW_MS + 30_000,
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, NETWORK.realtime.tripUpdatesUrl);
  assert.match(calls[0].headers['User-Agent'], /^gladys-adelaide-metro\//);
  // The Adelaide gateway answers base64 JSON unless its own type comes first.
  assert.match(calls[0].headers.Accept, /^application\/x-google-protobuf,/);

  // A new interval reads again; so does a forced fresh read.
  await fetchDepartures(config, config.watched.stops[0], {
    now: NOW_MS + 60_000,
    mono: NOW_MS + 60_000,
  });
  await getTripUpdates(config, { now: NOW_MS + 61_000, mono: NOW_MS + 61_000, fresh: true });
  assert.equal(calls.length, 3);
});

test('a stop the configuration does not list (a suggestion) is decoded too', async () => {
  stubFetch({ [FEED]: feed() });
  const typedNothing = normalizeConfig();
  const suggested = { id: '13294', routes: [], name: null };
  setPolledStops([suggested]);
  const board = await fetchDepartures(typedNothing, suggested, { now: NOW_MS, mono: NOW_MS });
  assert.equal(board.length, 2);
});

test('a departure just past its time stays on the board for a few seconds', () => {
  const board = trackedOf(
    {
      runs: [],
      stopTimes: [
        {
          stopId: '3407',
          routeId: '281',
          tripScheduleRelationship: 0,
          scheduleRelationship: 0,
          arrival: { time: NOW - 20 },
        },
      ],
    },
    { id: '13294', routes: [] },
    NOW,
  );
  assert.equal(board[0].minutes, 0);
});

test('a feed served cut short or empty: the last good read stands in a while', async () => {
  const whole = feed();
  let served = whole;
  stubFetch({ [FEED]: () => served });
  const [stop] = config.watched.stops;
  assert.equal((await fetchDepartures(config, stop, { now: NOW_MS, mono: NOW_MS })).length, 2);

  // The portal serves the file cut short, then empty, while rewriting it.
  served = { status: 200, body: whole.subarray(0, 40) };
  assert.equal(
    (await fetchDepartures(config, stop, { now: NOW_MS + 60_000, mono: NOW_MS + 60_000 })).length,
    2,
  );
  served = new Uint8Array(0);
  assert.equal(
    (await fetchDepartures(config, stop, { now: NOW_MS + 120_000, mono: NOW_MS + 120_000 })).length,
    2,
  );

  // Too old to stand in: the failure shows.
  await assert.rejects(
    fetchDepartures(config, stop, {
      now: NOW_MS + STALE_FEED_MAX_MS + 1000,
      mono: NOW_MS + STALE_FEED_MAX_MS + 1000,
    }),
    GtfsRealtimeDecodeError,
  );
  // Without a good read before, it shows at once.
  clearRealtimeCache();
  await assert.rejects(
    fetchDepartures(config, stop, { now: NOW_MS, mono: NOW_MS }),
    GtfsRealtimeDecodeError,
  );
});

test('an open feed failing is not about a key', async () => {
  stubFetch({ [FEED]: { status: 403, body: 'Forbidden: key' } });
  await assert.rejects(
    fetchDepartures(config, config.watched.stops[0], { now: NOW_MS, mono: NOW_MS }),
    (err) => {
      assert.equal(err.status, 403);
      assert.equal(err.userMessage, undefined);
      return true;
    },
  );
  assert.equal(realtimeErrorFor(503, 'Service Unavailable', 'x').userMessage, undefined);
});

test('a network error is reported, and a key would be redacted', async () => {
  globalThis.fetch = async (url, options) => {
    throw new Error(`connect ECONNREFUSED ${url} ${JSON.stringify(options.headers)}`);
  };
  await assert.rejects(
    fetchDepartures(config, config.watched.stops[0], { now: NOW_MS, mono: NOW_MS }),
    (err) => err instanceof RealtimeApiError && /unreachable/.test(err.message),
  );
  assert.equal(redact('a k3y b k3y', 'k3y'), 'a *** b ***');
  assert.equal(redact('text', ''), 'text');
});

test('a trip on a detour, listed twice, is one departure with its route', async () => {
  stubFetch({
    [FEED]: encodeFeed({
      timestamp: NOW,
      entities: [
        {
          // The detour first: named by the trip it modifies, without a route.
          tripUpdate: {
            trip: { affectedTripId: 'T9' },
            stopTimeUpdates: [{ stopId: '3407', arrival: { time: NOW + 300 } }],
          },
        },
        {
          tripUpdate: {
            trip: { tripId: 'T9', routeId: '281' },
            stopTimeUpdates: [{ stopId: '3407', arrival: { time: NOW + 300 } }],
          },
        },
      ],
    }),
  });
  const board = await fetchDepartures(config, config.watched.stops[0], {
    now: NOW_MS,
    mono: NOW_MS,
  });
  assert.deepEqual(
    board.map((departure) => [departure.tripId, departure.route]),
    [['T9', '281']],
  );
});

test('a wall clock set back an hour neither keeps the feed fresh nor reads it early', async () => {
  const calls = stubFetch({ [FEED]: feed() });
  const stop = config.watched.stops[0];
  await fetchDepartures(config, stop, { now: NOW_MS, mono: 1_000 });
  // An hour back on the wall clock, a minute later on the monotonic one: read.
  await fetchDepartures(config, stop, { now: NOW_MS - 3_600_000, mono: 61_000 });
  assert.equal(calls.length, 2);
  // 20 min forward on the wall clock (an hour would make the feed look dead),
  // 10 s later: not read again.
  await fetchDepartures(config, stop, { now: NOW_MS + 1_200_000, mono: 71_000 });
  assert.equal(calls.length, 2);
});

test('the feed is never read again under 54 s, the minimum interval included', async () => {
  // A 30 s interval asked for is raised to the 60 s the operator rebuilds its feed at.
  const fast = normalizeConfig({ stops: '13294', departures_poll_frequency: 30 });
  assert.equal(fast.departures_poll_frequency, 60);
  const calls = stubFetch({ [FEED]: feed() });
  await getTripUpdates(fast, { now: NOW_MS, mono: 0 });
  await getTripUpdates(fast, { now: NOW_MS + 53_900, mono: 53_900 });
  assert.equal(calls.length, 1);
  assert.equal(FEED_REBUILD_MS, 60_000);
  // Under the 55 s the poll schedule lets a 60 s device through again.
  await getTripUpdates(fast, { now: NOW_MS + 54_000, mono: 54_000 });
  assert.equal(calls.length, 2);
});

// --- Cadence (review r1, I2 and M6) -------------------------------------------

/**
 * Ticks of a device on a controlled monotonic clock, as pollDevice runs them:
 * the schedule decides, and a due stop reads the departures (a few ms later).
 * Returns the instants of the network reads.
 */
async function readsOnTicks(ticks, intervalMs, read) {
  clearPollSchedule();
  const reads = [];
  for (const at of ticks) {
    if (!dueForRead('transit-stop:13294', intervalMs, at)) continue;
    const before = reads.length;
    if (await read(at + 5)) reads.push(at);
    assert.ok(reads.length - before <= 1);
  }
  clearPollSchedule();
  return reads;
}

test('a 60 s refresh reads the feed every 60 s, never 120 s (tick jitter, second trigger)', async () => {
  const calls = stubFetch({ [FEED]: feed() });
  const stop = config.watched.stops[0];
  const read = async (mono) => {
    const before = calls.length;
    await fetchDepartures(config, stop, { now: NOW_MS, mono });
    return calls.length > before;
  };
  const gaps = (reads) => reads.slice(1).map((at, i) => at - reads[i]);
  // The internal loop alone: the first read at start, then ticks that drift a
  // few ms under the minute (59.97 s, as measured in the review).
  const loop = Array.from({ length: 10 }, (_, k) => k * 59_970);
  const alone = await readsOnTicks(loop, 60_000, read);
  assert.equal(alone.length, 10, `reads at ${alone}`);
  assert.ok(
    gaps(alone).every((gap) => gap < 61_000),
    `gaps ${gaps(alone)}`,
  );
  // With the core ticking too, 30 s or 57 s after the loop.
  for (const shift of [30_000, 57_000]) {
    clearRealtimeCache();
    const both = [...loop, ...loop.map((at) => at + shift)].sort((a, b) => a - b);
    const reads = await readsOnTicks(both, 60_000, read);
    assert.ok(
      gaps(reads).every((gap) => gap >= 54_000 && gap < 61_000),
      `${shift}: ${gaps(reads)}`,
    );
    assert.ok(reads.length >= 9, `${shift}: ${reads.length} reads`);
  }
});

test('a 5-minute source ticked twice a minute is read every 300 s, not 270 s', async () => {
  assert.equal(readFloorMs(60_000), 55_000);
  assert.equal(readFloorMs(300_000), 295_000);
  assert.equal(readFloorMs(200), 180);
  const loop = Array.from({ length: 11 }, (_, k) => k * 60_000);
  const both = [...loop, ...loop.map((at) => at + 30_000)].sort((a, b) => a - b);
  const reads = await readsOnTicks(both, 300_000, async () => true);
  assert.deepEqual(reads, [0, 300_000, 600_000]);
});

// --- Stale feed and JSON answer (review r1, M1 and M4) ------------------------

test('a TripUpdates feed stopped for over 30 min fails with a message, never a stale board', async () => {
  const stop = config.watched.stops[0];
  stubFetch({ [FEED]: feed(NOW - DEAD_FEED_SECONDS - 60) });
  await assert.rejects(fetchDepartures(config, stop, { now: NOW_MS, mono: 0 }), (err) => {
    assert.ok(err instanceof RealtimeApiError);
    assert.match(err.userMessage.en, /not been updated for 31 min/);
    assert.match(err.userMessage.fr, /31 min/);
    return true;
  });
  clearRealtimeCache();
  restoreFetch();
  stubFetch({ [FEED]: feed(NOW - DEAD_FEED_SECONDS + 60) });
  assert.ok((await fetchDepartures(config, stop, { now: NOW_MS, mono: 0 })).length > 0);
});

test('a JSON answer of the gateway is told as such, never decoded', async () => {
  const body = Buffer.from(feed()).toString('base64');
  stubFetch({ [FEED]: { status: 200, body, headers: { 'Content-Type': 'application/json' } } });
  await assert.rejects(getTripUpdates(config, { fresh: true }), (err) => {
    assert.ok(err instanceof RealtimeApiError);
    assert.match(err.userMessage.en, /JSON instead of GTFS-Realtime/);
    return true;
  });
});

// --- Devices added within an interval (review r1, M5) -------------------------

test('devices added one after the other, or at once, cost one read of the feed', async () => {
  const calls = stubFetch({ [FEED]: feed() });
  const [first, , other] = config.watched.stops;
  // One stop, then another one added 300 ms later: decoded again, not read.
  const one = await getTripUpdates(config, { now: NOW_MS, mono: 0, stops: [first] });
  const two = await getTripUpdates(config, { now: NOW_MS, mono: 300, stops: [first, other] });
  assert.equal(calls.length, 1);
  assert.ok(!one.stopTimes.some((entry) => entry.stopId === '3411'));
  assert.ok(two.stopTimes.some((entry) => entry.stopId === '3411'));
  // Three sets asked together: one read.
  clearRealtimeCache();
  await Promise.all([
    getTripUpdates(config, { now: NOW_MS, mono: 0, stops: [first] }),
    getTripUpdates(config, { now: NOW_MS, mono: 0, stops: [other] }),
    getTripUpdates(config, { now: NOW_MS, mono: 0, stops: [first, other] }),
  ]);
  assert.equal(calls.length, 2);
});

// --- Review r2: M-b, M-c, M-d --------------------------------------------------

test('a failed read is tried again after a minute, never at the full interval', () => {
  for (const intervalMs of [60_000, 300_000]) {
    clearPollSchedule();
    assert.equal(dueForRead('k', intervalMs, 0), true);
    readFailed('k', intervalMs, 0);
    assert.equal(dueForRead('k', intervalMs, 54_999), false, `${intervalMs}: too soon`);
    assert.equal(dueForRead('k', intervalMs, 55_000), true, `${intervalMs}: a minute later`);
  }
  clearPollSchedule();
});

test('the cached feed is not served to another API key', async () => {
  const calls = stubFetch({ [FEED]: feed() });
  await getTripUpdates({ ...config, api_key: 'one' }, { now: NOW_MS, mono: 0 });
  await getTripUpdates({ ...config, api_key: 'one' }, { now: NOW_MS + 1000, mono: 1000 });
  assert.equal(calls.length, 1);
  await getTripUpdates({ ...config, api_key: 'two' }, { now: NOW_MS + 2000, mono: 2000 });
  assert.equal(calls.length, 2);
  // Nor does it stand in for a broken feed read under another key.
  restoreFetch();
  stubFetch({ [FEED]: new Uint8Array(0) });
  await assert.rejects(
    getTripUpdates({ ...config, api_key: 'three' }, { now: NOW_MS + 90_000, mono: 90_000 }),
    GtfsRealtimeDecodeError,
  );
});

test('the last good read stands in for a broken feed for 5 minutes, not longer', async () => {
  let served = feed();
  stubFetch({ [FEED]: () => served });
  const [stop] = config.watched.stops;
  await fetchDepartures(config, stop, { now: NOW_MS, mono: 0 });
  served = new Uint8Array(0);
  const at = (ms) => fetchDepartures(config, stop, { now: NOW_MS, mono: ms });
  assert.equal((await at(299_000)).length, 2);
  await assert.rejects(at(301_000), GtfsRealtimeDecodeError);
});

// --- With the timetable (src/api/board.js) ----------------------------------------

test('a night without any trip is "no departure", never an error', async () => {
  // The real feed from about 3:00 to 4:20: its header, no entity. The
  // timetable, which answers, has the first bus of the morning.
  stubFetch({
    [FEED]: encodeFeed({ timestamp: NOW - 20, entities: [] }),
    '/v5/stoptimes': stopTimesPayload(NOW_MS, [
      { minutes: 200, stopId: '3407', routeId: '281', shortName: '281' },
    ]),
  });
  const night = await fetchBoard(config, config.watched.stops[0], { now: NOW_MS, mono: 0 });
  assert.equal(night.incomplete, null);
  assert.deepEqual(
    night.departures.map(({ route, minutes, realtime }) => [route, minutes, realtime]),
    [['281', 200, false]],
  );
});

test('a trip cancelled in one of its twin updates is not shown, whichever comes first', async () => {
  const cancelled = {
    tripUpdate: {
      trip: { tripId: 'C1', routeId: '281', scheduleRelationship: 3 },
      stopTimeUpdates: [],
    },
  };
  const twin = {
    tripUpdate: {
      // The twin: modified_trip only, no relationship, the same stop times.
      trip: { affectedTripId: 'C1' },
      tripProperties: { tripId: 'C1', tripHeadsign: '8 SACKVILLE TERMINAL' },
      stopTimeUpdates: [{ stopId: '3407', departure: { time: NOW + 300 } }],
    },
  };
  const kept = {
    tripUpdate: {
      trip: { tripId: 'K1', routeId: '281' },
      stopTimeUpdates: [{ stopId: '3407', departure: { time: NOW + 400 } }],
    },
  };
  for (const entities of [
    [cancelled, twin, kept],
    [twin, kept, cancelled],
  ]) {
    clearRealtimeCache();
    stubFetch({ [FEED]: encodeFeed({ timestamp: NOW, entities }) });
    const board = await fetchDepartures(config, config.watched.stops[0], {
      now: NOW_MS,
      mono: 0,
    });
    assert.deepEqual(
      board.map((departure) => departure.tripId),
      ['K1'],
    );
  }
  // Cancelled by the update that names it as `affected_trip_id` only.
  clearRealtimeCache();
  const byModified = {
    tripUpdate: {
      trip: { affectedTripId: 'C1', scheduleRelationship: 3 },
      stopTimeUpdates: [],
    },
  };
  const itself = {
    tripUpdate: { ...twin.tripUpdate, trip: { tripId: 'C1', routeId: '281' } },
  };
  stubFetch({ [FEED]: encodeFeed({ timestamp: NOW, entities: [itself, byModified, kept] }) });
  const left = await fetchDepartures(config, config.watched.stops[0], { now: NOW_MS, mono: 0 });
  assert.deepEqual(
    left.map((departure) => departure.tripId),
    ['K1'],
  );
  // DELETED (7) is a trip that does not run either.
  clearRealtimeCache();
  const deleted = {
    tripUpdate: {
      trip: { tripId: 'D1', routeId: '281', scheduleRelationship: 7 },
      stopTimeUpdates: [{ stopId: '3407', departure: { time: NOW + 200 } }],
    },
  };
  stubFetch({ [FEED]: encodeFeed({ timestamp: NOW, entities: [deleted, kept] }) });
  const board = await fetchDepartures(config, config.watched.stops[0], { now: NOW_MS, mono: 0 });
  assert.deepEqual(
    board.map((departure) => departure.tripId),
    ['K1'],
  );
});

test('a feed without any trip, right after one with trips: the last good read stands in a while', async () => {
  const [stop] = config.watched.stops;
  const empty = encodeFeed({ timestamp: NOW, entities: [] });
  const timetable = stopTimesPayload(NOW_MS, [{ minutes: 60, tripId: 'night' }]);
  let current = feed();
  stubFetch({ [FEED]: () => current, '/v5/stoptimes': timetable });
  const ids = async (mono) =>
    (await fetchBoard(config, stop, { now: NOW_MS, mono })).departures.map(({ tripId }) => tripId);
  assert.deepEqual(await ids(0), ['soon', 'late', 'night']);
  current = empty;
  assert.deepEqual(await ids(60_000), ['soon', 'late', 'night']);
  assert.deepEqual(await ids(STALE_FEED_MAX_MS - 1), ['soon', 'late', 'night']);
  // Trips deleted from the feed are no trips.
  const entity = { isDeleted: true, tripUpdate: { trip: { tripId: 'gone', routeId: '281' } } };
  current = encodeFeed({ timestamp: NOW, entities: [entity] });
  assert.deepEqual(await ids(120_000), ['soon', 'late', 'night']);
  current = empty;
  // Five minutes later it is believed: the timetable alone.
  clearBoardMemory();
  assert.deepEqual(await ids(STALE_FEED_MAX_MS), ['night']);
  assert.deepEqual(await ids(STALE_FEED_MAX_MS + 60_000), ['night']);
  // An empty feed after an empty one is a good read.
  const { mono } = await getTripUpdates(config, { now: NOW_MS, mono: STALE_FEED_MAX_MS + 120_000 });
  assert.equal(mono, STALE_FEED_MAX_MS + 120_000);
});

test('without any trip nor a timetable, the departures are unknown, never "no departure"', async () => {
  stubFetch({ [FEED]: encodeFeed({ timestamp: NOW, entities: [] }) });
  await assert.rejects(
    fetchBoard(config, config.watched.stops[0], { now: NOW_MS, mono: 0 }),
    (err) => /departures unknown/.test(err.userMessage.en),
  );
});

test('a feed that fails in any way: the last good read stands in 5 minutes, then the timetable', async () => {
  const [stop] = config.watched.stops;
  let current = feed();
  stubFetch({
    [FEED]: () => current,
    '/v5/stoptimes': stopTimesPayload(NOW_MS, [{ minutes: 60, tripId: 'T' }]),
  });
  const at = async (mono) => {
    clearPauses();
    const board = await fetchBoard(config, stop, { now: NOW_MS, mono });
    return [board.departures.map(({ tripId }) => tripId).join(), Boolean(board.realtimeDown)];
  };
  await at(0);
  current = { status: 503, body: 'down' };
  assert.deepEqual(await at(STALE_FEED_MAX_MS - 1000), ['soon,late,T', false]);
  clearBoardMemory();
  assert.deepEqual(await at(STALE_FEED_MAX_MS + 1000), ['T', true]);
  // Asked for now, by a scene: the failure, not the read kept.
  clearRealtimeCache();
  current = feed();
  clearPauses();
  await getTripUpdates(config, { now: NOW_MS, mono: 0 });
  current = { status: 503, body: 'down' };
  await assert.rejects(getTripUpdates(config, { now: NOW_MS, mono: 60_000, fresh: true }), {
    status: 503,
  });
});

test('a paused source counts the minutes in its message, not in the one that stays', async () => {
  stubFetch({ [FEED]: { status: 503, body: 'down' } });
  const read = () => getTripUpdates(config, { now: NOW_MS, mono: 0 });
  await assert.rejects(read(), { status: 503 });
  await assert.rejects(read(), (err) => {
    assert.match(err.userMessage.fr, /prochain essai dans \d+ min/);
    assert.match(err.lastingMessage.fr, /réessaie toute seule/);
    assert.doesNotMatch(err.lastingMessage.en, /\d/);
    return true;
  });
});
