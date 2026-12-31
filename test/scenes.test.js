// -----------------------------------------------------------------------------
// Scene triggers (computed between two polls) and scene actions.
// -----------------------------------------------------------------------------

import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeGladys } from './helpers/fakeGladys.js';
import { restoreFetch, stubFetch } from './helpers/stubFetch.js';
import { alertsFeed, lineAlert, stopTimesPayload } from './helpers/fixtures.js';
import { encodeFeed } from './helpers/gtfsRealtimeEncoder.js';
import { normalizeConfig } from '../src/config.js';
import { pollDevice } from '../src/devices/index.js';
import { clearPollSchedule } from '../src/devices/pollSchedule.js';
import { clearStateCache } from '../src/devices/stateCache.js';
import { clearReadings } from '../src/devices/readings.js';
import {
  bikeStationEvents,
  clearSceneMemory,
  forgetSceneReading,
  lineEvents,
  publishSceneEvents,
  SCENE_TRIGGERS,
} from '../src/scenes/triggers.js';
import { DEVICE_TYPE as BIKE_TYPE } from '../src/devices/bikeStation.js';
import { SCENE_ACTIONS } from '../src/scenes/actions.js';
import { clearRealtimeCache } from '../src/api/realtime.js';
import { clearBoardMemory, ROUTES_MISSING, TIMETABLE_MISSING } from '../src/api/board.js';
import { clearTransitousCache } from '../src/api/transitous.js';
import { LINE_STATUS } from '../src/api/lines.js';
import { NETWORK } from '../src/network.js';

const TRIP_UPDATES_PATH = new URL(NETWORK.realtime.tripUpdatesUrl).pathname;
const ALERTS_PATH = new URL(NETWORK.realtime.alertsUrl).pathname;

const config = normalizeConfig({ stops: '13294', language: 'fr' });

beforeEach(() => {
  clearPollSchedule();
  clearStateCache();
  clearReadings();
  clearSceneMemory();
  clearRealtimeCache();
  clearTransitousCache();
  clearBoardMemory();
});
afterEach(() => restoreFetch());

test('line events: one per line whose status changed, unknown is a hole', () => {
  const lines = (statuses) =>
    Object.entries(statuses).map(([id, status]) => ({
      id,
      status,
      message: '',
      name: { en: id, fr: id },
    }));
  const { NORMAL, DISRUPTED, NOTICE, UNKNOWN } = LINE_STATUS;
  assert.deepEqual(
    lineEvents(
      { lines: lines({ 1: NORMAL, 2: DISRUPTED, 4: NORMAL, 5: DISRUPTED }) },
      { lines: lines({ 1: DISRUPTED, 2: NORMAL, 4: NOTICE, 5: UNKNOWN }) },
    ).map(({ line, event }) => [line.id, event]),
    [
      ['1', 'disrupted'],
      ['2', 'restored'],
      ['4', 'notice'],
    ],
  );
});

test('a line unknown at the first read starts its scenes from its first known status', async () => {
  const gladys = createFakeGladys();
  const blueprint = { key: 'lines', type: 'transit-lines', deviceExternalId: () => 'lines' };
  const read = (status) =>
    publishSceneEvents(gladys, blueprint, 'Lines', {
      lines: [{ id: '1', status, message: '', name: { en: '1', fr: '1' } }],
    });
  const { NORMAL, DISRUPTED, UNKNOWN } = LINE_STATUS;
  for (const status of [UNKNOWN, UNKNOWN, NORMAL]) await read(status);
  assert.deepEqual(gladys.sceneEvents, []);
  await read(DISRUPTED);
  assert.deepEqual(
    gladys.sceneEvents.map(({ data }) => [data.line, data.event]),
    [['1', 'disrupted']],
  );
});

test('a station leaving and coming back to the feed is one event each way', () => {
  const live = { bikes: 3, docks: 4, installed: true };
  const removed = { bikes: 0, docks: 0, installed: false, absent: true };
  assert.deepEqual(bikeStationEvents(live, removed), ['out_of_service']);
  assert.deepEqual(bikeStationEvents(removed, removed), []);
  assert.deepEqual(bikeStationEvents(removed, live), ['back_in_service']);
  // Already out of service before it was removed: nothing new to announce.
  assert.deepEqual(bikeStationEvents({ ...live, installed: false }, removed), []);
});

