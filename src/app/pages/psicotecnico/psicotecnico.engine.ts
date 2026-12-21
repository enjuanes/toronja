/**
 * Frame-rate independent engine for the psicotécnico game.
 *
 * Everything is expressed in logical units (the field is FIELD_WIDTH x FIELD_HEIGHT)
 * and in seconds, never in pixels or frames, so the game plays exactly the same on a
 * 60 Hz phone and on a 144 Hz monitor. The simulation advances in fixed steps of
 * FIXED_STEP seconds; the renderer only reads the state.
 */

export type Side = 'left' | 'right';

/** Logical size of the playing field. The canvas scales it to fit the screen. */
export const FIELD_WIDTH = 480;
export const FIELD_HEIGHT = 600;

/** Horizontal centre of each lane when the road is straight. */
export const LANE_CENTER: Record<Side, number> = {
  left: FIELD_WIDTH / 4,
  right: (FIELD_WIDTH * 3) / 4,
};
/** Each ball is kept inside its own half of the field. */
const LANE_LIMITS: Record<Side, [number, number]> = {
  left: [0, FIELD_WIDTH / 2],
  right: [FIELD_WIDTH / 2, FIELD_WIDTH],
};

export const TRACK_HALF_WIDTH = 40;
export const BALL_RADIUS = 11;
/** Vertical position of both balls; the road ahead is drawn above it. */
export const BALL_Y = FIELD_HEIGHT * 0.78;

export const GAME_SECONDS = 60;

/** Road speed in units per second: it ramps linearly from start to end of the game. */
const ROAD_SPEED_START = 95;
const ROAD_SPEED_END = 125;
/** Lateral speed of a ball at full input, in units per second. */
const BALL_SPEED = 175;

/** Maximum curve amplitude in units. */
const AMPLITUDE = 62;
/** Distance with a straight road at the start, and distance over which curves fade in. */
const STRAIGHT_DISTANCE = BALL_Y + 120;
const CURVE_FADE_IN_DISTANCE = 450;

// Three incommensurate frequencies so the path never repeats and looks organic.
const FREQUENCIES = [0.0095, 0.0221, 0.0389] as const;
const FREQUENCY_WEIGHTS = [0.55, 0.3, 0.15] as const;

/** Simulation step: small enough that high refresh-rate screens stay smooth. */
export const FIXED_STEP = 1 / 240;
/** Longest frame the engine catches up on; a longer hitch just pauses the game. */
const MAX_FRAME_SECONDS = 0.1;
const TOTAL_STEPS = Math.round(GAME_SECONDS / FIXED_STEP);

type Phases = [number, number, number];

export interface LaneInput {
  /** -1 (full left) … 1 (full right). */
  left: number;
  right: number;
}

export class PsicotecnicoEngine {
  /** Distance travelled by the road, in units. */
  distance = 0;
  /** Fixed steps simulated so far: an integer, so the game length never drifts. */
  private steps = 0;
  /** Seconds with at least one ball off its track. */
  timeOutside = 0;
  readonly ballX: Record<Side, number> = { left: LANE_CENTER.left, right: LANE_CENTER.right };

  private phases: Record<Side, Phases> = { left: [0, 0, 0], right: [0, 0, 0] };
  private pending = 0;

  constructor(private readonly random: () => number = Math.random) {}

  /** Simulated time played, in seconds. */
  get elapsed(): number {
    return this.steps * FIXED_STEP;
  }

  get finished(): boolean {
    return this.steps >= TOTAL_STEPS;
  }

  get timeLeft(): number {
    return Math.max(0, GAME_SECONDS - this.elapsed);
  }

  reset(): void {
    const phase = () => this.random() * Math.PI * 2;
    this.phases = { left: [phase(), phase(), phase()], right: [phase(), phase(), phase()] };
    this.distance = 0;
    this.steps = 0;
    this.timeOutside = 0;
    this.pending = 0;
    this.ballX.left = this.trackCenter('left', BALL_Y);
    this.ballX.right = this.trackCenter('right', BALL_Y);
  }

  /** Advances the game by the real time elapsed since the previous frame. */
  advance(frameSeconds: number, input: LaneInput): void {
    this.pending += Math.min(Math.max(frameSeconds, 0), MAX_FRAME_SECONDS);
    while (this.pending >= FIXED_STEP && !this.finished) {
      this.pending -= FIXED_STEP;
      this.step(input);
    }
  }

  isOutside(side: Side): boolean {
    return (
      Math.abs(this.ballX[side] - this.trackCenter(side, BALL_Y)) > TRACK_HALF_WIDTH - BALL_RADIUS
    );
  }

  /** Centre of a lane's track at a given screen row (0 = top of the field). */
  trackCenter(side: Side, y: number): number {
    const along = this.distance + (BALL_Y - y);
    const fade = Math.min(1, Math.max(0, (along - STRAIGHT_DISTANCE) / CURVE_FADE_IN_DISTANCE));
    const amplitude = AMPLITUDE * fade * fade * (3 - 2 * fade);
    const phases = this.phases[side];
    let offset = 0;
    for (let i = 0; i < FREQUENCIES.length; i++) {
      offset += FREQUENCY_WEIGHTS[i] * Math.sin(FREQUENCIES[i] * along + phases[i]);
    }
    return LANE_CENTER[side] + amplitude * offset;
  }

  private step(input: LaneInput): void {
    const progress = this.elapsed / GAME_SECONDS;
    this.distance +=
      (ROAD_SPEED_START + (ROAD_SPEED_END - ROAD_SPEED_START) * progress) * FIXED_STEP;
    this.moveBall('left', input.left);
    this.moveBall('right', input.right);
    if (this.isOutside('left') || this.isOutside('right')) {
      this.timeOutside += FIXED_STEP;
    }
    this.steps++;
  }

  private moveBall(side: Side, axis: number): void {
    const [min, max] = LANE_LIMITS[side];
    const x = this.ballX[side] + Math.max(-1, Math.min(1, axis)) * BALL_SPEED * FIXED_STEP;
    this.ballX[side] = Math.max(min + BALL_RADIUS, Math.min(max - BALL_RADIUS, x));
  }
}
