import {
  AnticipacionEngine,
  FEEDBACK_SECONDS,
  GOAL_Y,
  MISS_AFTER_SECONDS,
  READY_SECONDS,
  START_Y,
  TRIALS,
} from './anticipacion.engine';

/** A hair past a phase boundary, so float rounding in the sums never lands just short of it. */
const EPSILON = 1e-9;

function seeded(seed: number): () => number {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

/** Starts a game at t = 0 and waits until the first ball starts moving. */
function moving(seed = 1): AnticipacionEngine {
  const engine = new AnticipacionEngine(seeded(seed));
  engine.start(0);
  engine.update(READY_SECONDS);
  expect(engine.phase).toBe('moving');
  return engine;
}

describe('AnticipacionEngine', () => {
  it('measures how early or late a press is against the real arrival time', () => {
    const engine = moving();
    const arrival = READY_SECONDS + engine.arrivalSeconds;
    expect(engine.press(arrival + 0.12)).toBe(true);
    expect(engine.lastResult?.error).toBeCloseTo(0.12, 6);

    const next = arrival + 0.12 + FEEDBACK_SECONDS + EPSILON;
    engine.update(next);
    engine.update(next + READY_SECONDS);
    const start = next + READY_SECONDS;
    engine.press(start + engine.arrivalSeconds - 0.3);
    expect(engine.lastResult?.error).toBeCloseTo(-0.3, 6);
    expect(engine.meanAbsError).toBeCloseTo(0.21, 6);
  });

  it('does not depend on how often it is updated', () => {
    const coarse = moving(5);
    const fine = moving(5);
    const pressAt = READY_SECONDS + coarse.arrivalSeconds - 0.05;
    for (let t = READY_SECONDS; t < pressAt; t += 1 / 30) coarse.update(t);
    for (let t = READY_SECONDS; t < pressAt; t += 1 / 144) fine.update(t);
    coarse.press(pressAt);
    fine.press(pressAt);
    expect(coarse.lastResult?.error).toBeCloseTo(fine.lastResult!.error, 9);
  });

  it('ignores presses before the ball moves and counts a missing press as a miss', () => {
    const engine = new AnticipacionEngine(seeded(2));
    engine.start(0);
    expect(engine.press(0.5)).toBe(false);
    engine.update(READY_SECONDS);
    engine.update(READY_SECONDS + engine.arrivalSeconds + MISS_AFTER_SECONDS + 0.01);
    expect(engine.phase).toBe('feedback');
    expect(engine.lastResult?.missed).toBe(true);
    expect(engine.lastResult?.error).toBe(MISS_AFTER_SECONDS);
  });

  it('plays every trial and then finishes', () => {
    const engine = new AnticipacionEngine(seeded(3));
    engine.start(0);
    let now = 0;
    for (let i = 0; i < TRIALS; i++) {
      now += READY_SECONDS + EPSILON;
      engine.update(now);
      now += engine.arrivalSeconds;
      engine.press(now);
      now += FEEDBACK_SECONDS + EPSILON;
      engine.update(now);
    }
    expect(engine.phase).toBe('done');
    expect(engine.results.length).toBe(TRIALS);
    expect(engine.meanAbsError).toBeCloseTo(0, 6);
  });

  it('mixes speeds and tunnel sizes, always showing the ball for a second first', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const engine = new AnticipacionEngine(seeded(seed));
      engine.start(0);
      const speeds = engine.trials.map((trial) => trial.speed);
      expect(Math.max(...speeds) / Math.min(...speeds)).toBeGreaterThan(1.8);
      for (const trial of engine.trials) {
        const visible = GOAL_Y - trial.tunnelLength - START_Y;
        expect(visible / trial.speed).toBeGreaterThanOrEqual(0.999);
      }
      const tunnels = engine.trials.map((trial) => trial.tunnelLength);
      expect(Math.max(...tunnels) - Math.min(...tunnels)).toBeGreaterThan(40);
    }
  });

  it('has two or three especially slow trials with long tunnels, in a random order', () => {
    const orders = new Set<string>();
    for (let seed = 1; seed <= 30; seed++) {
      const engine = new AnticipacionEngine(seeded(seed * 7_654_321));
      engine.start(0);
      const slow = engine.trials.filter((trial) => trial.speed < 80);
      expect(slow.length).toBeGreaterThanOrEqual(2);
      expect(slow.length).toBeLessThanOrEqual(3);
      for (const trial of slow) {
        expect(trial.tunnelLength).toBeGreaterThanOrEqual(250);
        // Hidden long enough to be hard, but not endless.
        expect(trial.tunnelLength / trial.speed).toBeLessThan(6.5);
      }
      orders.add(engine.trials.map((trial) => (trial.speed < 80 ? 'S' : 'n')).join(''));
    }
    expect(orders.size).toBeGreaterThan(10);
  });
});
