// -----------------------------------------------------------------------------
// The board of a stop: the real-time feed completed with the timetable, one
// departure per bus, and what is said when one of the two is missing.
// -----------------------------------------------------------------------------

import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  boardOf,
  fetchBoard,
  FEW_DEPARTURES,
  REALTIME_DOWN,
  ROUTES_MISSING,
  TIMETABLE_MISSING,
  TIMETABLE_OUTDATED,
} from '../src/api/board.js';
import { clearPauses } from '../src/api/http.js';
import { clearRealtimeCache } from '../src/api/realtime.js';
import { clearTransitousCache, TIMETABLE_COUNT } from '../src/api/transitous.js';
import { stopByCode } from '../src/api/stops.js';
import { NETWORK } from '../src/network.js';
import {
  boardAt,
  call,
  anyDay,
  config,
  FEED,
  forget,
  lines,
  NOW,
  NOW_MS,
  STOP,
  STOP_ID,
  TIMETABLE,
  TODAY,
  trip,
  YESTERDAY,
} from './helpers/board.js';
import { encodeFeed } from './helpers/gtfsRealtimeEncoder.js';
import { stopTimesPayload } from './helpers/fixtures.js';
import { restoreFetch, stubFetch } from './helpers/stubFetch.js';

const CANCELED = 3;
const ADDED = 1;
const SKIPPED = 1;
const NO_DATA = 2;

beforeEach(forget);
afterEach(() => restoreFetch());

// --- The two sources together ---------------------------------------------------

test('a bus the feed does not announce yet is on the board, as scheduled', async () => {
  const board = await boardAt([], [{ minutes: 20, tripId: 'A' }]);
  assert.deepEqual(lines(board), ['A ~20']);
  assert.equal(board.incomplete, null);
  const [departure] = board.departures;
  assert.deepEqual(
    [departure.route, departure.headsign, departure.delaySeconds, departure.scheduled],
    ['281', 'Downtown', 0, NOW + 1200],
  );
});

test('a tracked trip shows once, its delay told by the timetable, the others scheduled', async () => {
  const board = await boardAt(
    [trip('A', [call(14)]), trip('E', [call(18)])],
    [
      { minutes: 10, tripId: 'A' },
      { minutes: 12, tripId: 'B' },
      // Early: 7 minutes before its time.
      { minutes: 25, tripId: 'E' },
      { minutes: 30, tripId: 'C' },
      // Gone in the timetable, not followed.
      { minutes: -1, tripId: 'D' },
    ],
  );
  assert.deepEqual(lines(board), ['B ~12', 'A 14', 'E 18', 'C ~30']);
  assert.deepEqual(
    board.departures.map(({ delaySeconds }) => delaySeconds),
    [0, 240, -420, 0],
  );
  // The delay of the feed wins when it gives one; without either, none is told.
  const delayed = async (delay) =>
    (await boardAt([trip('A', [call(14, { delay })])], [{ minutes: 10, tripId: 'A' }]))
      .departures[0].delaySeconds;
  assert.equal(await delayed(4.9), 294);
  assert.equal(await delayed(3), 180);
  assert.equal(await delayed(1), 60);
  const alone = await boardAt([trip('A', [call(14)])], [{ minutes: 300, tripId: 'Z' }]);
  assert.equal(alone.departures[0].delaySeconds, undefined);
});

test('a bus listed a few seconds after its time is marked as gone', async () => {
  const timetable = [
    { minutes: 0, tripId: 'A' },
    { minutes: 0, tripId: 'B' },
    { minutes: 300, tripId: 'Z' },
  ];
  for (const [at, expected] of [
    [0, ['A 0 false', 'B 0 false']],
    [1, ['A 0 true', 'B 0 true']],
    [30, ['A 0 true', 'B 0 true']],
    [31, []],
  ]) {
    forget();
    const board = await boardAt([trip('A', [call(0)])], timetable, { at });
    assert.deepEqual(
      board.departures
        .filter(({ tripId }) => tripId !== 'Z')
        .map(({ tripId, minutes, gone }) => `${tripId} ${minutes} ${gone}`),
      expected,
      `${at} s`,
    );
  }
});

test('the board stops short of 999 minutes, which means "no departure"', async (t) => {
  anyDay(t);
  const board = await boardAt(
    [trip('A', [call(998), call(1000)]), trip('B', [call(999)])],
    [
      { minutes: 997, tripId: 'C', routeId: '288', shortName: '288' },
      { minutes: 999, tripId: 'D', routeId: '288', shortName: '288' },
    ],
  );
  assert.deepEqual(lines(board), ['C ~997', 'A 998']);
});

test('the route filter applies to both sources', async () => {
  const timetable = [
    { minutes: 5, tripId: 'A' },
    { minutes: 6, tripId: 'B', routeId: '288', shortName: '288' },
    { minutes: 9, tripId: 'C', routeId: '288', shortName: '288' },
  ];
  const tracked = [trip('A', [call(5)]), trip('C', [call(8)], { routeId: '288' })];
  assert.deepEqual(lines(await boardAt(tracked, timetable, { routes: ['288'] })), ['B ~6', 'C 8']);
});

test('the direction: the feed’s, the trip’s, else the only one of the route', async () => {
  const headsigns = async (entities, timetable) =>
    (await boardAt(entities, timetable)).departures.map(({ headsign }) => headsign);
  const timetable = [
    { minutes: 10, tripId: 'A', headsign: '281 Port Credit' },
    { minutes: 400, tripId: 'Z', headsign: '281 Port Credit' },
  ];
  assert.deepEqual(await headsigns([trip('A', [call(9)])], timetable), [
    'Port Credit',
    'Port Credit',
  ]);
  const own = { properties: { tripHeadsign: '281 Garage' } };
  assert.equal((await headsigns([trip('A', [call(9)], own)], timetable))[0], 'Garage');
  // A trip nobody knows, on a route that goes one way, then two.
  const unknown = [trip('new', [call(200)])];
  assert.equal((await headsigns(unknown, timetable))[1], 'Port Credit');
  timetable.push({ minutes: 500, tripId: 'Y', headsign: 'Somewhere else' });
  assert.equal((await headsigns(unknown, timetable))[1], '');
  // Taken for a scheduled bus by its time only, it does not take its direction.
  assert.equal((await headsigns([trip('new', [call(11)])], timetable))[0], '');
});

// --- What must not come back as scheduled ---------------------------------------

test('a cancelled trip does not come back as scheduled, from either source', async () => {
  const board = await boardAt(
    [trip('A', [], { scheduleRelationship: CANCELED })],
    [
      { minutes: 10, tripId: 'A' },
      { minutes: 12, tripId: 'B', cancelled: true },
      { minutes: 20, tripId: 'C' },
    ],
  );
  assert.deepEqual(lines(board), ['C ~20']);
  // A trip sent twice, cancelled in one of the two updates only.
  const twin = trip('A', [call(9)]);
  const cancelled = trip('A', [], { scheduleRelationship: CANCELED });
  for (const entities of [
    [twin, cancelled],
    [cancelled, twin],
  ]) {
    assert.deepEqual(lines(await boardAt(entities, [{ minutes: 10, tripId: 'A' }])), []);
  }
  // Nor is a cancelled trip nobody names a departure.
  const nameless = trip(undefined, [call(9)], { scheduleRelationship: CANCELED });
  assert.deepEqual(lines(await boardAt([nameless], [{ minutes: 20, tripId: 'C' }])), ['C ~20']);
});

