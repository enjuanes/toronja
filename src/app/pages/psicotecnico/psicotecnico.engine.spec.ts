import {
  BALL_SPEED,
  BALL_Y,
  GAME_SECONDS,
  LANE_CENTER,
  PsicotecnicoEngine,
  ROAD_SPEED_END,
  Side,
} from './psicotecnico.engine';

/** Deterministic random numbers, so two engines build the same road. */
function seeded(seed: number): () => number {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

/** Plays `seconds` of game at a given refresh rate, steering both balls with a fixed input. */
function play(refreshRate: number, seconds: number, input = { left: 0.5, right: -0.3 }) {
  const engine = new PsicotecnicoEngine(seeded(42));
  engine.reset();
  const frames = Math.round(seconds * refreshRate);
  for (let i = 0; i < frames; i++) engine.advance(1 / refreshRate, input);
  return engine;
}

describe('PsicotecnicoEngine', () => {
  it('moves at the same speed whatever the refresh rate', () => {
    const reference = play(60, 10);
    for (const refreshRate of [30, 120, 144, 240]) {
      const engine = play(refreshRate, 10);
      expect(engine.distance).toBeCloseTo(reference.distance, 0);
      expect(engine.ballX.left).toBeCloseTo(reference.ballX.left, 0);
      expect(engine.ballX.right).toBeCloseTo(reference.ballX.right, 0);
      expect(engine.elapsed).toBeCloseTo(reference.elapsed, 1);
    }
  });

  it('ends after the game length and stops advancing', () => {
    const engine = play(60, GAME_SECONDS + 5);
    expect(engine.finished).toBe(true);
    expect(engine.timeLeft).toBe(0);
    expect(engine.elapsed).toBeCloseTo(GAME_SECONDS, 5);
  });

  it('starts on a straight road with both balls on their tracks', () => {
    const engine = new PsicotecnicoEngine(seeded(7));
    engine.reset();
    expect(engine.ballX.left).toBeCloseTo(LANE_CENTER.left, 5);
    expect(engine.ballX.right).toBeCloseTo(LANE_CENTER.right, 5);
    expect(engine.isOutside('left')).toBe(false);
    expect(engine.isOutside('right')).toBe(false);
  });

  it('counts time outside when a ball leaves its track', () => {
    const engine = play(60, 3, { left: -1, right: 0 });
    expect(engine.isOutside('left')).toBe(true);
    expect(engine.timeOutside).toBeGreaterThan(1);
  });

  it('treats a long hitch as a pause instead of jumping ahead', () => {
    const engine = new PsicotecnicoEngine(seeded(1));
    engine.reset();
    engine.advance(5, { left: 0, right: 0 });
    expect(engine.elapsed).toBeLessThanOrEqual(0.1);
  });

  /** Track offsets from the lane centre every 5 units over a whole game's road. */
  function sampleTrack(seed: number, side: Side): number[] {
    const engine = new PsicotecnicoEngine(seeded(seed));
    engine.reset();
    const offsets: number[] = [];
    for (let distance = 1500; distance < 8000; distance += 5) {
      engine.distance = distance;
      offsets.push(engine.trackCenter(side, BALL_Y) - LANE_CENTER[side]);
    }
    return offsets;
  }

  function correlation(a: number[], b: number[]): number {
    const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;
    const ma = mean(a);
    const mb = mean(b);
    let cov = 0;
    let va = 0;
    let vb = 0;
    for (let i = 0; i < a.length; i++) {
      cov += (a[i] - ma) * (b[i] - mb);
      va += (a[i] - ma) ** 2;
      vb += (b[i] - mb) ** 2;
    }
    return cov / Math.sqrt(va * vb);
  }

  it('draws a different track in each lane', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const left = sampleTrack(seed, 'left');
      const right = sampleTrack(seed, 'right');
      // Not the same shape, nor the same shape shifted ahead or behind.
      for (const shift of [0, 20, 40, 60, 80, 100]) {
        expect(
          Math.abs(correlation(left.slice(shift), right.slice(0, right.length - shift)))
        ).toBeLessThan(0.75);
        expect(
          Math.abs(correlation(left.slice(0, left.length - shift), right.slice(shift)))
        ).toBeLessThan(0.75);
      }
    }
  });

  it('never curves more sharply than a ball can follow at top speed', () => {
    const maxSlope = BALL_SPEED / ROAD_SPEED_END;
    for (let seed = 1; seed <= 20; seed++) {
      for (const side of ['left', 'right'] as const) {
        const offsets = sampleTrack(seed, side);
        for (let i = 1; i < offsets.length; i++) {
          expect(Math.abs(offsets[i] - offsets[i - 1]) / 5).toBeLessThan(maxSlope);
        }
      }
    }
  });

  it('moves a ball straight away on touch', () => {
    const engine = new PsicotecnicoEngine(seeded(3));
    engine.reset();
    const before = engine.ballX.right;
    engine.nudge('right', 15);
    expect(engine.ballX.right).toBeCloseTo(before + 15, 5);
  });
});
