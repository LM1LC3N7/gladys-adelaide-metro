// -----------------------------------------------------------------------------
// The status of the rapid transit lines, from the operator's GTFS-Realtime
// service alerts (read with the user's key), or from its own alerts API
// translated to the same shape (`NETWORK.realtime.lineAlerts`).
//
// A service alerts feed lists what is wrong, not what is fine: a line no
// active alert names runs normally. An alert counts for a line when one of its
// informed entities names the line's route WITHOUT a stop — an alert naming a
// stop of the line is about that station (an elevator, an entrance, a bus
// bay), and a line running with one closed entrance is running. Accessibility
// alerts (elevators, escalators) are left out for the same reason.
//
// The status is read from the alert's effect: no service, reduced service and
// significant delays are a disruption; a detour, a modified service or any
// other effect is a notice worth showing, not an alarm.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { RealtimeApiError, readFeed, readJson, STALE_FEED_SECONDS } from './realtime.js';
import {
  ALERT_EFFECT,
  ALERT_SEVERITY,
  decodeAlerts,
  GtfsRealtimeDecodeError,
} from './gtfsRealtime.js';
import { NETWORK } from '../network.js';

const logger = createLogger({ name: 'lines' });

/** The lines of the device, from src/network.js. Never rename an id. */
export const LINES = NETWORK.lines;

/** What a line can be doing, from the integration's point of view. */
export const LINE_STATUS = {
  NORMAL: 'normal',
  DISRUPTED: 'disrupted',
  NOTICE: 'notice',
  UNKNOWN: 'unknown',
};

const DISRUPTING_EFFECTS = new Set([
  ALERT_EFFECT.NO_SERVICE,
  ALERT_EFFECT.REDUCED_SERVICE,
  ALERT_EFFECT.SIGNIFICANT_DELAYS,
]);

/**
 * The text of a translated field, in the wanted language, else in English,
 * else in any language at all (a feed may leave the language unset).
 *
 * @param {{ language?: string, text?: string }[] | undefined} texts
 * @param {string} language
 * @returns {string}
 */
export function pickText(texts, language) {
  const list = Array.isArray(texts) ? texts : [];
  const byLanguage = (lang) =>
    list.find((entry) => entry?.language?.toLowerCase().startsWith(lang) && entry.text)?.text;
  return String(
    byLanguage(language) ?? byLanguage('en') ?? list.find((entry) => entry?.text)?.text ?? '',
  ).trim();
}

/**
 * Whether an alert applies now. A missing bound is open, and no period at all
 * means "until removed from the feed".
 * @param {{ activePeriods?: { start?: number, end?: number }[] }} alert
 * @param {number} nowSeconds
 */
export function isActive(alert, nowSeconds) {
  const periods = alert?.activePeriods ?? [];
  if (periods.length === 0) return true;
  return periods.some(
    (period) =>
      (!period.start || period.start <= nowSeconds) && (!period.end || period.end >= nowSeconds),
  );
}

/**
 * The status an alert describes.
 * @param {{ effect?: number, severity?: number }} alert
 * @returns {string} a LINE_STATUS value
 */
export function classifyAlert(alert) {
  if (DISRUPTING_EFFECTS.has(alert?.effect) || alert?.severity === ALERT_SEVERITY.SEVERE) {
    return LINE_STATUS.DISRUPTED;
  }
  return LINE_STATUS.NOTICE;
}

// The worst status wins when a line has several alerts.
const SEVERITY = {
  [LINE_STATUS.UNKNOWN]: 0,
  [LINE_STATUS.NORMAL]: 1,
  [LINE_STATUS.NOTICE]: 2,
  [LINE_STATUS.DISRUPTED]: 3,
};

/**
 * How far ahead of the local clock an alerts header may read (clocks drift a
 * little): beyond, the status is unknown.
 */
export const FUTURE_FEED_SECONDS = 5 * 60;

/** The longest message published for a line. */
export const MAX_MESSAGE = 500;

/**
 * A message cut cleanly at a word within the limit, with an ellipsis.
 * @param {string} text
 */
