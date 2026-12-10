// -----------------------------------------------------------------------------
// The train and tram line status, from the Adelaide GTFS-Realtime service alerts.
// -----------------------------------------------------------------------------

import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyAlert,
  fetchLineStatus,
  boundMessage,
  isActive,
  MAX_MESSAGE,
  LINE_STATUS,
  parseAlerts,
  pickText,
} from '../src/api/lines.js';
import { clearRealtimeCache } from '../src/api/realtime.js';
import { decodeAlerts } from '../src/api/gtfsRealtime.js';
import { normalizeConfig } from '../src/config.js';
import { htmlToText, NETWORK, TIME_ZONE, zoneOffsetSeconds } from '../src/network.js';
import { alertsFeed, lineAlert, routeOf } from './helpers/fixtures.js';
import { restoreFetch, stubFetch } from './helpers/stubFetch.js';

const NOW_MS = 1_760_100_000_000;
const NOW = NOW_MS / 1000;
const ALERTS = new URL(NETWORK.realtime.alertsUrl).pathname;

const statuses = (status) => Object.fromEntries(status.lines.map((line) => [line.id, line.status]));
const read = (alerts, language = 'en') =>
  parseAlerts(decodeAlerts(alertsFeed(alerts)), { language, now: NOW_MS });

beforeEach(() => clearRealtimeCache());
afterEach(() => restoreFetch());

test('no alert: every line runs normally', () => {
  const status = read([]);
  assert.ok(status.lines.every((line) => line.status === LINE_STATUS.NORMAL && !line.message));
  assert.deepEqual(
    status.lines.map((line) => line.id),
    NETWORK.lines.map((line) => line.id),
  );
});

test('a line alert disrupts its line only, with its message', () => {
  const status = read([lineAlert('GAW')], 'fr');
  assert.equal(statuses(status)['GAW'], LINE_STATUS.DISRUPTED);
  assert.equal(statuses(status)['BEL'], LINE_STATUS.NORMAL);
  // No French text: the English one rather than nothing.
  assert.equal(
    status.lines.find((line) => line.id === 'GAW').message,
    'Gawler line: buses replace trains between Salisbury and Gawler Central.',
  );
});

test('station, accessibility and future alerts leave the line running', () => {
  const status = read([
    // An elevator: an accessibility issue.
    lineAlert('BEL', 'Lift out of service at Adelaide Railway Station', { effect: 11 }),
    // A platform closed at a station of the line.
    lineAlert('FLNDRS', 'Platform closed', {
      effect: 9,
      informedEntities: [{ routeId: routeOf('FLNDRS'), stopId: '6665' }],
    }),
    // Next weekend's closure, announced today.
    lineAlert('GAW', 'Weekend closure', {
      activePeriods: [{ start: NOW + 86_400 * 5, end: NOW + 86_400 * 6 }],
    }),
  ]);
  assert.ok(status.lines.every((line) => line.status === LINE_STATUS.NORMAL));
});

test('a detour is a notice, the worst status wins, messages of that status only', () => {
  const status = read([
    lineAlert('FLNDRS', 'Trains run on a modified schedule.', { effect: 6 }),
    lineAlert('BEL', 'Shuttle buses replace trains.', { effect: 4 }),
    lineAlert('BEL', 'No trains between Woodville and Grange.'),
  ]);
  assert.equal(statuses(status)['FLNDRS'], LINE_STATUS.NOTICE);
  const metro = status.lines.find((line) => line.id === 'BEL');
  assert.equal(metro.status, LINE_STATUS.DISRUPTED);
  assert.equal(metro.message, 'No trains between Woodville and Grange.');
});

test('helpers: texts, periods, effects', () => {
  const texts = [
    { text: 'Hello', language: 'en-CA' },
    { text: 'Bonjour', language: 'fr' },
  ];
  assert.equal(pickText(texts, 'fr'), 'Bonjour');
  assert.equal(pickText(texts, 'en'), 'Hello');
  assert.equal(pickText([{ text: 'Only' }], 'fr'), 'Only');
  assert.equal(pickText(undefined, 'fr'), '');
  assert.equal(isActive({ activePeriods: [] }, NOW), true);
  assert.equal(isActive({ activePeriods: [{ start: NOW - 10 }] }, NOW), true);
  assert.equal(isActive({ activePeriods: [{ end: NOW - 10 }] }, NOW), false);
  assert.equal(classifyAlert({ effect: 3 }), LINE_STATUS.DISRUPTED);
  assert.equal(classifyAlert({ effect: 7, severity: 4 }), LINE_STATUS.DISRUPTED);
  assert.equal(classifyAlert({ effect: 7 }), LINE_STATUS.NOTICE);
});

test('an Adelaide alert body in HTML reads as text, and stands in for an empty title', async () => {
  const html =
    '<div id="component_1477988"><p>From Friday 28 February, Stop U1 Halifax St &amp; ' +
    'King William St will be <strong>relocated</strong>.</p></div>';
  stubFetch({
    [ALERTS]: alertsFeed(
      [
        lineAlert('GAW', '', { effect: 8, descriptionText: [{ text: html, language: 'en' }] }),
        lineAlert('BEL', 'Stop closure - Stop 12 South Rd', {
          effect: 8,
          descriptionText: [{ text: '<p>Long text.</p>', language: 'en' }],
        }),
      ],
      NOW,
    ),
  });
  const status = await fetchLineStatus(normalizeConfig(), { now: NOW_MS });
  const message = (id) => status.lines.find((line) => line.id === id).message;
  assert.equal(
    message('GAW'),
    'From Friday 28 February, Stop U1 Halifax St & King William St will be relocated.',
  );
  // A title is kept: the body is only the fallback.
  assert.equal(message('BEL'), 'Stop closure - Stop 12 South Rd');
  // UNKNOWN_EFFECT, as every Adelaide alert of 2026-12: a notice, never a disruption.
  assert.equal(statuses(status).GAW, LINE_STATUS.NOTICE);
  assert.equal(htmlToText('a<br>b&nbsp;c &unknown; <ul><li>d</li></ul>'), 'a b c &unknown; d');
  // A hostile body is cut before the regexes: linear time.
  const started = performance.now();
  htmlToText('<'.repeat(200_000));
  assert.ok(performance.now() - started < 500, 'quadratic regex');
});

