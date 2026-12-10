// -----------------------------------------------------------------------------
// The stop table (gtfs/) and the script that generates it.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import {
  fold,
  normalizeRoute,
  routeLabel,
  searchStops,
  stopByCode,
  stopsNear,
} from '../src/api/stops.js';
import {
  buildRoutes,
  buildStops,
  ownNetwork,
  parseCsv,
  routeLabel as gtfsRouteLabel,
  zipEntries,
} from '../scripts/update-stops.mjs';
import { NETWORK, tidyName } from '../src/network.js';

test('a stop code gives its name, its position and its GTFS stop_ids', () => {
  // The code of the sign is not the stop_id of the feeds.
  const stop = stopByCode('13294');
  assert.equal(stop.name, 'Stop D North Tce - North side');
  assert.deepEqual(stop.ids, ['3407']);
  assert.deepEqual(stop.query, ['3407']);
  assert.equal(stop.scheduleOnly, false);
  assert.equal(stopByCode('16490').name, 'Adelaide Railway Station');
  assert.deepEqual(stopByCode('16490').ids, ['6665']);
  assert.equal(stopByCode(' 16490 '), stopByCode('16490'));
  // Five digits, no padding: a short code is unknown, and so is a stop_id.
  assert.equal(stopByCode('1649'), null);
  assert.equal(stopByCode('3407'), null);
  assert.equal(stopByCode('99999'), null);
  // The stations (location_type 1) have no stop_code: not in the table.
  assert.equal(stopByCode('50037'), null);
});

test('the regional coaches are left out; an Adelaide Metro stop they share stays', () => {
  // Every stop_id of the table is one the real-time feed may name.
  const routes = JSON.parse(readFileSync(new URL('../gtfs/routes.json', import.meta.url), 'utf8'));
  assert.equal(routes.routes['1000'], undefined, 'Stateliner Ceduna – Port Augusta');
  assert.equal(routes.routes.GAW, 'GAW');
  assert.equal(routes.routes.H30, 'H30');
  assert.ok(Object.keys(routes.routes).length > 400);
});

test('the routes and stops of other agencies are dropped, a shared stop kept', () => {
  const { routeRows, foreignOnly } = ownNetwork(
    parseCsv('agency_id,agency_name\n5,Adelaide Metro (Torrens Transit)\n10,Stateliner\n'),
    parseCsv('route_id,agency_id\n100,5\n1000,10\n'),
    'route_id,trip_id\n100,a\n1000,b\n',
    'trip_id,stop_id\na,S1\na,S2\nb,S2\nb,S3\n',
    NETWORK.gtfs.ownAgency,
  );
  assert.deepEqual(
    routeRows.map((route) => route.route_id),
    ['100'],
  );
  assert.deepEqual([...foreignOnly], ['S3']);
});

test('route ids become the labels riders use', () => {
  assert.equal(routeLabel('281'), '281');
  assert.equal(routeLabel('GAW'), 'GAW');
  assert.equal(routeLabel('nope'), null);
  assert.equal(normalizeRoute(' 0281 '), '281');
  assert.equal(normalizeRoute('0'), '0');
  assert.equal(normalizeRoute('h30'), 'H30');
});

test('the stops near a point come closest first, within the radius', () => {
  // The Adelaide Railway Station tram stop.
  const near = stopsNear({ lat: -34.921676, lon: 138.597596 }, 150);
  assert.ok(near.length > 1);
  assert.ok(near.every((stop) => stop.distance <= 150));
  assert.deepEqual(
    near.map((stop) => stop.distance),
    [...near.map((stop) => stop.distance)].sort((a, b) => a - b),
  );
  assert.equal(near[0].code, '17753');
});

test('the search matches every word of the query, or the code itself', () => {
  // Two tram stops share a name, not a code.
  const codes = searchStops('adelaide railway station tram stop').map((stop) => stop.code);
  assert.ok(codes.includes('17753') && codes.includes('18513'), codes.join());
  assert.equal(searchStops('13294')[0].code, '13294');
  assert.deepEqual(searchStops('   '), []);
  assert.equal(fold('Côte-des-Neiges'), 'cote des neiges');
});