test('a skipped stop is no departure; one without data keeps its scheduled time', async () => {
  const at = async (scheduleRelationship) =>
    lines(
      await boardAt(
        [trip('A', [{ stopId: STOP_ID, scheduleRelationship }])],
        [{ minutes: 2, tripId: 'A' }],
      ),
    );
  assert.deepEqual(await at(SKIPPED), []);
  assert.deepEqual(await at(NO_DATA), ['A ~2']);
});

test('the day of service counts: yesterday’s cancellation leaves today’s trip', async () => {
  const cancelled = (startDate) => [trip('A', [], { scheduleRelationship: CANCELED, startDate })];
  const timetable = [{ minutes: 10, tripId: 'A', date: TODAY }];
  assert.deepEqual(lines(await boardAt(cancelled(YESTERDAY), timetable)), ['A ~10']);
  assert.deepEqual(lines(await boardAt(cancelled(TODAY), timetable)), []);
  // Undated: the run due around now.
  assert.deepEqual(lines(await boardAt(cancelled(undefined), timetable)), []);
  const tomorrow = [{ minutes: 13 * 60, tripId: 'A', date: TODAY }];
  assert.deepEqual(lines(await boardAt(cancelled(undefined), tomorrow)), ['A ~780']);
  // Yesterday's late run at the stop does not hide today's.
  const late = await boardAt([trip('A', [call(5)], { startDate: YESTERDAY })], timetable);
  assert.deepEqual(lines(late), ['A 5', 'A ~10']);
  assert.equal(new Set(late.departures.map(({ run }) => run)).size, 2);
});

test('a bus 15 hours ahead is one bus, and hidden when it is cancelled', async (t) => {
  anyDay(t);
  const far = [
    { minutes: 900, tripId: 'A' },
    { minutes: 920, tripId: 'Z' },
  ];
  const at = async (...entities) => lines(await boardAt(entities, far));
  // The feed leaves the day out: the time of the call tells it.
  assert.deepEqual(await at(trip('A', [call(900)], { startDate: undefined })), ['A 900', 'Z ~920']);
  // A cancelled run has no time: its day of service does.
  assert.deepEqual(await at(trip('A', [], { scheduleRelationship: CANCELED })), ['Z ~920']);
});

test('a trip of after midnight dated by the calendar is one bus', async () => {
  // Day of service: the 11th; the trip leaves at 00:22 on the 12th.
  const TOMORROW = '20261012';
  const night = [{ minutes: 5, tripId: 'A', date: TODAY, startTime: '24:22' }];
  const at = async (timetable, more, updates = [call(6)]) =>
    lines(await boardAt([trip('A', updates, more)], timetable));
  for (const startTime of [undefined, '00:22:00', '0:22:00']) {
    assert.deepEqual(await at(night, { startDate: TOMORROW, startTime }), ['A 6']);
  }
  // The same trip the night after: the nearest one is meant.
  const both = [...night, { ...night[0], minutes: 5 + 24 * 60, date: TOMORROW }];
  const board = await boardAt([trip('A', [call(6)], { startDate: TOMORROW })], both);
  assert.deepEqual([lines(board), board.departures[0].delaySeconds], [['A 6'], 60]);
  // Even when the timetable has the one of the night after only.
  const next = await boardAt([trip('A', [call(6)], { startDate: TOMORROW })], both.slice(1));
  assert.equal(next.departures[0].delaySeconds, undefined);
  // Cancelled, or renamed.
  const cancelled = { startDate: TOMORROW, scheduleRelationship: CANCELED };
  assert.deepEqual(await at(night, cancelled, []), []);
  const renamed = await boardAt(
    [trip('new', [call(6)], { startDate: TOMORROW, startTime: '00:22:00' })],
    night,
  );
  assert.deepEqual(lines(renamed), ['new 6']);
  // Another run: written "24:22" it is the night after, a trip of the evening has the
  // date of its day, and two days later is no calendar.
  const twoBuses = ['A ~5', 'A 6'];
  assert.deepEqual(await at(night, { startDate: TOMORROW, startTime: '24:22:00' }), twoBuses);
  const evening = [{ ...night[0], startTime: '23:50' }];
  assert.deepEqual(await at(evening, { startDate: TOMORROW }), twoBuses);
  assert.deepEqual(await at(night, { startDate: '20261013' }), twoBuses);
  // The end of a year.
  const eve = [{ ...night[0], date: '20261231' }];
  assert.deepEqual(await at(eve, { startDate: '20270101' }), ['A 6']);
});

test('a bus that went by early does not come back when its trip leaves the feed', async () => {
  const timetable = [
    { minutes: 10, tripId: 'A' },
    { minutes: 40, tripId: 'B' },
  ];
  // Due in 4 minutes, 6 minutes early.
  assert.deepEqual(lines(await boardAt([trip('A', [call(4)])], timetable)), ['A 4', 'B ~40']);
  assert.deepEqual(lines(await boardAt([], timetable, { at: 300 })), ['B ~35']);
  // The trip left the feed before it came: it is still expected.
  forget();
  await boardAt([trip('A', [call(4)])], timetable);
  assert.deepEqual(lines(await boardAt([], timetable, { at: 120 })), ['A ~8', 'B ~38']);
  // The last word of the feed counts, not the first.
  forget();
  await boardAt([trip('A', [call(4)])], timetable);
  await boardAt([trip('A', [call(9)])], timetable, { at: 60 });
  assert.deepEqual(lines(await boardAt([], timetable, { at: 300 })), ['A ~5', 'B ~35']);
  // Three hours later nothing is kept.
  await boardAt([], [{ minutes: 400, tripId: 'Z' }], { at: 9 * 60 + 3 * 3600 + 1 });
  assert.deepEqual(lines(await boardAt([], timetable, { at: 300 })), ['A ~5', 'B ~35']);
});

test('what the feed said of a bus is kept for three hours', async () => {
  const timetable = [{ minutes: 300, tripId: 'A' }];
  await boardAt([trip('A', [call(1)])], timetable);
  assert.deepEqual(lines(await boardAt([], timetable, { at: 2 * 3600 })), []);
  assert.deepEqual(lines(await boardAt([], timetable, { at: 4 * 3600 })), ['A ~60']);
});

test('a bus the feed follows past the stop has gone by; before it, it is to come', async () => {
  const timetable = [{ minutes: 2, tripId: 'A' }];
  const at = async (minutes, delay) =>
    lines(await boardAt([trip('A', [call(minutes, { stopId: '999', delay })])], timetable));
  // Next at a stop planned 8 minutes from now.
  assert.deepEqual(await at(5, -3), []);
  assert.deepEqual(await at(5), []);
  // Next at a stop planned in the same minute as this one: gone as well.
  assert.deepEqual(await at(2), []);
  assert.deepEqual(await at(1), ['A ~2']);
  // Late, at a stop planned before this one.
  assert.deepEqual(await at(5, 4), ['A ~2']);
  // Listed here without a time: not gone.
  const listed = [trip('A', [{ stopId: STOP_ID }, call(5, { stopId: '999' })])];
  assert.deepEqual(lines(await boardAt(listed, timetable)), ['A ~2']);
});

