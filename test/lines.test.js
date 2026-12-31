// -----------------------------------------------------------------------------
// The train and tram line status, from the Adelaide GTFS-Realtime service alerts.
// -----------------------------------------------------------------------------

import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyAlert,
  fetchLineStatus,
  boundMessage,
  clearLineStatusMemory,
  isActive,
  UNTRUSTED_HEADER_READS,
  MAX_MESSAGE,
  LINE_STATUS,
  parseAlerts,
  pickText,
} from '../src/api/lines.js';
import { clearRealtimeCache, RealtimeApiError } from '../src/api/realtime.js';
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

beforeEach(() => {
  clearRealtimeCache();
  clearLineStatusMemory();
});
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
    clearLineStatusMemory();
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
  await assert.rejects(fetchLineStatus(normalizeConfig(), { now: NOW_MS }), (err) => {
    assert.ok(err instanceof RealtimeApiError);
    assert.match(err.userMessage.fr, /JSON au lieu de GTFS-Realtime/);
    return true;
  });
  // The same bytes without the JSON type still never read as "Normal".
  restoreFetch();
  stubFetch({ [ALERTS]: { status: 200, body } });
  await assert.rejects(fetchLineStatus(normalizeConfig(), { now: NOW_MS }), /Malformed|wire type/);
});

// --- Review r1: daylight saving changes, untrusted headers, entities ----------

// The Adelaide changes, at 03:00 local: +9:30 -> +10:30 (2026-10-04, 2027-10-03),
// +10:30 -> +9:30 (2027-04-04).
const SWITCHES = [
  ['2026-10-04 forward', Date.UTC(2026, 9, 3, 16, 30) / 1000],
  ['2027-04-04 back', Date.UTC(2027, 3, 3, 16, 30) / 1000],
  ['2027-10-03 forward', Date.UTC(2027, 9, 2, 16, 30) / 1000],
];

test('around every Adelaide clock change, a header 0 to 15 min old reads as it is', () => {
  const { alertsTimestamp } = NETWORK.realtime;
  for (const [name, change] of SWITCHES) {
    assert.notEqual(
      zoneOffsetSeconds(TIME_ZONE, change - 60),
      zoneOffsetSeconds(TIME_ZONE, change + 60),
      `${name}: no change`,
    );
    // Read from 20 min before the change to 20 min after, every minute.
    for (let read = change - 20 * 60; read <= change + 20 * 60; read += 60) {
      for (let age = 0; age <= 15 * 60; age += 30) {
        const written = read - age;
        // The local wall clock of the writer, as if it were UTC.
        const local = written + zoneOffsetSeconds(TIME_ZONE, written);
        // The repeated hour after the return to winter time (02:00-03:00 local
        // twice): both instants fit, the oldest is taken, never a younger one.
        const repeated = written >= change && written < change + 3600 && name.includes('back');
        assert.equal(
          alertsTimestamp(local, read),
          repeated ? written - 3600 : written,
          `${name}, read ${read}, age ${age}`,
        );
        // A feed fixed to true UTC is kept as it is.
        assert.equal(alertsTimestamp(written, read), written, `${name} UTC, age ${age}`);
      }
    }
  }
});

test('a frozen header written near a clock change is never made younger (review r2, I1)', async () => {
  const { alertsTimestamp } = NETWORK.realtime;
  // As fetchLineStatus judges it: 30 min old at most, 5 min ahead at most.
  const live = (ts, read) => read - ts <= 30 * 60 && ts - read <= 5 * 60;
  for (const [name, change] of SWITCHES) {
    for (let written = change - 15 * 60; written <= change + 15 * 60; written += 5 * 60) {
      const header = written + zoneOffsetSeconds(TIME_ZONE, written);
      const repeated = written >= change && written < change + 3600 && name.includes('back');
      for (let age = 0; age <= 180 * 60; age += 5 * 60) {
        const read = written + age;
        const ts = alertsTimestamp(header, read);
        const where = `${name}, written ${written - change} s from the change, age ${age / 60} min`;
        // Alive if and only if 30 min old at most, but for the repeated hour,
        // which cannot be told from the hour before (the oldest is kept).
        if (!repeated) assert.equal(live(ts, read), age <= 30 * 60, where);
        else assert.ok(!live(ts, read) || age <= 30 * 60, where);
        // Never younger than it is: a header judged live is one that is.
        if (live(ts, read)) assert.ok(age <= 30 * 60 || repeated, where);
      }
      // The whole read, on a few ages: a frozen header is never "Normal" past 30 min.
      for (const age of [20 * 60, 40 * 60, 60 * 60, 80 * 60]) {
        clearLineStatusMemory();
        restoreFetch();
        stubFetch({ [ALERTS]: alertsFeed([lineAlert('GAW')], header) });
        const status = await fetchLineStatus(normalizeConfig(), { now: (written + age) * 1000 });
        if (age > 30 * 60)
          assert.equal(statuses(status).GAW, LINE_STATUS.UNKNOWN, `${name} ${age}`);
      }
    }
  }
});

