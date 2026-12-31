// -----------------------------------------------------------------------------
// The stops a new GTFS adds to the table (scripts/update-stops.mjs): those
// served for good, not the ones there for an event.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lastingStopIds, tripRuns } from '../scripts/update-stops.mjs';
import { updateStops, zipOf } from './helpers/updateStops.js';

const DAY = 86_400_000;
const dayOf = (date) => Date.parse(date) / DAY;

test('the days a trip still runs: its calendar, and its exceptions', () => {
  const trips = ['week', 'friday', 'sunday', 'dates', 'past'].map((id) => ({
    trip_id: `t-${id}`,
    service_id: id,
  }));
  const week = { monday: '1', tuesday: '1', wednesday: '1', thursday: '1', friday: '1' };
  const calendar = [
    // From Thursday 2026-12-31 to Monday 2027-02-01.
    { service_id: 'week', start_date: '20261201', end_date: '20270201', ...week },
    { service_id: 'friday', start_date: '20261201', end_date: '20270115', friday: '1' },
    { service_id: 'sunday', start_date: '20261201', end_date: '20270131', sunday: '1' },
    { service_id: 'past', start_date: '20261201', end_date: '20261230', ...week },
  ];
  const exceptions = [
    { service_id: 'week', date: '20261231', exception_type: '2' },
    { service_id: 'week', date: '20270206', exception_type: '1' },
    { service_id: 'dates', date: '20270105', exception_type: '1' },
    { service_id: 'dates', date: '20261231', exception_type: '1' },
  ];
  const runs = tripRuns(trips, calendar, exceptions, '20261231');
  const span = (first, last) => [dayOf(first), dayOf(last)];
  assert.deepEqual(Object.fromEntries(runs), {
    't-week': span('2027-01-01', '2027-02-06'),
    't-friday': span('2027-01-01', '2027-01-15'),
    't-sunday': span('2027-01-03', '2027-01-31'),
    't-dates': span('2026-12-31', '2027-01-05'),
  });
});

test('stop_times.txt gives the stops served for two weeks or more', () => {
  const runs = new Map([
    ['long', [100, 114]],
    ['short', [100, 113]],
    ['later', [101, 114]],
  ]);
  const lasting = (text) => [...lastingStopIds(Buffer.from(text), runs)];
  const lines = [
    'long,1,"A, B",10',
    '"long",2,"say ""hi""","20"',
    'short,1,,30',
    // Two short services in turn: served from 100 to 114, whatever their order.
    'later,1,,40',
    'short,2,,40',
    'short,3,,50',
    'later,3,,50',
    'later,2,,60',
    'over,1,,70',
    '',
  ];
  const header = '\uFEFFtrip_id,stop_sequence,stop_headsign,stop_id';
  const expected = ['10', '20', '40', '50'];
  assert.deepEqual(lasting([header, ...lines].join('\n')), expected);
  assert.deepEqual(lasting([header, ...lines].join('\r\n')), expected);
  assert.deepEqual(lasting('stop_id,trip_id\n30,long\n31,long\n'), ['30', '31']);
  assert.throws(() => lasting('trip_id\nlong\n'), /no stop_id/);
  assert.throws(() => lasting('stop_id\n10\n'), /no trip_id/);
});

test('update-stops adds a new stop, never one there for an event', async () => {
  const date = (days) =>
    new Date(Date.now() + days * DAY).toISOString().slice(0, 10).replaceAll('-', '');
  const everyDay = '1,1,1,1,1,1,1';
  const archive = {
    'agency.txt': ['agency_id,agency_name', '1,Adelaide Metro'],
    'routes.txt': ['route_id,agency_id,route_short_name', 'R,1,5'],
    'stops.txt': [
      'stop_id,stop_code,stop_name,stop_lat,stop_lon',
      's1,10001,Known,-34.9,138.6',
      's2,10002,Stop Temp High St,-34.91,138.6',
      's3,10003,New,-34.92,138.6',
    ],
    'calendar.txt': [
      'service_id,start_date,end_date,monday,tuesday,wednesday,thursday,friday,saturday,sunday',
      `event,${date(-30)},${date(3)},${everyDay}`,
      `good,${date(-30)},${date(90)},${everyDay}`,
    ],
    'trips.txt': ['route_id,service_id,trip_id', 'R,event,T1', 'R,good,T2'],
    'stop_times.txt': ['trip_id,stop_id', 'T1,s1', 'T1,s2', 'T2,s3'],
  };
  const known = [['10001', 'Known', -34.9, 138.6, ['s1'], ['s1']]];
  const update = async (files) => {
    const { stops, retired } = await updateStops(known, { 'gtfs.zip': zipOf(files) }, ['gtfs.zip']);
    assert.deepEqual(retired, []);
    return stops.map(([code]) => code);
  };
  assert.deepEqual(await update(archive), ['10001', '10003']);
  // The same dates, given one by one: a GTFS may have that calendar alone.
  const dates = [...Array(91).keys()].flatMap((days) => [
    ...(days < 4 ? [`event,${date(days)},1`] : []),
    `good,${date(days)},1`,
  ]);
  const { 'calendar.txt': calendar, ...others } = archive;
  assert.ok(calendar);
  assert.deepEqual(
    await update({
      ...others,
      'calendar_dates.txt': ['service_id,date,exception_type', ...dates],
    }),
    ['10001', '10003'],
  );
});