test('a stop left out between two listed ones is not served, where the network says so', async (t) => {
  const { holesNotServed } = NETWORK.realtime;
  t.after(() => Object.assign(NETWORK.realtime, { holesNotServed }));
  // Planned here in 9 minutes; the trip lists a stop before it, and one after.
  const around = (last) => [trip('A', [call(3, { stopId: '999' }), call(last, { stopId: '998' })])];
  const timetable = [
    { minutes: 9, tripId: 'A' },
    { minutes: 40, tripId: 'B' },
  ];
  const at = async (last) => lines(await boardAt(around(last), timetable));
  NETWORK.realtime.holesNotServed = true;
  assert.deepEqual(await at(12), ['B ~40']);
  // The last one listed is planned before this stop, or in its minute: nothing is known.
  assert.deepEqual(await at(10), ['A ~9', 'B ~40']);
  assert.deepEqual(await at(6), ['A ~9', 'B ~40']);
  // Without a time on any stop, nothing is known of it.
  const untimed = [trip('A', [{ stopId: '999' }])];
  assert.deepEqual(lines(await boardAt(untimed, timetable)), ['A ~9', 'B ~40']);
  // A network that leaves out stops it serves: the bus is still shown.
  NETWORK.realtime.holesNotServed = undefined;
  assert.deepEqual(await at(12), ['A ~9', 'B ~40']);
});

test('a bus late to leave its first stop is still to come at the next ones', async () => {
  // No delay in the feed: the start, planned in 30 minutes, is expected in 34. This stop,
  // planned in 32, is too far ahead to be listed.
  const timetable = [
    { minutes: 32, tripId: 'A' },
    { minutes: 90, tripId: 'B' },
  ];
  const at = async (stopSequence, delay) => {
    const first = call(34, { stopId: '999', stopSequence, delay });
    return lines(await boardAt([trip('A', [first], { endsHere: true })], timetable));
  };
  assert.deepEqual(await at(1), ['A ~32', 'B ~90']);
  // On its way, it has gone by; so has one that leaves from elsewhere (its start, planned
  // after this stop).
  assert.deepEqual(await at(7), ['B ~90']);
  assert.deepEqual(await at(1, 1), ['B ~90']);
  // Cancelled before it leaves.
  const cancelled = { scheduleRelationship: CANCELED };
  const start = call(34, { stopId: '999', stopSequence: 1 });
  assert.deepEqual(lines(await boardAt([trip('A', [start], cancelled)], timetable)), ['B ~90']);
});

test('a bus that left late and went by does not come back', async () => {
  const timetable = [
    { minutes: 6, tripId: 'A' },
    { minutes: 90, tripId: 'B' },
  ];
  const start = (minutes) => call(minutes, { stopId: '999', stopSequence: 1 });
  const here = (minutes) => call(minutes, { stopSequence: 2 });
  const next = (minutes) => call(minutes, { stopId: '998', stopSequence: 3 });
  const at = async (minute, ...stops) =>
    lines(await boardAt([trip('A', stops)], timetable, { at: minute * 60 }));
  assert.deepEqual(await at(0, start(7)), ['A ~6', 'B ~90']);
  assert.deepEqual(await at(1, start(3), here(4), next(8)), ['A 3', 'B ~89']);
  // Gone by 2 minutes early: the feed follows it further, then no more.
  assert.deepEqual(await at(5, next(8)), ['B ~85']);
  assert.deepEqual(lines(await boardAt([], timetable, { at: 330 })), ['B ~84']);
});

test('a stop listed again with a time before its own: the first call counts', async () => {
  const timetable = [
    { minutes: 20, tripId: 'A' },
    { minutes: 90, tripId: 'B' },
  ];
  const at = async (...calls) => lines(await boardAt([trip('A', calls)], timetable));
  const real = call(23, { stopSequence: 11 });
  const wrong = call(1, { stopSequence: 25 });
  assert.deepEqual(await at(real, wrong), ['A 23', 'B ~90']);
  assert.deepEqual(await at(wrong, real), ['A 23', 'B ~90'], 'in any order');
  // A trip the timetable does not have: the wrong call is not taken for another bus.
  assert.deepEqual(
    lines(await boardAt([trip('X', [real, wrong])], [{ minutes: 2, tripId: 'C' }])),
    ['C ~2', 'X 23'],
  );
  // Another trip, and the same call in two updates: nothing says which one is wrong.
  const other = trip('X', [wrong]);
  assert.deepEqual(lines(await boardAt([trip('A', [real]), other], timetable)), [
    'X 1',
    'A 23',
    'B ~90',
  ]);
  const twice = call(21, { stopSequence: 11 });
  const updates = [trip('A', [real]), trip('A', [twice])];
  assert.deepEqual(lines(await boardAt(updates, timetable)), ['A 21', 'B ~90']);
  // One rank apart, it is one call: the sooner estimate follows the bus.
  assert.deepEqual(await at(real, call(18, { stopSequence: 12 })), ['A 18', 'B ~90']);
  assert.deepEqual(await at(call(18, { stopSequence: 12 }), real), ['A 18', 'B ~90']);
  assert.deepEqual(await at(real, call(18, { stopSequence: 13 })), ['A 23', 'B ~90']);
  // The first call is left out by the vehicle: the second one is its next.
  const skipped = { ...real, scheduleRelationship: SKIPPED };
  assert.deepEqual(await at(skipped, call(12, { stopSequence: 25 })), ['A 12', 'B ~90']);
});

test('a stop listed once more with a delay of days is no departure', async () => {
  // The real call is gone, or is the end of the trip: only the wrong one is left.
  const wrong = call(1, { stopSequence: 25, delay: 5769 });
  const before = call(0.5, { stopId: '999', stopSequence: 16, delay: 0 });
  const timetable = [{ minutes: 40, tripId: 'B' }];
  assert.deepEqual(lines(await boardAt([trip('A', [before, wrong])], timetable)), ['B ~40']);
});

test('a real loop keeps its second call, and two runs of one trip their own', async () => {
  const loop = [
    { minutes: 5, tripId: 'A' },
    { minutes: 30, tripId: 'A' },
  ];
  const first = call(7, { stopSequence: 3 });
  const second = call(33, { stopSequence: 25 });
  assert.deepEqual(lines(await boardAt([trip('A', [first, second])], loop)), ['A 7']);
  const after = { at: 8 * 60 };
  assert.deepEqual(lines(await boardAt([trip('A', [first, second])], loop, after)), ['A 25']);
  assert.deepEqual(lines(await boardAt([trip('A', [second])], loop, after)), ['A 25']);
  // Tomorrow's run, undated, is listed from its start: today's is still to come.
  const undated = { startDate: undefined };
  const runs = [
    trip('A', [call(10, { stopSequence: 25 })], undated),
    trip('A', [call(24 * 60, { stopSequence: 3 })], undated),
  ];
  assert.deepEqual(lines(await boardAt(runs, [])), ['A 10']);
  // Two buses nobody names are two buses.
  const nameless = [
    trip(undefined, [call(23, { stopSequence: 11 })]),
    trip(undefined, [call(1, { stopSequence: 25 })]),
  ];
  assert.equal((await boardAt(nameless, [])).departures.length, 2);
});