test('bike station events', () => {
  assert.deepEqual(bikeStationEvents({ bikes: 2, docks: 0 }, { bikes: 0, docks: 2 }), [
    'no_bike',
    'docks_back',
  ]);
  assert.deepEqual(bikeStationEvents({ installed: true }, { installed: false }), [
    'out_of_service',
  ]);
  assert.deepEqual(bikeStationEvents({}, { bikes: 0 }), []);
});

/** One tracked bus, `seconds` away at the stop. */
const tracked = (tripId, seconds, routeId = '281') => ({
  tripUpdate: {
    trip: { tripId, routeId },
    stopTimeUpdates: [
      { stopId: '3407', departure: { time: Math.floor(Date.now() / 1000) + seconds } },
    ],
  },
});

test('a bike station fires from its second read on', async () => {
  const gladys = createFakeGladys();
  const blueprint = { type: BIKE_TYPE, key: 'bikes:1', deviceExternalId: () => 'bikes:1' };
  const read = (reading) => publishSceneEvents(gladys, blueprint, 'Station', reading, 'en');
  await read({ absent: true });
  assert.deepEqual(gladys.sceneEvents, []);
  await read({ bikes: 1, installed: true });
  await read({ bikes: 0, installed: true });
  assert.deepEqual(
    gladys.sceneEvents.map(({ data }) => data.event),
    ['back_in_service', 'no_bike'],
  );
  // After an outage the first read has nothing to be compared with.
  forgetSceneReading('bikes:1');
  await read({ bikes: 3, installed: true });
  assert.equal(gladys.sceneEvents.length, 2);
});

/** What the operator and Transitous answer. */
const serve = (entities, timetable) => {
  clearRealtimeCache();
  clearTransitousCache();
  restoreFetch();
  return stubFetch({
    [TRIP_UPDATES_PATH]: encodeFeed({ timestamp: Math.floor(Date.now() / 1000), entities }),
    '/v5/stoptimes': Array.isArray(timetable) ? stopTimesPayload(Date.now(), timetable) : timetable,
  });
};
const down = { status: 503, body: '' };

test('a polled bus starts the scenes of both triggers, with the stop and a text threshold', async () => {
  const gladys = createFakeGladys();
  const poll = () => {
    clearPollSchedule();
    return pollDevice(gladys, { external_id: 'transit-stop:13294' }, config);
  };
  serve([tracked('T1', 7 * 60 + 30)], [{ minutes: 7, tripId: 'T1' }]);
  await poll();
  serve([tracked('T1', 4 * 60 + 30)], [{ minutes: 7, tripId: 'T1' }]);
  await poll();
  const data = {
    stop: 'transit-stop:13294',
    stop_name: 'Adelaide – Stop D North Tce - North side',
    route: '281',
    threshold: '5',
    minutes: 4,
    realtime: true,
    timing: 'suivi en direct',
  };
  assert.deepEqual(gladys.sceneEvents, [
    { key: SCENE_TRIGGERS.DEPARTURE_APPROACHING, data },
    { key: SCENE_TRIGGERS.DEPARTURE_APPROACHING_TRACKING, data: { ...data, tracking: 'live' } },
    { key: SCENE_TRIGGERS.DEPARTURE_APPROACHING_TRACKING, data: { ...data, tracking: 'all' } },
  ]);
});

const nextDepartures = (route) =>
  SCENE_ACTIONS.get_next_departures(createFakeGladys(), {
    fields: { stop: 'transit-stop:13294', route },
    config,
  });

test('scene action get_next_departures reads now and filters by route', async () => {
  serve(
    [tracked('A', 90, '7'), tracked('B', 400)],
    [
      { minutes: 1, tripId: 'A', routeId: '7', shortName: '7' },
      { minutes: 5, tripId: 'B' },
      { minutes: 30.5, tripId: 'C' },
    ],
  );
  const outputs = await nextDepartures(' 0281 ');
  assert.deepEqual(outputs, {
    route: '281',
    minutes: 6,
    realtime: true,
    timing: 'suivi en direct',
    following_minutes: 30,
    following_realtime: false,
    summary: '281 6 min · 281 ~30 min',
    count: 2,
  });
  // The order of the manifest, which Gladys shows the variables in.
  assert.deepEqual(Object.keys(outputs), [
    'route',
    'minutes',
    'realtime',
    'timing',
    'following_minutes',
    'following_realtime',
    'summary',
    'count',
  ]);
  // Scheduled only.
  serve([], [{ minutes: 30.5, tripId: 'C' }]);
  const planned = await nextDepartures('');
  assert.deepEqual(
    [planned.minutes, planned.realtime, planned.timing, planned.following_realtime],
    [30, false, 'prévu, non suivi', null],
  );
});

