import { systemClock } from '../lib/clock.js';
import { NOT_ANSWERED } from '../lib/comparison.js';

export const IDLE_LIMIT_MS = 180_000;

export function createComparisonRunner({ createLane, clipFor, onTurn, onResult, onChange, onIdleEnd, clock = systemClock }) {
  const lanes = new Map();
  let retired = [];
  let current = null;
  let isStopping = false;
  let idleTimer = null;

  function laneOf(profile) {
    if (!lanes.has(profile.id)) lanes.set(profile.id, createLane(profile));
    return lanes.get(profile.id);
  }

  function isConnected() {
    return [...lanes.values()].some((lane) => lane.phase() !== 'idle');
  }

  function endLanes({ immediate = false } = {}) {
    clock.clearTimeout(idleTimer);
    for (const lane of lanes.values()) lane.end({ immediate });
    if (!immediate) return;
    for (const lane of retired) lane.end({ immediate });
    retired = [];
    lanes.clear();
  }

  function endIdleLanes() {
    if (!isConnected()) return;
    endLanes();
    onIdleEnd();
  }

  function retireLane(profileId) {
    const lane = lanes.get(profileId);
    if (!lane) return;
    lanes.delete(profileId);
    lane.retire();
    retired = [...retired, lane].filter(({ isOpen }) => isOpen());
  }

  function retireLanes() {
    clock.clearTimeout(idleTimer);
    for (const profileId of [...lanes.keys()]) retireLane(profileId);
  }

  async function askEach(turns, profiles) {
    for (const [turnIndex, turn] of turns.entries()) {
      if (isStopping) return;
      onTurn(turn);
      const clip = await clipFor(turn);
      for (const [position, profile] of profiles.entries()) {
        if (isStopping) {
          onResult({ turn, profile, result: NOT_ANSWERED });
          continue;
        }
        const lane = laneOf(profile);
        current = { turn, turnIndex, profile, position, profileCount: profiles.length, lane };
        onChange();
        onResult({ turn, profile, result: await lane.ask({ text: turn.text, clip }) });
      }
    }
  }

  async function ask({ turns, profiles }) {
    if (current) return false;
    clock.clearTimeout(idleTimer);
    isStopping = false;
    current = { turn: turns[0], turnIndex: 0, profile: null, position: 0, profileCount: profiles.length, lane: null };
    try {
      await askEach(turns, profiles);
    } finally {
      current = null;
      if (isConnected()) idleTimer = clock.setTimeout(endIdleLanes, IDLE_LIMIT_MS);
      onChange();
    }
    return true;
  }

  function skip() {
    current?.lane?.skip();
  }

  function stop() {
    isStopping = true;
    skip();
  }

  return {
    ask,
    skip,
    stop,
    endLanes,
    retireLane,
    retireLanes,
    current: () => current,
    isBusy: () => current !== null,
    isConnected,
    phaseOf: (profileId) => lanes.get(profileId)?.phase() ?? 'idle',
    answerSoFar: (profileId) => lanes.get(profileId)?.answerSoFar() ?? '',
  };
}