test('the planned time counts, not the delay of the bus: a late one is still to come', async () => {
  // 10 minutes late: its next stop is planned before this one, in the feed after it.
  const timetable = [{ minutes: 5, tripId: 'A' }];
  const late = [trip('A', [call(12, { stopId: '999', delay: 10 })])];
  assert.deepEqual(lines(await boardAt(late, timetable)), ['A ~5']);
  const passed = [trip('A', [call(12, { stopId: '999', delay: 2 })])];
  assert.deepEqual(lines(await boardAt(passed, timetable)), []);
});

test('a stop after the last one listed keeps its scheduled bus: the feed stops short', async () => {
  // The feed lists the next half hour of a trip that goes on for an hour.
  const short = [
    trip('A', [call(2, { stopId: '999' }), call(28, { stopId: '998' })], { endsHere: true }),
  ];
  const timetable = [
    { minutes: 45, tripId: 'A' },
    { minutes: 70, tripId: 'B' },
  ];
  const board = await boardAt(short, timetable);
  assert.deepEqual(lines(board), ['A ~45', 'B ~70']);
  assert.equal(board.departures[0].realtime, false);
  // Then the feed reaches the stop: one bus, tracked, under the same run.
  const reached = await boardAt([trip('A', [call(28)], { endsHere: true })], timetable, {
    at: 15 * 60,
  });
  assert.deepEqual(lines(reached), ['A 13', 'B ~55']);
  assert.equal(reached.departures[0].run, board.departures[0].run);
});

test('the last stop listed is a departure, unless the timetable knows better', async () => {
  const last = (minutes) => [
    trip('A', [call(3, { stopId: '999' }), call(minutes)], { endsHere: true }),
  ];
  // 25 minutes late, told by the feed: its own departure, not the return of a loop.
  const late = [trip('A', [call(30, { delay: 25 })], { endsHere: true })];
  assert.deepEqual(lines(await boardAt(late, [{ minutes: 5, tripId: 'A' }])), ['A 30']);
  // The timetable is known and has no departure of this trip here: its terminus.
  const others = [{ minutes: 300, tripId: 'Z' }];
  assert.deepEqual(lines(await boardAt(last(5), others)), ['Z ~300']);
  // It cannot be read: most often one more stop on the way.
  forget();
  assert.deepEqual(lines(await boardAt(last(5), { status: 503, body: 'down' })), ['A 5']);
});

test('the route of a trip sent without it, when the network can find it', async (t) => {
  const { routeId: own } = NETWORK.realtime;
  t.after(() => {
    NETWORK.realtime.routeId = own;
  });
  NETWORK.realtime.routeId = undefined;
  const nameless = [trip('A', [call(5)], { routeId: undefined })];
  assert.equal((await boardAt(nameless, [])).departures[0].route, '');
  // Hamilton, Guelph: the trips of the day.
  NETWORK.realtime.routeId = ({ routeId, tripId }) =>
    routeId ?? (tripId === 'A' ? '288' : undefined);
  assert.equal((await boardAt(nameless, [])).departures[0].route, '288');
  assert.equal((await boardAt([trip('B', [call(5)])], [])).departures[0].route, '281');
});

// --- The last stop a trip lists --------------------------------------------------

test('a trip ending at the stop is no departure', async () => {
  const arrival = [trip('A', [call(3, { stopId: '999' }), call(5)], { endsHere: true })];
  assert.deepEqual(lines(await boardAt(arrival, [{ minutes: 300, tripId: 'Z' }])), ['Z ~300']);
  // Followed on after it, it is one.
  const onward = [trip('A', [call(3, { stopId: '999' }), call(5)])];
  assert.deepEqual(lines(await boardAt(onward, [])), ['A 5']);
});

test('a feed that stops short of the end of the trip hides no departure', async () => {
  const short = [trip('A', [call(3, { stopId: '999' }), call(7)], { endsHere: true })];
  assert.deepEqual(lines(await boardAt(short, [{ minutes: 5, tripId: 'A' }])), ['A 7']);
});

test('a stop to alight only: no departure, from either source', async () => {
  const alight = [
    { minutes: 5, tripId: 'A', pickupType: 'NOT_ALLOWED' },
    { minutes: 9, tripId: 'B', pickupType: 'NOT_ALLOWED' },
    { minutes: 12, tripId: 'C' },
  ];
  assert.deepEqual(lines(await boardAt([trip('A', [call(5)])], alight)), ['C ~12']);
});

test('where every terminus has the same number, a late bus is not taken for a loop', async (t) => {
  const { terminusSequence } = NETWORK.realtime;
  t.after(() => Object.assign(NETWORK.realtime, { terminusSequence }));
  // 30 minutes late, without a delay, and the feed lists the trip no further.
  const timetable = [
    { minutes: -18, tripId: 'A' },
    { minutes: 90, tripId: 'B' },
  ];
  const at = async (stopSequence) => {
    const calls = [call(10, { stopId: '999', stopSequence: 52 }), call(12, { stopSequence })];
    return lines(await boardAt([trip('A', calls, { endsHere: true })], timetable));
  };
  // So it is here (src/network.js).
  assert.deepEqual(await at(53), ['A 12', 'B ~90']);
  // The terminus: a loop back where it started. Not numbered: nothing tells it.
  assert.deepEqual(await at(999), ['B ~90']);
  assert.deepEqual(await at(undefined), ['B ~90']);
  NETWORK.realtime.terminusSequence = undefined;
  assert.deepEqual(await at(53), ['B ~90']);
});

test('a loop leaves once: its arrival back is not its departure', async () => {
  const timetable = [
    { minutes: -1, tripId: 'A' },
    { minutes: 300, tripId: 'Z' },
  ];
  const loop = (...minutes) => [
    trip(
      'A',
      minutes.map((at) => call(at)),
      { endsHere: true },
    ),
  ];
  // About to leave, then back in 40 minutes.
  assert.deepEqual(lines(await boardAt(loop(1, 40), timetable)), ['A 1', 'Z ~300']);
  // Gone round: only its arrival is left.
  forget();
  assert.deepEqual(lines(await boardAt(loop(40), timetable)), ['Z ~300']);
  // Twice at the stop in the timetable: the next time only.
  const twice = [
    { minutes: 5, tripId: 'A' },
    { minutes: 8, tripId: 'A' },
  ];
  assert.deepEqual(lines(await boardAt([], twice)), ['A ~5']);
  assert.deepEqual(lines(await boardAt([trip('A', [call(5), call(8)])], twice)), ['A 5']);
  // The feed gives the second time only: late by a minute, not by four.
  const second = await boardAt([trip('A', [call(9)])], twice);
  assert.deepEqual(
    second.departures.map(({ minutes, delaySeconds }) => [minutes, delaySeconds]),
    [[9, 60]],
  );
  // Gone the first time, the second is next.
  forget();
  assert.deepEqual(lines(await boardAt([], twice, { at: 360 })), ['A ~2']);
});