test('the feed names, in capitals, read in mixed case; acronyms stay', () => {
  assert.equal(tidyName('NORTH TCE / KING WILLIAM ST'), 'North Tce / King William St');
  assert.equal(tidyName('UNISA MAWSON LAKES'), 'UNISA Mawson Lakes');
  // A name already in mixed case is the operator's choice (Adelaide's are).
  assert.equal(tidyName('Stop D North Tce - North side'), 'Stop D North Tce - North side');
  assert.equal(stopByCode('13298').name, 'Stop W2 North Tce - South side');
  // Adelaide routes keep their short name ("281", "GAW").
  assert.equal(
    gtfsRouteLabel({ route_id: 'GAW', route_short_name: 'GAW', route_long_name: 'Gawler to City' }),
    'GAW',
  );
});

test('the CSV parser handles quotes, commas in fields and a byte order mark', () => {
  const rows = parseCsv('﻿stop_id,stop_name\r\n1,"Main St, ""North"""\n2,Plain\n');
  assert.deepEqual(rows, [
    { stop_id: '1', stop_name: 'Main St, "North"' },
    { stop_id: '2', stop_name: 'Plain' },
  ]);
});

test('the stop table groups the platforms of a station under its code', () => {
  const rows = parseCsv(
    [
      'stop_id,stop_code,stop_name,stop_lat,stop_lon,location_type,parent_station',
      'S,3009,RIDEAU,45.4262,-75.6917,1,',
      'A,3009,RIDEAU A,45.4261,-75.6916,0,S',
      'B,3009,RIDEAU B,45.4263,-75.6918,0,S',
      'E,,RIDEAU ENTRANCE,45.4263,-75.6918,2,S',
      'X,0513,WOODROFFE / STRANDHERD,45.27,-75.75,0,',
      'Y,0513,STRANDHERD / WOODROFFE,45.27,-75.75,0,',
      'Z,,NO CODE,45,-75,0,',
    ].join('\n'),
  );
  const stops = buildStops(rows, (row) => row.stop_name);
  assert.deepEqual(stops, [
    ['0513', 'WOODROFFE / STRANDHERD', 45.27, -75.75, ['X', 'Y'], ['X', 'Y']],
    ['3009', 'RIDEAU', 45.4262, -75.6917, ['S', 'A', 'B'], ['S']],
  ]);
  assert.equal(gtfsRouteLabel({ route_id: '1', route_short_name: '099' }), '99');
  // A network versioning its route_ids (ETS): the short name maps too.
  assert.deepEqual(
    buildRoutes([
      { route_id: '201-20786', route_short_name: '201' },
      { route_id: '201-20801', route_short_name: '201' },
      { route_id: '7', route_short_name: '7' },
    ]),
    { 7: '7', 201: '201', '201-20786': '201', '201-20801': '201' },
  );
  assert.equal(
    gtfsRouteLabel({ route_id: '2', route_short_name: '', route_long_name: 'Expo Line' }),
    'Expo Line',
  );
});

test('the ZIP reader finds a deflated file in an archive', () => {
  const name = Buffer.from('stops.txt');
  const content = Buffer.from('stop_id\n1\n');
  const data = deflateRawSync(content);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(content.length, 22);
  local.writeUInt16LE(name.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(content.length, 24);
  central.writeUInt16LE(name.length, 28);
  central.writeUInt32LE(0, 42);
  const centralOffset = local.length + name.length + data.length;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + name.length, 12);
  end.writeUInt32LE(centralOffset, 16);
  const zip = Buffer.concat([local, name, data, central, name, end]);
  const entries = zipEntries(zip);
  assert.equal(entries.get('stops.txt')().toString(), 'stop_id\n1\n');
  assert.throws(() => zipEntries(Buffer.alloc(40)), /Not a ZIP/);
});

test('the CC BY 4.0 licence and its attribution travel with the data and every text', () => {
  const url = NETWORK.gtfs.termsUrl;
  assert.equal(url, 'https://creativecommons.org/licenses/by/4.0/');
  const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  for (const path of ['README.md', 'docs/en.md', 'docs/fr.md', 'THIRD_PARTY_NOTICES.md']) {
    const text = read(path);
    assert.ok(text.includes(url), `${path} lacks the licence URL`);
    assert.ok(text.includes('Government of South Australia'), `${path} lacks the source`);
  }
  for (const path of ['gtfs/stops.json', 'gtfs/routes.json']) {
    assert.equal(JSON.parse(read(path)).terms, url, `${path} lacks the terms field`);
  }
  assert.ok(read('scripts/update-stops.mjs').includes('NETWORK.gtfs.termsUrl'));
});
