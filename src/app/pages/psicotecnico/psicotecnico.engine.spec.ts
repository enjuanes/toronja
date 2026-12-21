import { GAME_SECONDS, LANE_CENTER, PsicotecnicoEngine } from './psicotecnico.engine';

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
});