test('a loop: each call is its own, however late the bus', async () => {
  const timetable = [
    { minutes: 0, tripId: 'A' },
    { minutes: 25, tripId: 'A' },
    { minutes: 300, tripId: 'Z' },
  ];
  const planned = async (...calls) => {
    forget();
    const { departures } = await boardAt([trip('A', calls)], timetable);
    return departures
      .filter(({ tripId }) => tripId === 'A')
      .map(({ minutes, planned: time }) => [minutes, (time - NOW) / 60]);
  };
  // 15 minutes late: nearer the second time than the first.
  assert.deepEqual(await planned(call(15), call(40)), [[15, 0]]);
  assert.deepEqual(await planned(call(40), call(15)), [[15, 0]]);
  assert.deepEqual(await planned(call(40)), [[40, 25]]);
  // Alone in the feed, its delay tells which.
  assert.deepEqual(await planned(call(15, { delay: 15 })), [[15, 0]]);
  assert.deepEqual(await planned(call(15)), [[15, 25]]);
  // Sent twice, a few seconds apart: one call, the second is still to come.
  const twin = call(15.4);
  assert.deepEqual(await planned(call(15), twin, call(40)), [[15, 0]]);
  await boardAt([trip('A', [call(1), call(1.4)])], timetable);
  assert.deepEqual(lines(await boardAt([], timetable, { at: 150 })), ['A ~22', 'Z ~297']);
});

test('a trip sent in two updates, minutes apart, keeps its planned time and its direction', async () => {
  const timetable = [
    { minutes: 11, tripId: 'A', headsign: 'North' },
    { minutes: 30, tripId: 'B', headsign: 'South' },
  ];
  const twice = [trip('A', [call(9)]), trip('A', [call(12)])];
  for (const feed of [twice, twice.toReversed()]) {
    forget();
    const board = await boardAt(feed, timetable);
    assert.deepEqual(lines(board), ['A 9', 'B ~30']);
    const [bus] = board.departures;
    assert.deepEqual([bus.headsign, bus.delaySeconds, bus.planned], ['North', -120, NOW + 660]);
  }
  // Nobody boards there, whichever update tells it.
  forget();
  const alight = [{ minutes: 11, tripId: 'A', pickupType: 'NOT_ALLOWED' }, timetable[1]];
  assert.deepEqual(lines(await boardAt(twice, alight)), ['B ~30']);
  // Its arrival back at the end of a loop is not that passage.
  forget();
  const loop = [trip('A', [call(12), call(50)], { endsHere: true })];
  await boardAt(loop, timetable);
  assert.deepEqual(lines(await boardAt([], timetable, { at: 780 })), ['B ~17']);
  // Nor is it a departure, once that passage is behind.
  forget();
  assert.deepEqual(lines(await boardAt(loop, timetable, { at: 780 })), ['B ~17']);
  // Lost by the feed between its two updates: the later one is still to come.
  for (const feed of [twice, twice.toReversed()]) {
    forget();
    await boardAt(feed, [{ minutes: 11.5, tripId: 'A' }], { at: 600 });
    assert.deepEqual(lines(await boardAt([], [{ minutes: 11.5, tripId: 'A' }], { at: 630 })), [
      'A ~1',
    ]);
  }
});

test('a third update of a trip the timetable has hides no other bus', async () => {
  const timetable = [
    { minutes: 10, tripId: 'A' },
    { minutes: 40, tripId: 'A' },
    { minutes: 44, tripId: 'C' },
  ];
  const feed = [trip('A', [call(10)]), trip('A', [call(40)]), trip('A', [call(43.5)])];
  assert.deepEqual(lines(await boardAt(feed, timetable)), ['A 10', 'C ~44']);
});

test('a bus that waits at the stop, its arrival then its departure listed: when it leaves', async () => {
  // Guelph: 19:19 then 19:25 at the station.
  const waits = [
    trip('A', [
      call(1, { stopSequence: 26 }),
      call(6.5, { stopSequence: 27 }),
      call(20, { stopId: '999', stopSequence: 28 }),
    ]),
  ];
  const { departures } = await boardAt(waits, [{ minutes: 6.5, tripId: 'A' }]);
  assert.equal(departures.length, 1);
  assert.deepEqual([departures[0].minutes, departures[0].delaySeconds], [6, 0]);
  // Gone from the feed once arrived: it has not left.
  await boardAt(waits, [{ minutes: 6.5, tripId: 'A' }], { at: 90 });
  assert.deepEqual(lines(await boardAt([], [{ minutes: 6.5, tripId: 'A' }], { at: 120 })), [
    'A ~4',
  ]);
  // Another stop between the two: a loop, two passages.
  forget();
  const loop = [
    trip('A', [
      call(1, { stopSequence: 1 }),
      call(3, { stopId: '999', stopSequence: 2 }),
      call(6.5, { stopSequence: 3 }),
    ]),
  ];
  assert.deepEqual(lines(await boardAt(loop, [{ minutes: 1, tripId: 'A' }])), ['A 1']);
  // One of the two skipped: they stay apart.
  forget();
  const skipped = [
    trip('A', [
      call(1, { stopSequence: 1 }),
      call(6.5, { stopSequence: 2, scheduleRelationship: 1 }),
    ]),
  ];
  assert.deepEqual(lines(await boardAt(skipped, [])), ['A 1']);
  // The second one without a time: the first one's stays.
  forget();
  const untimed = [trip('A', [call(1, { stopSequence: 1 }), { stopId: STOP_ID, stopSequence: 2 }])];
  assert.deepEqual(lines(await boardAt(untimed, [])), ['A 1']);
});

// --- One bus under two trip ids ----------------------------------------------------

test('a renamed trip is the scheduled one that starts at the same time', async () => {
  const board = (feed, minutes, timetable) =>
    boardAt([trip('new', [call(minutes)], feed)], timetable);
  const planned = [
    { minutes: 10, tripId: 'old', startTime: '11:30' },
    { minutes: 25, tripId: 'next', startTime: '11:45' },
  ];
  const late = await board({ startTime: '11:30:00' }, 22, planned);
  assert.deepEqual(lines(late), ['new 22', 'next ~25']);
  assert.equal(late.departures[0].delaySeconds, 720);
  // It is known as the scheduled bus was: a scene follows it (`run`).
  assert.equal(late.departures[0].run, `old|${TODAY}`);
  // The start is no one's: another bus, however close.
  assert.deepEqual(lines(await board({ startTime: '11:20:00' }, 11, planned)), [
    'old ~10',
    'new 11',
    'next ~25',
  ]);
  // After midnight, on the day of service before: "24:05" is "00:05".
  const night = [{ minutes: 10, tripId: 'old', startTime: '24:05' }];
  assert.deepEqual(lines(await board({ startTime: '0:05:00' }, 22, night)), ['new 22']);
  // Two buses of the route start then, one at each end: the closest here.
  const pair = [
    { minutes: 5, tripId: 'there', startTime: '11:30' },
    { minutes: 14, tripId: 'back', startTime: '11:30' },
  ];
  assert.deepEqual(lines(await board({ startTime: '11:30:00' }, 15, pair)), ['there ~5', 'new 15']);
  // Another route, another day of service, or over an hour away: another bus.
  const other = [{ minutes: 10, tripId: 'old', startTime: '11:30' }];
  assert.deepEqual(lines(await board({ startTime: '11:30:00', routeId: '288' }, 11, other)), [
    'old ~10',
    'new 11',
  ]);
  assert.deepEqual(lines(await board({ startTime: '11:30:00', startDate: YESTERDAY }, 11, other)), [
    'old ~10',
    'new 11',
  ]);
  assert.deepEqual(lines(await board({ startTime: '11:30:00' }, 71, [...other, ...planned.slice(1)])), [
    'old ~10',
    'next ~25',
    'new 71',
  ]); // prettier-ignore
});

