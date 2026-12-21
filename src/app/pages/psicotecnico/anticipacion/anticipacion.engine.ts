/**
 * Engine for the speed anticipation test.
 *
 * A ball rolls down a track at a constant speed and goes under a tunnel that ends at
 * the goal line. The player presses when they think the hidden ball reaches the goal.
 * Each trial has its own speed and tunnel length.
 *
 * Time comes from the caller in seconds on one clock (the page passes
 * performance.now() and the input events' timeStamp, which share it), so presses are
 * timed to the input event itself, not to the next frame, and the game runs the same at
 * any refresh rate.
 */

import { BALL_RADIUS, FIELD_HEIGHT } from '../psicotecnico.shared';

export const TRIALS = 8;

/** Where the ball starts and the goal line, as rows of the field (0 = top). */
export const START_Y = 40;
export const GOAL_Y = FIELD_HEIGHT - 70;

/** Ball speeds in units per second; each game spreads its normal trials across this range. */
const SPEED_MIN = 90;
const SPEED_MAX = 260;
/**
 * Each game also has a few especially slow trials, the hard ones: the ball stays hidden
 * for longer, so the speed has to be held in mind for longer.
 */
const SLOW_SPEED_MIN = 55;
const SLOW_SPEED_MAX = 72;
const SLOW_TRIALS_MIN = 2;
const SLOW_TRIALS_MAX = 3;
/** Slow trials get a long tunnel, from this length up to TUNNEL_MAX. */
const SLOW_TUNNEL_MIN = 250;
/** Tunnel lengths in units. */
const TUNNEL_MIN = 130;
const TUNNEL_MAX = 340;
/** The ball is always in sight for at least this long, so its speed can be judged. */
const MIN_VISIBLE_SECONDS = 1;

/** Pause with the ball at the start before it moves. */
export const READY_SECONDS = 1;
/** How long a trial's result shows before the next one. */
export const FEEDBACK_SECONDS = 1.6;
/** Without a press this long after the ball reaches the goal, the trial counts as missed. */
export const MISS_AFTER_SECONDS = 1.5;

export interface Trial {
  /** Units per second. */
  speed: number;
  /** Length of the tunnel, which ends at the goal line. */
  tunnelLength: number;
}

export interface TrialResult {
  /** Seconds from the ball reaching the goal to the press: negative is early, positive late. */
  error: number;
  /** True when the player never pressed. */
  missed: boolean;
  /** Where the ball was when the player pressed (or when the trial timed out). */
  ballYAtPress: number;
}

export type Phase = 'ready' | 'moving' | 'feedback' | 'done';

export class AnticipacionEngine {
  trials: Trial[] = [];
  results: TrialResult[] = [];
  phase: Phase = 'done';
  /** Index of the current trial. */
  index = 0;

  /** Clock time when the current phase started, in seconds. */
  private phaseStart = 0;

  constructor(private readonly random: () => number = Math.random) {}

  get trial(): Trial {
    return this.trials[this.index];
  }

  /** Seconds from the ball starting to move until it reaches the goal. */
  get arrivalSeconds(): number {
    return (GOAL_Y - START_Y) / this.trial.speed;
  }

  /** Row where the tunnel begins: the ball disappears under it. */
  get tunnelTop(): number {
    return GOAL_Y - this.trial.tunnelLength;
  }

  get lastResult(): TrialResult | undefined {
    return this.results[this.results.length - 1];
  }

  /** Mean of the absolute errors so far; a missed trial counts as MISS_AFTER_SECONDS. */
  get meanAbsError(): number {
    if (this.results.length === 0) return 0;
    const total = this.results.reduce((sum, result) => sum + Math.abs(result.error), 0);
    return total / this.results.length;
  }

  start(now: number): void {
    this.trials = this.buildTrials();
    this.results = [];
    this.index = 0;
    this.enter('ready', now);
  }

  /** Moves the game through its phases; call it every frame. */
  update(now: number): void {
    const elapsed = now - this.phaseStart;
    if (this.phase === 'ready' && elapsed >= READY_SECONDS) {
      this.enter('moving', this.phaseStart + READY_SECONDS);
    } else if (this.phase === 'moving' && elapsed >= this.arrivalSeconds + MISS_AFTER_SECONDS) {
      this.record(MISS_AFTER_SECONDS, true, now);
    } else if (this.phase === 'feedback' && elapsed >= FEEDBACK_SECONDS) {
      if (this.index + 1 >= TRIALS) {
        this.phase = 'done';
      } else {
        this.index++;
        this.enter('ready', now);
      }
    }
  }

  /** The player pressed at `now`. Returns whether the press counted. */
  press(now: number): boolean {
    if (this.phase !== 'moving' || now < this.phaseStart) return false;
    this.record(now - this.phaseStart - this.arrivalSeconds, false, now);
    return true;
  }

  /** Row of the ball's centre at `now`, during any phase of the current trial. */
  ballY(now: number): number {
    if (this.phase === 'ready') return START_Y;
    if (this.phase === 'moving') {
      return START_Y + this.trial.speed * Math.max(0, now - this.phaseStart);
    }
    return this.lastResult?.ballYAtPress ?? START_Y;
  }

  /** Whether the tunnel hides the ball entirely at row `y`. */
  isHidden(y: number): boolean {
    return y - BALL_RADIUS >= this.tunnelTop;
  }

  private record(error: number, missed: boolean, now: number): void {
    // A late press can come after the ball has rolled off the field: keep it in view.
    const ballYAtPress = Math.min(
      START_Y + this.trial.speed * (now - this.phaseStart),
      FIELD_HEIGHT - BALL_RADIUS - 4
    );
    this.results.push({ error, missed, ballYAtPress });
    this.enter('feedback', now);
  }

  private enter(phase: Phase, now: number): void {
    this.phase = phase;
    this.phaseStart = now;
  }

  /**
   * Each game mixes a random number of especially slow trials with normal ones. Normal
   * speeds are spread evenly over their range (with some jitter) so every game has slow,
   * medium and fast balls; then the order is shuffled. Each tunnel length is random
   * within what keeps the ball in sight for MIN_VISIBLE_SECONDS, and long for slow balls.
   */
  private buildTrials(): Trial[] {
    const slowCount =
      SLOW_TRIALS_MIN + Math.floor(this.random() * (SLOW_TRIALS_MAX - SLOW_TRIALS_MIN + 1));
    const normalCount = TRIALS - slowCount;
    const band = (SPEED_MAX - SPEED_MIN) / normalCount;
    const trials: Trial[] = [
      ...Array.from({ length: slowCount }, () =>
        this.buildTrial(
          SLOW_SPEED_MIN + (SLOW_SPEED_MAX - SLOW_SPEED_MIN) * this.random(),
          SLOW_TUNNEL_MIN
        )
      ),
      ...Array.from({ length: normalCount }, (_, i) =>
        this.buildTrial(SPEED_MIN + band * (i + this.random()), TUNNEL_MIN)
      ),
    ];
    for (let i = trials.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1));
      [trials[i], trials[j]] = [trials[j], trials[i]];
    }
    return trials;
  }

  private buildTrial(speed: number, shortestTunnel: number): Trial {
    const longest = Math.min(TUNNEL_MAX, GOAL_Y - START_Y - speed * MIN_VISIBLE_SECONDS);
    const shortest = Math.min(shortestTunnel, longest);
    const tunnelLength = shortest + (Math.max(shortest, longest) - shortest) * this.random();
    return { speed, tunnelLength };
  }
}