export function boundMessage(text) {
  if (text.length <= MAX_MESSAGE) return text;
  const cut = text.slice(0, MAX_MESSAGE - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > MAX_MESSAGE / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/**
 * The status of every line out of a decoded alerts feed.
 *
 * @param {{ timestamp?: number, alerts: object[] }} feed
 * @param {{ language: string, now?: number }} options
 * @returns {{ timestamp: number | undefined,
 *   lines: { id: string, name: { en: string, fr: string }, status: string, message: string }[] }}
 */
export function parseAlerts(feed, { language, now = Date.now() }) {
  const nowSeconds = Math.floor(now / 1000);
  const lines = new Map(
    LINES.map((line) => [line.id, { ...line, status: LINE_STATUS.NORMAL, messages: [] }]),
  );
  const lineOfRoute = new Map(LINES.flatMap((line) => line.routeIds.map((id) => [id, line.id])));

  for (const alert of feed?.alerts ?? []) {
    if (alert.effect === ALERT_EFFECT.ACCESSIBILITY_ISSUE) continue;
    if (alert.effect === ALERT_EFFECT.NO_EFFECT) continue;
    if (!isActive(alert, nowSeconds)) continue;
    const affected = new Set(
      (alert.informedEntities ?? [])
        .filter((entity) => entity.routeId && !entity.stopId)
        .map((entity) => lineOfRoute.get(entity.routeId))
        .filter(Boolean),
    );
    if (affected.size === 0) continue;
    const status = classifyAlert(alert);
    const message =
      pickText(alert.headerText, language) || pickText(alert.descriptionText, language);
    for (const id of affected) {
      const line = lines.get(id);
      if (SEVERITY[status] > SEVERITY[line.status]) line.status = status;
      if (message && !line.messages.some((entry) => entry.text === message)) {
        line.messages.push({ status, text: message });
      }
    }
  }

  const result = [...lines.values()].map(({ messages, routeIds: _routeIds, ...line }) => ({
    ...line,
    // The message shown is the one of the status retained.
    message: boundMessage(
      messages
        .filter((entry) => entry.status === line.status)
        .map((entry) => entry.text)
        .join(' '),
    ),
  }));
  return { timestamp: feed?.timestamp, lines: result };
}

/**
 * Every line unknown, with the cause as its message (none by default).
 * @param {string} [message]
 */
export function unknownLines(message = '') {
  return LINES.map(({ routeIds: _routeIds, ...line }) => ({
    ...line,
    status: LINE_STATUS.UNKNOWN,
    message,
  }));
}

/**
 * Reads in a row whose alerts header could not be trusted (old, or ahead of
 * now) after which the read fails: the outage of src/devices/outage.js then
 * says it in the status line. Before, the lines show "Unknown" with the cause
 * as their message.
 */
export const UNTRUSTED_HEADER_READS = 3;
let untrustedHeaderReads = 0;

/** Forget the untrusted headers counted (configuration change, tests). */
export function clearLineStatusMemory() {
  untrustedHeaderReads = 0;
}

/**
 * Why a header is not trusted, in both languages.
 * @param {'stale' | 'ahead'} cause
 * @param {number} minutes
 */
function headerMessage(cause, minutes) {
  return cause === 'stale'
    ? {
        en: `The ${NETWORK.operator} alerts feed has not been updated for ${minutes} min: line status unknown.`,
        fr: `Le flux des alertes ${NETWORK.operator} n’est plus mis à jour depuis ${minutes} min : état des lignes inconnu.`,
      }
    : {
        en: `The ${NETWORK.operator} alerts feed is dated ${minutes} min in the future: line status unknown.`,
        fr: `Le flux des alertes ${NETWORK.operator} est daté de ${minutes} min dans le futur : état des lignes inconnu.`,
      };
}

/** The same without the minutes: the message of a line stays on screen for hours. */
const LASTING_HEADER_MESSAGE = {
  stale: {
    en: `The ${NETWORK.operator} alerts feed is no longer updated: line status unknown.`,
    fr: `Le flux des alertes ${NETWORK.operator} n’est plus mis à jour : état des lignes inconnu.`,
  },
  ahead: {
    en: `The ${NETWORK.operator} alerts feed is dated in the future: line status unknown.`,
    fr: `Le flux des alertes ${NETWORK.operator} est daté dans le futur : état des lignes inconnu.`,
  },
};

/**
 * Every line unknown because of the header, or, after
 * UNTRUSTED_HEADER_READS reads in a row, a failed read.
 * @param {'stale' | 'ahead'} cause
 * @param {number} seconds how far from now the header is
 * @param {number} timestamp
 * @param {string} language
 */
function untrustedHeader(cause, seconds, timestamp, language) {
  const minutes = Math.round(seconds / 60);
  const userMessage = headerMessage(cause, minutes);
  const lastingMessage = LASTING_HEADER_MESSAGE[cause];
  logger.warn(userMessage.en);
  untrustedHeaderReads += 1;
  if (untrustedHeaderReads >= UNTRUSTED_HEADER_READS) {
    throw new RealtimeApiError(`${NETWORK.operator} alerts header ${cause} by ${minutes} min`, {
      userMessage,
      lastingMessage,
    });
  }
  return { timestamp, lines: unknownLines(lastingMessage[language] ?? lastingMessage.en) };
}

/**
 * Decode a GTFS-Realtime alerts feed, refusing one that cannot be told from
 * "no alert": an empty body, or no header timestamp (the real feed without
 * any alert still carries its header, 15 bytes). Publishing those as
 * "Normal" would fire a false "restored" scene event.
 * @param {Uint8Array} buffer
 */
export function readAlertsFeed(buffer) {
  if (!buffer || buffer.length === 0) throw new GtfsRealtimeDecodeError('empty alerts feed');
  const feed = decodeAlerts(buffer);
  if (!Number.isInteger(feed.timestamp) || feed.timestamp <= 0) {
    throw new GtfsRealtimeDecodeError('alerts feed without a header timestamp');
  }
  return feed;
}

/**
 * Read the current status of the lines.
 *
 * @param {ReturnType<import('../config.js').normalizeConfig>} config
 * @param {{ now?: number }} [options]
 */
export async function fetchLineStatus(config, { now = Date.now() } = {}) {
  // An operator whose GTFS-Realtime alerts cannot tell the lines apart (the
  // TTC) has its own alerts read and translated by src/network.js.
  const { lineAlerts } = NETWORK.realtime;
  const feed = lineAlerts
    ? lineAlerts.parse(await readJson(config, lineAlerts.url, 'Alerts'))
    : readAlertsFeed(await readFeed(config, NETWORK.realtime.alertsUrl, 'Alerts'));
  // A feed whose header is old says nothing about now: an alert removed
  // since, or one added, would not show. Every line is unknown, never normal.
  const nowSeconds = Math.floor(now / 1000);
  if (!lineAlerts) {
    // Adelaide writes its wall clock in the header as if it were UTC.
    const { alertsTimestamp } = NETWORK.realtime;
    const timestamp = alertsTimestamp
      ? alertsTimestamp(feed.timestamp, nowSeconds)
      : feed.timestamp;
    const staleSeconds = NETWORK.realtime.alertsStaleSeconds ?? STALE_FEED_SECONDS;
    if (nowSeconds - timestamp > staleSeconds) {
      return untrustedHeader('stale', nowSeconds - timestamp, timestamp, config.language);
    }
    // A header still ahead of now once read is a clock nobody can trust: a
    // frozen feed would look fresh for hours.
    if (timestamp - nowSeconds > FUTURE_FEED_SECONDS) {
      return untrustedHeader('ahead', timestamp - nowSeconds, timestamp, config.language);
    }
    untrustedHeaderReads = 0;
    feed.timestamp = timestamp;
  }
  // Calgary Transit writes the effect and the title of its alerts in HTML.
  const { tidyAlerts } = NETWORK.realtime;
  const status = parseAlerts(tidyAlerts ? tidyAlerts(feed) : feed, {
    language: config.language,
    now,
  });
  logger.debug(`Lines: ${status.lines.map((line) => `${line.id}=${line.status}`).join(', ')}`);
  return status;
}