test('without a start time, the planned minute tells a renamed trip', async () => {
  const board = (route, delay, more) =>
    boardAt(
      [trip('new', [call(14, { delay })], { routeId: route, ...more })],
      [{ minutes: 10, tripId: 'old' }],
    );
  assert.deepEqual(lines(await board('281', 4)), ['new 14']);
  assert.deepEqual(lines(await board('288', 4)), ['old ~10', 'new 14'], 'another route');
  assert.deepEqual(lines(await board('281', 0)), ['old ~10', 'new 14'], 'another minute');
  assert.deepEqual(lines(await board('281', 4, { startDate: YESTERDAY })), ['old ~10', 'new 14']);
});

test('without either, the nearest scheduled bus of the route, one to one', async () => {
  const planned = [
    { minutes: 10, tripId: 'P1' },
    { minutes: 18, tripId: 'P2' },
    { minutes: 26, tripId: 'P3' },
  ];
  const board = async (...entities) => lines(await boardAt(entities, planned));
  assert.deepEqual(await board(trip('new', [call(13)])), ['new 13', 'P2 ~18', 'P3 ~26']);
  // Two of them: the closest pair first, whatever the order of the feed.
  assert.deepEqual(await board(trip('n1', [call(16)]), trip('n2', [call(18)])), [
    'n1 16',
    'n2 18',
    'P3 ~26',
  ]);
  // The closest one, not the first one near enough.
  assert.deepEqual(await board(trip('new', [call(27)])), ['P1 ~10', 'P2 ~18', 'new 27']);
  // Too far from any.
  assert.deepEqual(await board(trip('new', [call(36)])), ['P1 ~10', 'P2 ~18', 'P3 ~26', 'new 36']);
  // An extra bus replaces none.
  assert.deepEqual(await board(trip('new', [call(13)], { scheduleRelationship: ADDED })), [
    'P1 ~10',
    'new 13',
    'P2 ~18',
    'P3 ~26',
  ]);
  // The arrival of a trip the timetable does not have is not the next departure.
  assert.deepEqual(await board(trip('new', [call(10)], { endsHere: true })), [
    'P1 ~10',
    'P2 ~18',
    'P3 ~26',
  ]);
});

test('two trips the timetable knows are two buses, even planned together', async () => {
  const twins = [
    { minutes: 10, tripId: 'A' },
    { minutes: 10, tripId: 'B' },
  ];
  assert.deepEqual(lines(await boardAt([trip('A', [call(10)])], twins)), ['A 10', 'B ~10']);
  // Nor does a stranger take the place of a trip the feed follows elsewhere.
  const elsewhere = [trip('B', [call(1, { stopId: '999' })]), trip('new', [call(11)])];
  assert.deepEqual(lines(await boardAt(elsewhere, twins.slice(1))), ['B ~10', 'new 11']);
  // Nor does a trip back at the stop, which the timetable has once.
  const back = [trip('A', [call(3), call(20)])];
  const once = [
    { minutes: 3, tripId: 'A' },
    { minutes: 22, tripId: 'C' },
  ];
  assert.deepEqual(lines(await boardAt(back, once)), ['A 3', 'C ~22']);
});

test('a trip due after the last departure read is no stranger', () => {
  const at = (minutes, until) => {
    const departures = [
      {
        tripId: 'P1',
        date: TODAY,
        startTime: undefined,
        route: '281',
        headsign: '',
        scheduled: NOW + 600,
        cancelled: false,
        boarding: true,
      },
    ];
    const stopTimes = [
      {
        stopId: STOP_ID,
        routeId: '281',
        tripId: 'P2',
        startDate: TODAY,
        lastListed: false,
        tripScheduleRelationship: 0,
        scheduleRelationship: 0,
        departure: { time: NOW + minutes * 60 },
      },
    ];
    forget();
    return lines(
      boardOf({ stopTimes, runs: [] }, { departures, until }, { id: STOP, routes: [] }, NOW),
    );
  };
  // Cut at the 100th departure: the next one may well be this trip.
  assert.deepEqual(at(12, NOW + 600), ['P1 ~10', 'P2 12']);
  // Read to its end: it does not have it.
  assert.deepEqual(at(12, Infinity), ['P2 12']);
});

test('a trip sent twice is one departure, and so is a detour named by its trip', async () => {
  const timetable = [
    { minutes: 6, tripId: 'T9' },
    { minutes: 300, tripId: 'Z' },
  ];
  const detour = { tripUpdate: { trip: { affectedTripId: 'T9' }, stopTimeUpdates: [call(5)] } };
  for (const entities of [
    [detour, trip('T9', [call(5)])],
    [trip('T9', [call(5)]), detour],
  ]) {
    const board = await boardAt(entities, timetable);
    assert.deepEqual(lines(board), ['T9 5', 'Z ~300']);
    assert.equal(board.departures[0].route, '281');
    // Unknown to the timetable too.
    assert.deepEqual(lines(await boardAt(entities, [{ minutes: 300, tripId: 'Z' }])), [
      'T9 5',
      'Z ~300',
    ]);
  }
  // Two trips without a name are two buses, that no scene can follow.
  const nameless = [trip('', [call(5)]), trip('', [call(7)])];
  const board = await boardAt(nameless, [{ minutes: 300, tripId: 'Z' }]);
  assert.deepEqual(
    board.departures.map(({ minutes, run }) => [minutes, run]),
    [
      [5, undefined],
      [7, undefined],
      [300, `Z|${TODAY}`],
    ],
  );
});

