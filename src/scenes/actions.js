// -----------------------------------------------------------------------------
// Scene actions (manifest `scene_actions`, Gladys >= 5.1.0).
//
// An operation a scene author places in a scene, whose outputs the following
// actions can read — "when I leave home, tell me when the next 99 comes", "at
// 7:30, send me the status of the Expo Line". Each one does a FRESH read:
// a scene runs at a moment the author chose, and handing it the reading of the
// last poll (up to an interval old) would answer a question nobody asked.
//
// Throwing fails this action only: the scene logs it and continues. An empty
// board is not a failure, it is an answer (count = 0), unless the list may miss
// departures: then it is not known, and the action fails. A stop unknown or removed is no
// failure either: the summary says why, and the numbers are empty (count included).
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { findSelectedBlueprint, linesBlueprint } from '../devices/index.js';
import { DEVICE_TYPE as STOP_TYPE, formatSummary } from '../devices/stop.js';
import { STATUS_LABELS } from '../devices/lineStatus.js';
import { recordReading } from '../devices/readings.js';
import { ROUTES_MISSING } from '../api/board.js';
import { normalizeRoute, shownRoute } from '../api/stops.js';
import { DeparturesUnavailableError } from '../api/transitous.js';
import { NETWORK } from '../network.js';
import { timingOf } from './triggers.js';

const logger = createLogger({ name: 'scenes' });

/** Keys of the `scene_actions` declared in the manifest. Never rename one. */
export const SCENE_ACTION_KEYS = {
  GET_NEXT_DEPARTURES: 'get_next_departures',
  GET_LINE_STATUS: 'get_line_status',
};

/**
 * Turn an error that carries an explanation into a plain one the scene log can show, in
 * the language of the user: never the status of an HTTP answer.
 */
function rethrowReadable(err, language) {
  if (err?.userMessage) {
    throw new Error(err.userMessage[language], { cause: err });
  }
  throw err;
}

/** One fresh read of a device, remembered. */
async function freshReading(blueprint, config) {
  try {
    const reading = await blueprint.read(config);
    recordReading(blueprint.key, reading);
    return reading;
  } catch (err) {
    return rethrowReadable(err, config.language);
  }
}

const RAW_SCENE_ACTIONS = {
  async [SCENE_ACTION_KEYS.GET_NEXT_DEPARTURES](gladys, { fields, config }) {
    let blueprint;
    try {
      blueprint = findSelectedBlueprint(gladys, fields.stop, config, STOP_TYPE);
    } catch (err) {
      rethrowReadable(err, config.language);
    }
    let board;
    try {
      board = await freshReading(blueprint, config);
    } catch (err) {
      if (!(err.cause instanceof DeparturesUnavailableError)) throw err;
      logger.warn(`Next departures of ${fields.stop}: ${err.cause.message}`);
      return {
        route: '',
        minutes: null,
        ...timingOf(undefined),
        following_minutes: null,
        following_realtime: null,
        summary: err.cause.summary[config.language],
        count: null,
      };
    }
    const route = normalizeRoute(fields.route);
    const departures = route
      ? board.departures.filter((departure) => normalizeRoute(departure.route) === route)
      : board.departures;
    // The route asked for may be one nobody names yet.
    const unnamed = route !== '' && board.departures.some((departure) => !departure.route);
    const incomplete = board.incomplete ?? (unnamed ? ROUTES_MISSING.partial : null);
    if (departures.length === 0 && incomplete) throw new Error(incomplete[config.language]);
    const [next, following] = departures;
    return {
      route: next ? shownRoute(next) : '',
      minutes: next?.minutes ?? null,
      ...timingOf(next, config.language),
      following_minutes: following?.minutes ?? null,
      following_realtime: following?.realtime ?? null,
      summary: formatSummary(
        departures.slice(0, config.max_departures),
        config.language,
        incomplete,
        board.realtimeDown,
      ),
      count: departures.length,
    };
  },

  async [SCENE_ACTION_KEYS.GET_LINE_STATUS](gladys, { fields, config }) {
    let blueprint;
    try {
      blueprint = linesBlueprint(config);
    } catch (err) {
      rethrowReadable(err, config.language);
    }
    const status = await freshReading(blueprint, config);
    const line = status.lines.find((candidate) => candidate.id === String(fields.line ?? ''));
    if (!line) {
      throw new Error(`Unknown line "${fields.line}"`);
    }
    return {
      line_name: line.name[config.language],
      status: line.status,
      status_label: STATUS_LABELS[line.status][config.language],
      message: line.message,
      normal: line.status === 'normal',
    };
  },
};

/** The scene actions of the features this network has: no line, no line action. */
export const SCENE_ACTIONS = Object.fromEntries(
  Object.entries(RAW_SCENE_ACTIONS).filter(
    ([key]) => key !== SCENE_ACTION_KEYS.GET_LINE_STATUS || NETWORK.lines.length > 0,
  ),
);
