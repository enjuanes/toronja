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
const ROAD_SPEED_START = 110;
export const ROAD_SPEED_END = 145;
/** Lateral speed of a ball at full input, in units per second. */
export const BALL_SPEED = 215;

/** Furthest a track's centre strays from its lane centre, in units. */
const AMPLITUDE = 70;
/** Distance with a straight road at the start, and distance over which curves fade in. */
const STRAIGHT_DISTANCE = BALL_Y + 120;
const CURVE_FADE_IN_DISTANCE = 450;

/**
 * Each track runs through random waypoints, joined by a smooth curve. Each lane draws
 * its own waypoints from its own random sequence, so the two tracks never mirror each
 * other: that is the whole challenge.
 */
const WAYPOINT_GAP_MIN = 110;
const WAYPOINT_GAP_MAX = 230;
/** Steepest change between two waypoints (sideways units per unit ahead): keeps every curve followable. */
const MAX_WAYPOINT_SLOPE = 0.9;

/** Simulation step: small enough that high refresh-rate screens stay smooth. */
export const FIXED_STEP = 1 / 240;
/** Longest frame the engine catches up on; a longer hitch just pauses the game. */
const MAX_FRAME_SECONDS = 0.1;
const TOTAL_STEPS = Math.round(GAME_SECONDS / FIXED_STEP);

/** Small seeded generator (mulberry32), so each lane has its own reproducible sequence. */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One lane's track: random waypoints along the road, created as the road advances. */
class LanePath {
  /** Distance along the road of each waypoint, increasing. */
  private readonly along: number[] = [-1000, 0];
  /** Sideways offset from the lane centre at each waypoint. */
  private readonly offset: number[] = [0, 0];

  constructor(private readonly random: () => number) {}

  /** Sideways offset of the track's centre at a distance along the road. */
  offsetAt(along: number): number {
    this.extendTo(along);
    // Segment i holds `along`: along[i] <= along < along[i + 1]
    let low = 0;
    let high = this.along.length - 2;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (this.along[mid] <= along) low = mid;
      else high = mid - 1;
    }
    return this.hermite(low, along);
  }

  private extendTo(along: number): void {
    // Two waypoints beyond `along`, as the curve's slope there looks one point ahead.
    while (this.along[this.along.length - 2] <= along) {
      const lastAlong = this.along[this.along.length - 1];
      const lastOffset = this.offset[this.offset.length - 1];
      const gap = WAYPOINT_GAP_MIN + (WAYPOINT_GAP_MAX - WAYPOINT_GAP_MIN) * this.random();
      const reach = MAX_WAYPOINT_SLOPE * gap;
      const min = Math.max(-AMPLITUDE, lastOffset - reach);
      const max = Math.min(AMPLITUDE, lastOffset + reach);
      this.along.push(lastAlong + gap);
      this.offset.push(min + (max - min) * this.random());
    }
  }

  /** Cubic Hermite curve on segment i, with Catmull-Rom style slopes: smooth, no overshoot spikes. */
  private hermite(i: number, along: number): number {
    const a0 = this.along[i];
    const a1 = this.along[i + 1];
    const gap = a1 - a0;
    const slope = (j: number) => {
      const before = Math.max(j - 1, 0);
      const after = Math.min(j + 1, this.along.length - 1);
      return (this.offset[after] - this.offset[before]) / (this.along[after] - this.along[before]);
    };
    const t = Math.min(1, Math.max(0, (along - a0) / gap));
    const t2 = t * t;
    const t3 = t2 * t;
    return (
      (2 * t3 - 3 * t2 + 1) * this.offset[i] +
      (t3 - 2 * t2 + t) * gap * slope(i) +
      (-2 * t3 + 3 * t2) * this.offset[i + 1] +
      (t3 - t2) * gap * slope(i + 1)
    );
  }
}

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

  private paths: Record<Side, LanePath> = {
    left: new LanePath(seededRandom(1)),
    right: new LanePath(seededRandom(2)),
  };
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
    const seed = () => Math.floor(this.random() * 4294967296);
    this.paths = {
      left: new LanePath(seededRandom(seed())),
      right: new LanePath(seededRandom(seed())),
    };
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
    const strength = fade * fade * (3 - 2 * fade);
    return LANE_CENTER[side] + strength * this.paths[side].offsetAt(along);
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

  /** Moves a ball straight by `units` sideways: touch control follows the finger directly. */
  nudge(side: Side, units: number): void {
    if (this.finished) return;
    this.placeBall(side, this.ballX[side] + units);
  }

  private moveBall(side: Side, axis: number): void {
    this.placeBall(
      side,
      this.ballX[side] + Math.max(-1, Math.min(1, axis)) * BALL_SPEED * FIXED_STEP
    );
  }

  private placeBall(side: Side, x: number): void {
    const [min, max] = LANE_LIMITS[side];
    this.ballX[side] = Math.max(min + BALL_RADIUS, Math.min(max - BALL_RADIUS, x));
  }
}