test('a late bus sent again at its schedule shows at the time of its vehicle', async () => {
  // Halifax, 2026-12-30: 4699237 by its vehicle, 5 minutes late, and twice more without
  // one, at the schedule. Edmonton and MiWay do the same, without a delay at times.
  const timetable = [
    { minutes: 5, tripId: 'A' },
    { minutes: 300, tripId: 'Z' },
  ];
  const copy = {
    tripUpdate: {
      trip: {},
      tripProperties: { tripId: 'A' },
      vehicle: { id: '' },
      stopTimeUpdates: [call(5, { stopSequence: 4 })],
    },
  };
  const sent = (minutes, rest) =>
    trip('A', [call(minutes, { stopSequence: 4, ...rest })], { vehicle: '3268' });
  const board = async (...entities) => {
    forget();
    return boardAt(entities, timetable);
  };
  for (const late of [sent(10, { delay: 5 }), sent(10)]) {
    for (const entities of [
      [late, copy, copy],
      [copy, late, copy],
      [copy, copy, late],
    ]) {
      const { departures } = await board(...entities);
      assert.deepEqual(lines({ departures }), ['A 10', 'Z ~300']);
      assert.equal(departures[0].delaySeconds, 300);
      assert.equal(departures[0].planned, NOW + 300);
    }
  }
  // Early too, and gone by: it does not come back at the schedule.
  assert.deepEqual(lines(await board(copy, sent(3))), ['A 3', 'Z ~300']);
  assert.deepEqual(lines(await board(copy, sent(-2))), ['Z ~300']);
  // The vehicle leaves the stop out.
  const skips = trip('A', [{ stopId: STOP_ID, stopSequence: 4, scheduleRelationship: SKIPPED }], {
    vehicle: '3268',
  });
  assert.deepEqual(lines(await board(copy, skips)), ['Z ~300']);
  // It says nothing of the stop: the copy is all there is.
  assert.deepEqual(
    lines(await board(copy, sent(0, { departure: undefined, scheduleRelationship: NO_DATA }))),
    ['A 5', 'Z ~300'],
  );
  assert.deepEqual(lines(await board(copy, trip('B', [call(10, { stopSequence: 4 })]))), [
    'A 5',
    'B 10',
    'Z ~300',
  ]);
});

test('a vehicle says nothing of the other calls of its trip, nor of the other trips', async (t) => {
  anyDay(t);
  const timetable = [{ minutes: 300, tripId: 'Z' }];
  const vehicle = '3268';
  const at = async (gone, copy, options = {}) => {
    forget();
    const sent = trip('A', [call(...gone)], { vehicle, ...options });
    return lines(await boardAt([sent, copy], timetable));
  };
  const passed = [-5, { stopSequence: 4 }];
  // The second call of a loop.
  const later = trip('A', [call(40, { stopSequence: 20 })]);
  assert.deepEqual(await at(passed, later), ['A 40', 'Z ~300']);
  // The trip of the next day, already in the feed, without its date.
  const next = trip('A', [call(750, { stopSequence: 4 })], { startDate: undefined });
  assert.deepEqual(await at(passed, next), ['Z ~300', 'A 750']);
  // Another trip, or two nobody names.
  const other = trip('B', [call(6, { stopSequence: 4 })]);
  assert.deepEqual(await at([5, { stopSequence: 4 }], other), ['A 5', 'B 6', 'Z ~300']);
  const nameless = [5, 7].map((minutes) => trip('', [call(minutes, { stopSequence: 4 })]));
  forget();
  const board = await boardAt(
    [trip('', [call(3, { stopSequence: 4 })], { vehicle }), ...nameless],
    timetable,
  );
  assert.equal(board.departures.length, 4);
});

test('the next trip of a vehicle on a detour is one bus, not two', async () => {
  // Guelph, 2026-12-30: 479429 is on a detour, 479356 is the next trip of its bus, sent
  // as itself, then without a trip_id behind the selector of 479429.
  const behind = (tripId, minutes, stop) => ({
    tripUpdate: {
      trip: { affectedTripId: '479429' },
      tripProperties: { tripId },
      stopTimeUpdates: [call(minutes, stop)],
    },
  });
  const entities = [
    trip('479356', [call(22)]),
    behind('479356', 22),
    behind('479429', 2, { stopId: 'ELSEWHERE' }),
  ];
  const timetable = [
    { minutes: 22, tripId: '479356' },
    { minutes: 300, tripId: 'Z' },
  ];
  const board = await boardAt(entities, timetable);
  assert.deepEqual(lines(board), ['479356 22', 'Z ~300']);
  assert.equal(board.departures[0].run, `479356|${TODAY}`);
});

// --- What is not known is said ------------------------------------------------------

const down = { status: 503, body: 'down' };
const unknown = (missing) => (err) => {
  assert.deepEqual(err.userMessage, missing.nothing);
  return true;
};

test('the timetable down: the tracked buses and a note, never "no departure"', async () => {
  const board = await boardAt([trip('A', [call(5)])], down);
  assert.deepEqual(lines(board), ['A 5']);
  assert.deepEqual(board.incomplete, TIMETABLE_MISSING.partial);
  await assert.rejects(boardAt([], down), unknown(TIMETABLE_MISSING));
  // Down for this stop only, the landmark read before: still unknown.
  const landmark = NETWORK.timetableLandmark;
  const [landmarkId] = stopByCode(landmark).ids;
  const here = (url) =>
    url.includes(`_${landmarkId}&`)
      ? stopTimesPayload(NOW_MS, [{ minutes: 20, stopId: landmarkId }])
      : down;
  await boardAt([], here, { stop: landmark });
  await assert.rejects(
    fetchBoard(config, { id: '13298', routes: [] }, { now: NOW_MS, mono: 1_000_000 }),
    unknown(TIMETABLE_MISSING),
  );
});

test('nothing at the stop, the timetable known elsewhere: that is "no departure"', async () => {
  const landmark = NETWORK.timetableLandmark;
  assert.ok(stopByCode(landmark), 'the landmark is in the stop table');
  const [landmarkId] = stopByCode(landmark).ids;
  const answers = (busy) => (url) =>
    stopTimesPayload(
      NOW_MS,
      url.includes(`_${landmarkId}&`) ? [{ minutes: busy, stopId: landmarkId }] : [],
    );
  const board = await boardAt([], answers(20), { stop: '13298' });
  assert.deepEqual(board, { departures: [], incomplete: null });
  // The landmark has nothing in the hours ahead either: the timetable is over.
  await assert.rejects(boardAt([], answers(1200), { stop: '13298' }), unknown(TIMETABLE_OUTDATED));
  const partial = await boardAt([trip('A', [call(5, { stopId: '3411' })])], answers(1200), {
    stop: '13298',
  });
  assert.deepEqual([lines(partial), partial.incomplete], [['A 5'], TIMETABLE_OUTDATED.partial]);
  // The landmark cannot be read: the timetable is not answering, nothing more is known.
  const unread = (url) => (url.includes(`_${landmarkId}&`) ? down : stopTimesPayload(NOW_MS, []));
  await assert.rejects(boardAt([], unread, { stop: '13298' }), unknown(TIMETABLE_MISSING));
});

test('a timetable no longer renewed is said incomplete once it runs low', async () => {
  const entries = Array.from({ length: TIMETABLE_COUNT }, (_, index) => ({
    minutes: index - TIMETABLE_COUNT + 60,
    tripId: `T${index}`,
  }));
  // `count` departures are left when Transitous has stopped answering.
  const read = async (count, listed = entries) => {
    forget();
    restoreFetch();
    const feed = (now) => encodeFeed({ timestamp: now / 1000 });
    stubFetch({ [FEED]: feed(NOW_MS), [TIMETABLE]: stopTimesPayload(NOW_MS, listed) });
    const stop = { id: STOP, routes: [] };
    await fetchBoard(config, stop, { now: NOW_MS, mono: 1_000_000 });
    restoreFetch();
    const later = NOW_MS + (60 - count) * 60_000;
    stubFetch({ [FEED]: feed(later), [TIMETABLE]: down });
    const mono = 1_000_000 + (60 - count) * 60_000;
    clearRealtimeCache();
    await fetchBoard(config, stop, { now: later, mono });
    await new Promise((resolve) => setTimeout(resolve, 20));
    return fetchBoard(config, stop, { now: later, mono: mono + 1000 });
  };
  const enough = await read(FEW_DEPARTURES);
  assert.deepEqual([enough.departures.length, enough.incomplete], [FEW_DEPARTURES, null]);
  assert.deepEqual((await read(FEW_DEPARTURES - 1)).incomplete, TIMETABLE_MISSING.partial);
  // A quiet stop read to the end of its timetable misses nothing.
  assert.equal((await read(2, entries.slice(1))).incomplete, null);
});