test('the day of a clock change, the lines read normally, local or true UTC header', async () => {
  for (const [name, change] of SWITCHES) {
    for (const [read, age] of [
      [change + 5 * 60, 10 * 60],
      [change + 14 * 60, 15 * 60],
      [change - 60, 14 * 60],
    ]) {
      const written = read - age;
      for (const header of [written + zoneOffsetSeconds(TIME_ZONE, written), written]) {
        restoreFetch();
        stubFetch({ [ALERTS]: alertsFeed([lineAlert('GAW')], header) });
        const status = await fetchLineStatus(normalizeConfig(), { now: read * 1000 });
        assert.equal(statuses(status).GAW, LINE_STATUS.DISRUPTED, `${name}, read ${read}`);
        assert.equal(status.timestamp, written);
      }
    }
  }
});

test('an untrusted header says why on every line, then fails after 3 reads in a row', async () => {
  const config = normalizeConfig({ language: 'fr' });
  const read = (header) => {
    restoreFetch();
    stubFetch({ [ALERTS]: alertsFeed([lineAlert('GAW')], header) });
    return fetchLineStatus(config, { now: NOW_MS });
  };
  assert.equal(UNTRUSTED_HEADER_READS, 3);
  const stale = await read(NOW - 40 * 60);
  for (const line of stale.lines) {
    assert.equal(line.status, LINE_STATUS.UNKNOWN);
    // No minutes: the message stays on screen when the reads fail.
    assert.match(line.message, /n’est plus mis à jour : état des lignes inconnu/);
  }
  const ahead = await read(NOW + 20 * 60);
  assert.match(ahead.lines[0].message, /daté dans le futur/);
  await assert.rejects(read(NOW - 40 * 60), (err) => {
    assert.ok(err instanceof RealtimeApiError);
    assert.match(err.userMessage.en, /not been updated for 40 min/);
    assert.match(err.userMessage.fr, /état des lignes inconnu/);
    assert.doesNotMatch(err.lastingMessage.fr, /\d/);
    return true;
  });
  // A good header resets the count.
  assert.equal(statuses(await read(NOW - 60)).GAW, LINE_STATUS.DISRUPTED);
  assert.equal((await read(NOW - 40 * 60)).lines[0].status, LINE_STATUS.UNKNOWN);
  // English when the user reads English.
  clearLineStatusMemory();
  restoreFetch();
  stubFetch({ [ALERTS]: alertsFeed([], NOW - 40 * 60) });
  const english = await fetchLineStatus(normalizeConfig(), { now: NOW_MS });
  assert.match(english.lines[0].message, /^The Adelaide GTFS alerts feed is no longer updated/);
});

test('HTML entities, named and numeric, are read; a body is cut at 20,000 characters', () => {
  assert.equal(
    htmlToText(
      'a &ndash; b &mdash; &ldquo;c&rdquo; &lsquo;d&rsquo; e&hellip; f&#8217;s &#x2019; &#39;',
    ),
    "a – b — “c” ‘d’ e… f’s ’ '",
  );
  assert.equal(htmlToText('&#0; &#x110000; &bogus;'), '&#0; &#x110000; &bogus;');
  const cut = htmlToText(`${'x'.repeat(20_000)}TAIL`);
  assert.equal(cut.length, 20_000);
  assert.ok(!cut.includes('TAIL'));
});

test('an alert with NO_EFFECT leaves its line running', () => {
  const status = read([lineAlert('GAW', 'Informational only', { effect: 10, severity: 4 })]);
  assert.equal(statuses(status).GAW, LINE_STATUS.NORMAL);
  assert.equal(status.lines.find((line) => line.id === 'GAW').message, '');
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