test('the Adelaide zone offset: +10:30 in summer, +9:30 in winter', () => {
  assert.equal(zoneOffsetSeconds(TIME_ZONE, Date.UTC(2026, 11, 10) / 1000), 37_800);
  assert.equal(zoneOffsetSeconds(TIME_ZONE, Date.UTC(2026, 5, 10) / 1000), 34_200);
  assert.equal(zoneOffsetSeconds('UTC', Date.UTC(2026, 5, 10) / 1000), 0);
  assert.equal(zoneOffsetSeconds('Not/AZone', NOW), null);
});

test('an alerts header written in Adelaide time is read back in UTC; a future one is unknown', async () => {
  // 2026-12-10 02:46:02 UTC, 13:16:02 in Adelaide (+10:30): the live feed's header
  // read 13:15:40 "UTC".
  const nowMs = Date.UTC(2026, 11, 10, 2, 46, 2);
  const now = nowMs / 1000;
  const offset = 37_800;
  const lineAt = async (header) => {
    restoreFetch();
    stubFetch({ [ALERTS]: alertsFeed([lineAlert('GAW')], header) });
    const status = await fetchLineStatus(normalizeConfig(), { now: nowMs });
    return { status: statuses(status).GAW, timestamp: status.timestamp };
  };
  // The live shape: local time written as UTC, 22 s old.
  assert.deepEqual(await lineAt(now + offset - 22), {
    status: LINE_STATUS.DISRUPTED,
    timestamp: now - 22,
  });
  // A true UTC header is kept as it is.
  assert.deepEqual(await lineAt(now - 60), { status: LINE_STATUS.DISRUPTED, timestamp: now - 60 });
  // Local time 31 minutes old: stale, every line unknown.
  assert.equal((await lineAt(now + offset - 31 * 60)).status, LINE_STATUS.UNKNOWN);
  // 29 minutes old (the header moves every 15): still read.
  assert.equal((await lineAt(now + offset - 29 * 60)).status, LINE_STATUS.DISRUPTED);
  // Ahead of now, read back or not: a clock nobody can trust.
  assert.equal((await lineAt(now + 20 * 60)).status, LINE_STATUS.UNKNOWN);
  assert.equal((await lineAt(now + offset + 20 * 60)).status, LINE_STATUS.UNKNOWN);
  assert.equal((await lineAt(now + 3 * 86_400)).status, LINE_STATUS.UNKNOWN);
  // A small drift ahead (under 5 min) is a clock, not a lie.
  assert.equal((await lineAt(now + 4 * 60)).status, LINE_STATUS.DISRUPTED);
  // In winter, Adelaide is +9:30.
  const winterMs = Date.UTC(2026, 5, 10, 2, 0, 0);
  restoreFetch();
  stubFetch({ [ALERTS]: alertsFeed([lineAlert('GAW')], winterMs / 1000 + 34_200 - 30) });
  const winter = await fetchLineStatus(normalizeConfig(), { now: winterMs });
  assert.equal(winter.timestamp, winterMs / 1000 - 30);
  assert.equal(statuses(winter).GAW, LINE_STATUS.DISRUPTED);
});

test('the status is read from the open alerts feed, without a key', async () => {
  const calls = stubFetch({ [ALERTS]: alertsFeed([lineAlert('GAW')], NOW) });
  const status = await fetchLineStatus(normalizeConfig(), { now: NOW_MS });
  assert.equal(statuses(status)['GAW'], LINE_STATUS.DISRUPTED);
  assert.equal(calls[0].url, NETWORK.realtime.alertsUrl);
  // Some operators refuse a strict protobuf Accept header (HTTP 406): */* is kept.
  assert.match(calls[0].headers.Accept, /\*\/\*/);
  // The Adelaide gateway answers base64 unless its own type comes first.
  assert.match(calls[0].headers.Accept, /^application\/x-google-protobuf,/);
});

test('a feed served base64-encoded (the JSON answer of the gateway) is an error, never "Normal"', async () => {
  const body = Buffer.from(alertsFeed([], NOW)).toString('base64');
  stubFetch({ [ALERTS]: { status: 200, body, headers: { 'Content-Type': 'application/json' } } });
  await assert.rejects(fetchLineStatus(normalizeConfig(), { now: NOW_MS }), /Malformed|wire type/);
});

test('the message of a line is bounded, cut at a word', () => {
  const long = Array.from({ length: 4000 }, (_, index) => `word${index}`).join(' ');
  const status = read([lineAlert('GAW', long)]);
  const message = status.lines.find((line) => line.id === 'GAW').message;
  assert.ok(message.length <= MAX_MESSAGE, `length ${message.length}`);
  assert.ok(message.length > MAX_MESSAGE - 20);
  assert.ok(message.endsWith('…'));
  assert.match(message.slice(0, -1), /word\d+$/);
  assert.equal(boundMessage('short'), 'short');
  assert.equal(boundMessage('x'.repeat(MAX_MESSAGE)), 'x'.repeat(MAX_MESSAGE));
  assert.equal(boundMessage('x'.repeat(MAX_MESSAGE + 1)).length, MAX_MESSAGE);
});