test('a filtered stop with unnamed routes is uncertain, never "no departure"', async () => {
  const unnamed = [{ minutes: 10, tripId: 'A', routeId: '99999', shortName: '' }];
  await assert.rejects(boardAt([], unnamed, { routes: ['281'] }), unknown(ROUTES_MISSING));
  const partial = await boardAt([], [...unnamed, { minutes: 12, tripId: 'B' }], {
    routes: ['281'],
  });
  assert.deepEqual(lines(partial), ['B ~12']);
  assert.deepEqual(partial.incomplete, ROUTES_MISSING.partial);
  // The timetable names the route of a prediction whose route_id is new.
  const named = await boardAt(
    [trip('A', [call(11)], { routeId: '99999' })],
    [{ minutes: 11, tripId: 'A', routeId: '99999', shortName: '281' }],
    { routes: ['281'] },
  );
  assert.deepEqual(lines(named), ['A 11']);
  assert.equal(named.departures[0].route, '281');
  assert.equal(named.incomplete, null);
  // Without a filter nothing is left out: shown, unnamed.
  const all = await boardAt([], unnamed);
  assert.deepEqual([all.departures[0].route, all.incomplete], ['', null]);
});

test('without the feed, an incomplete timetable is said to be incomplete', async (t) => {
  t.after(clearPauses);
  const noteOf = async (more) => {
    clearPauses();
    clearTransitousCache();
    restoreFetch();
    const own = { minutes: 5, tripId: 'A', routeId: '281', shortName: '281' };
    stubFetch({
      [FEED]: { status: 503, body: '' },
      [TIMETABLE]: stopTimesPayload(NOW_MS, [own, ...more]),
    });
    const board = await fetchBoard(
      config,
      { id: STOP, routes: ['281'] },
      { now: NOW_MS, mono: 1_000_000 },
    );
    assert.deepEqual(lines(board), ['A ~5']);
    return board.realtimeDown.note;
  };
  assert.equal(await noteOf([]), REALTIME_DOWN.failing);
  // A departure nobody names may be one of the route asked for.
  const unnamed = { minutes: 9, tripId: 'Q', routeId: '99999', shortName: '' };
  assert.equal(await noteOf([unnamed]), REALTIME_DOWN.partial);
});

test('a rare route at a busy stop is looked for further ahead', async () => {
  // A hundred departures an answer, one a minute; the 288 comes in the third.
  const calls = [];
  const answer = (url) => {
    const from = Date.parse(new URL(url).searchParams.get('time') ?? NOW_MS) / 60_000;
    calls.push(from - NOW_MS / 60_000);
    return stopTimesPayload(
      from * 60_000,
      Array.from({ length: TIMETABLE_COUNT }, (_, index) => {
        const at = calls.at(-1) + index;
        // One has just left: it is not the next one.
        const isRare = at === 200 || at === -10;
        const rare = isRare ? { routeId: '288', shortName: '288' } : {};
        return { minutes: index, tripId: `T${at}`, ...rare };
      }),
    );
  };
  const board = await boardAt([], answer, { routes: ['288'] });
  assert.deepEqual(lines(board), ['T200 ~200']);
  assert.equal(board.incomplete, null);
  assert.deepEqual(calls, [-30, 69, 168]);
  // Not at all without a filter: the first answer has enough.
  calls.length = 0;
  await boardAt([], answer);
  assert.deepEqual(calls, [-30]);
});

test('a stop the feed leaves out reads its timetable only, and says when it is down', async () => {
  const calls = stubFetch({ [TIMETABLE]: stopTimesPayload(NOW_MS, [{ minutes: 5 }]) });
  const options = { source: 'schedule', now: NOW_MS, mono: 1_000_000 };
  const board = await fetchBoard(config, { id: STOP, routes: [] }, options);
  assert.deepEqual(lines(board), ['T0 ~5']);
  assert.equal(calls.length, 1);
  clearTransitousCache();
  restoreFetch();
  stubFetch({ [TIMETABLE]: down });
  await assert.rejects(
    fetchBoard(config, { id: STOP, routes: [] }, options),
    (err) => err.name === 'TransitousError' && /horaires/.test(err.userMessage.fr),
  );
});

test('the feed down is an error where the network does not show the timetable then', async (t) => {
  t.after(() => {
    NETWORK.realtime.timetableBackup = true;
  });
  NETWORK.realtime.timetableBackup = undefined;
  stubFetch({ [FEED]: down, [TIMETABLE]: stopTimesPayload(NOW_MS, [{ minutes: 5 }]) });
  await assert.rejects(
    fetchBoard(config, { id: STOP, routes: [] }, { now: NOW_MS, mono: 1_000_000 }),
    (err) => err.status === 503,
  );
});

// --- A stop nobody has a timetable for -------------------------------------------------

const gone404 = { status: 404, body: '{"error":"not found"}' };

test('a stop Transitous does not have shows its tracked buses, else says so: no outage', async () => {
  assert.deepEqual(lines(await boardAt([trip('A', [call(5)])], gone404)), ['A 5']);
  forget();
  await assert.rejects(boardAt([], gone404), (err) => {
    assert.equal(err.name, 'DeparturesUnavailableError');
    assert.equal(err.summary.en, 'Timetable unavailable');
    return true;
  });
  // The feed down as well: that is an outage.
  forget();
  restoreFetch();
  stubFetch({ [FEED]: down, [TIMETABLE]: gone404 });
  await assert.rejects(
    fetchBoard(config, { id: STOP, routes: [] }, { now: NOW_MS, mono: 1_000_000 }),
    (err) => err.name !== 'DeparturesUnavailableError',
  );
});

test('a stop number the network does not have is a mistake, not an outage', async () => {
  const calls = stubFetch({
    [FEED]: encodeFeed({ timestamp: NOW }),
    [TIMETABLE]: stopTimesPayload(NOW_MS, []),
  });
  await assert.rejects(
    fetchBoard(config, { id: '99999', routes: [] }, { now: NOW_MS, mono: 1_000_000 }),
    (err) => err.name === 'DeparturesUnavailableError' && /check its number/.test(err.summary.en),
  );
  assert.equal(calls.filter(({ url }) => url.includes(TIMETABLE)).length, 0);
});

test('the coaches of other operators that Transitous gives at a stop are not on the board', async () => {
  const coach = { minutes: 8, tripId: 'coach', agencyName: 'LinkSA', shortName: '800' };
  const own = { minutes: 12, tripId: 'A', agencyName: 'Adelaide Metro (Torrens Transit)' };
  assert.deepEqual(lines(await boardAt([], [coach, own])), ['A ~12']);
});