test('get_next_departures: "none" is an answer, "unknown" a failure', async () => {
  serve([], [{ minutes: 10.5 }]);
  assert.deepEqual(await nextDepartures('288'), {
    route: '',
    minutes: null,
    realtime: null,
    timing: '',
    following_minutes: null,
    following_realtime: null,
    summary: 'Aucun passage à venir',
    count: 0,
  });
  // The timetable down: a bus of another route does not answer for this one.
  serve([tracked('A', 90)], down);
  await assert.rejects(nextDepartures('288'), { message: TIMETABLE_MISSING.partial.fr });
  assert.equal((await nextDepartures('281')).summary, '281 1 min (liste incomplète)');
  // A departure without a route may be the one asked for.
  serve([], [{ minutes: 9.9, routeId: '99999', shortName: '' }]);
  await assert.rejects(nextDepartures('288'), { message: ROUTES_MISSING.partial.fr });
  const any = await nextDepartures('');
  assert.deepEqual([any.count, any.route, any.summary], [1, '?', '? ~9 min']);
});

test('the logs tell the device of an event by its number, not by its name', async (t) => {
  const logged = [];
  for (const level of ['log', 'warn', 'error']) {
    t.mock.method(console, level, (...parts) => logged.push(parts.join(' ')));
  }
  const gladys = createFakeGladys();
  gladys.devices = [{ external_id: 'transit-stop:13294', name: 'Bus of Camille' }];
  const poll = async (seconds) => {
    serve([tracked('T1', seconds)], [{ minutes: 7, tripId: 'T1' }]);
    clearPollSchedule();
    await pollDevice(gladys, { external_id: 'transit-stop:13294' }, config);
  };
  await poll(450);
  await poll(270);
  gladys.publishSceneEvent = async () => {
    throw new Error('no');
  };
  await poll(150);
  const text = logged.join('\n');
  assert.match(text, /departure_approaching fired for transit-stop:13294/);
  assert.match(text, /departure_approaching for transit-stop:13294 could not/);
  assert.doesNotMatch(text, /Camille/);
});

test('the line trigger fires on the second poll, never on the first', async () => {
  const gladys = createFakeGladys();
  stubFetch({ [ALERTS_PATH]: alertsFeed([]) });
  await pollDevice(gladys, { external_id: 'transit-lines:network' }, config);
  assert.deepEqual(gladys.sceneEvents, []);

  restoreFetch();
  stubFetch({ [ALERTS_PATH]: alertsFeed([lineAlert('BEL', 'No service downtown.')]) });
  clearPollSchedule();
  await pollDevice(gladys, { external_id: 'transit-lines:network' }, config);
  assert.equal(gladys.sceneEvents.length, 1);
  assert.equal(gladys.sceneEvents[0].key, SCENE_TRIGGERS.LINE_STATUS_CHANGED);
  assert.deepEqual(gladys.sceneEvents[0].data, {
    line: 'BEL',
    line_name: 'Ligne de Belair',
    event: 'disrupted',
    message: 'No service downtown.',
  });
});

test('scene action get_line_status', async () => {
  stubFetch({ [ALERTS_PATH]: alertsFeed([lineAlert('GAW')]) });
  const outputs = await SCENE_ACTIONS.get_line_status(createFakeGladys(), {
    fields: { line: 'GAW' },
    config,
  });
  assert.equal(outputs.line_name, 'Ligne de Gawler');
  assert.equal(outputs.status, 'disrupted');
  assert.equal(outputs.status_label, 'Perturbé');
  assert.equal(outputs.normal, false);

  await assert.rejects(
    SCENE_ACTIONS.get_line_status(createFakeGladys(), {
      fields: { line: 'GAW' },
      config: normalizeConfig({ watch_lines: false }),
    }),
    /lines are not watched/,
  );
});
