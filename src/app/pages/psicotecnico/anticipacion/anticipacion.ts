import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import {
  BALL_RADIUS,
  CanvasColors,
  FIELD_HEIGHT,
  FIELD_WIDTH,
  GAMEPAD_START_BUTTON,
  GameState,
  HudItem,
  ResultTier,
  canvasColors,
  connectedGamepad,
  drawBall,
  fitCanvas,
} from '../psicotecnico.shared';
import { AnticipacionEngine, GOAL_Y, Phase, TRIALS, TrialResult } from './anticipacion.engine';

const ROAD_X = FIELD_WIDTH / 2;
const ROAD_HALF_WIDTH = 34;
const TUNNEL_HALF_WIDTH = 78;
const GOAL_SQUARE = 10;

/** Errors this small, in seconds, count as spot on. */
const SPOT_ON_SECONDS = 0.03;
/** Bars in the summary chart are full width at this error, in seconds. */
const CHART_MAX_SECONDS = 0.6;

/** Verdicts by mean absolute error, in seconds. */
const RESULTS: ResultTier[] = [
  { max: 0.03, label: '¿Eres un robot?', color: 'text-purple-700 dark:text-purple-300' },
  { max: 0.06, label: 'Excelente', color: 'text-green-700 dark:text-green-400' },
  { max: 0.1, label: 'Muy bien', color: 'text-green-700 dark:text-green-300' },
  { max: 0.16, label: 'Bien', color: 'text-blue-700 dark:text-blue-300' },
  { max: 0.25, label: 'Pasable', color: 'text-yellow-700 dark:text-yellow-300' },
  { max: 0.4, label: 'Flojillo', color: 'text-orange-700 dark:text-orange-300' },
  { max: 0.6, label: 'Malo', color: 'text-red-600 dark:text-red-400' },
  { max: Infinity, label: 'Cómprate un reloj', color: 'text-red-800 dark:text-red-500' },
];

export interface TrialView {
  number: number;
  label: string;
  color: string;
  /** Bar width as a percentage of half the chart. */
  barPercent: number;
  early: boolean;
}

function describe(result: TrialResult, number: number): TrialView {
  const seconds = Math.abs(result.error);
  const early = result.error < 0;
  let label = `${seconds.toFixed(2)} s ${early ? 'antes' : 'tarde'}`;
  let color = early ? 'text-blue-700 dark:text-blue-300' : 'text-red-600 dark:text-red-400';
  if (result.missed) {
    label = 'Sin pulsar';
  } else if (seconds <= SPOT_ON_SECONDS) {
    label = '¡Clavado!';
    color = 'text-green-700 dark:text-green-400';
  }
  return {
    number,
    label,
    color,
    barPercent: Math.min(100, (seconds / CHART_MAX_SECONDS) * 100),
    early,
  };
}

/** Speed anticipation test: press when the ball hidden under the tunnel reaches the goal. */
@Component({
  selector: 'app-anticipacion',
  templateUrl: './anticipacion.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'flex min-h-0 flex-1 flex-col',
    '(window:keydown)': 'onKeydown($event)',
    '(window:keyup)': 'onKeyup($event)',
    '(document:visibilitychange)': 'onVisibilityChange()',
  },
})
export class Anticipacion {
  private readonly destroyRef = inject(DestroyRef);
  private readonly canvasRef = viewChild.required<ElementRef<HTMLCanvasElement>>('gameCanvas');
  private readonly stageAreaRef = viewChild.required<ElementRef<HTMLElement>>('stageArea');

  /** Ignores the keyboard while something else, such as the menu, has it. */
  readonly inputBlocked = input(false);
  /** Values for the page header. */
  readonly hud = output<HudItem[]>();

  protected readonly trialCount = TRIALS;
  protected readonly gameState = signal<GameState>('idle');
  protected readonly phase = signal<Phase>('done');
  protected readonly trialNumber = signal(0);
  protected readonly results = signal<TrialResult[]>([]);
  protected readonly stageSize = signal({ width: 0, height: 0 });

  protected readonly trialViews = computed(() =>
    this.results().map((result, i) => describe(result, i + 1))
  );
  protected readonly lastTrial = computed(() => this.trialViews().at(-1));
  protected readonly meanError = computed(() => {
    const results = this.results();
    if (results.length === 0) return null;
    return results.reduce((sum, result) => sum + Math.abs(result.error), 0) / results.length;
  });
  protected readonly meanErrorLabel = computed(() => {
    const mean = this.meanError();
    return mean === null ? '–' : `${mean.toFixed(2)} s`;
  });
  protected readonly result = computed(
    () => RESULTS.find((tier) => (this.meanError() ?? 0) <= tier.max)!
  );

  private readonly engine = new AnticipacionEngine();
  private ctx: CanvasRenderingContext2D | null = null;
  private pixelScale = 1;
  private px = (cssPixels: number) => cssPixels;
  private animationFrameId = 0;
  private startButtonWasPressed = true;
  /** Time of the last press from a key or a pointer, to skip the click that may follow it. */
  private lastPressAt = -Infinity;

  constructor() {
    effect(() =>
      this.hud.emit([
        { label: 'Intento', value: `${this.trialNumber()}/${TRIALS}` },
        { label: 'Error medio', value: this.meanErrorLabel(), danger: true },
      ])
    );

    afterNextRender(() => {
      this.ctx = this.canvasRef().nativeElement.getContext('2d');
      const resizeObserver = new ResizeObserver(() => this.fitStage());
      resizeObserver.observe(this.stageAreaRef().nativeElement);
      const darkModeObserver = new MutationObserver(() => this.render(performance.now() / 1000));
      darkModeObserver.observe(document.documentElement, { attributeFilter: ['class'] });
      this.animationFrameId = requestAnimationFrame(() => this.frame());

      this.destroyRef.onDestroy(() => {
        cancelAnimationFrame(this.animationFrameId);
        resizeObserver.disconnect();
        darkModeObserver.disconnect();
      });
    });
  }

  /** A press from any input, timed by the input event's own timestamp (milliseconds). */
  protected press(timeStampMs: number): void {
    this.lastPressAt = timeStampMs;
    if (this.gameState() !== 'playing') {
      this.startGame(timeStampMs / 1000);
      return;
    }
    if (this.engine.press(timeStampMs / 1000)) this.sync();
  }

  protected onPressClick(event: MouseEvent): void {
    // Keyboard and pointer presses are handled as they happen; this catches activation by
    // assistive technology, which sends a click alone.
    if (event.timeStamp - this.lastPressAt > 500) this.press(event.timeStamp);
  }

  protected onKeydown(event: KeyboardEvent): void {
    if (event.key !== ' ' && event.key !== 'Enter') return;
    const target = event.target as HTMLElement | null;
    const onOtherControl = target?.closest('button, a, input') && !target.closest('[data-press]');
    if (onOtherControl || this.inputBlocked()) return;
    event.preventDefault();
    if (!event.repeat) this.press(event.timeStamp);
  }

  protected onKeyup(event: KeyboardEvent): void {
    // Space activates a focused button on key up: that press was already counted on key down.
    if (event.key === ' ' && (event.target as HTMLElement | null)?.closest('[data-press]')) {
      event.preventDefault();
    }
  }

  protected onVisibilityChange(): void {
    // Timing means nothing while the page is hidden: start over.
    if (document.hidden && this.gameState() === 'playing') {
      this.gameState.set('idle');
      this.engine.phase = 'done';
      this.sync();
    }
  }

  private startGame(now: number): void {
    this.engine.start(now);
    this.gameState.set('playing');
    this.sync();
  }

  private frame(): void {
    this.animationFrameId = requestAnimationFrame(() => this.frame());
    const now = performance.now() / 1000;
    this.pollGamepad();
    if (this.gameState() !== 'playing') return;

    this.engine.update(now);
    this.sync();
    if (this.engine.phase === 'done') this.gameState.set('game_over');
    this.render(now);
  }

  /** Copies the engine's state into signals; they only notify when a value changes. */
  private sync(): void {
    this.phase.set(this.engine.phase);
    this.trialNumber.set(this.gameState() === 'idle' ? 0 : this.engine.index + 1);
    if (this.results().length !== this.engine.results.length) {
      this.results.set([...this.engine.results]);
    }
  }

  /** Gamepad A / X presses, on the rising edge. */
  private pollGamepad(): void {
    const gamepad = connectedGamepad();
    const pressed = gamepad?.buttons[GAMEPAD_START_BUTTON]?.pressed ?? false;
    if (pressed && !this.startButtonWasPressed && !this.inputBlocked()) {
      this.press(gamepad?.timestamp || performance.now());
    }
    this.startButtonWasPressed = pressed;
  }

  private fitStage(): void {
    const fit = fitCanvas(this.stageAreaRef().nativeElement, this.canvasRef().nativeElement);
    this.stageSize.set({ width: fit.width, height: fit.height });
    this.pixelScale = fit.pixelScale;
    this.px = fit.px;
    this.render(performance.now() / 1000);
  }

  private render(now: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const colors = canvasColors();
    const px = this.px;
    const engine = this.engine;
    const active = this.gameState() === 'playing' && engine.trials.length > 0;

    ctx.setTransform(this.pixelScale, 0, 0, this.pixelScale, 0, 0);
    ctx.fillStyle = colors.ground;
    ctx.fillRect(0, 0, FIELD_WIDTH, FIELD_HEIGHT);
    this.drawRoad(ctx, colors, px(3));

    const ballY = active ? engine.ballY(now) : GOAL_Y - 260;
    const tunnelTop = active ? engine.tunnelTop : GOAL_Y - 220;
    const showingResult = active && engine.phase === 'feedback';

    if (!showingResult && ballY - BALL_RADIUS < tunnelTop) {
      drawBall(ctx, ROAD_X, ballY, colors.ball, '#171717', px(3));
    }
    this.drawTunnel(ctx, tunnelTop, colors, px);
    this.drawGoal(ctx, colors);

    if (showingResult) {
      // Where the ball really was when the player pressed.
      drawBall(ctx, ROAD_X, ballY, colors.ghost, '#171717', px(3));
    }
  }

  private drawRoad(ctx: CanvasRenderingContext2D, colors: CanvasColors, borderWidth: number): void {
    ctx.fillStyle = colors.track;
    ctx.fillRect(ROAD_X - ROAD_HALF_WIDTH, 0, ROAD_HALF_WIDTH * 2, FIELD_HEIGHT);
    ctx.strokeStyle = colors.border;
    ctx.lineWidth = borderWidth;
    for (const edge of [-ROAD_HALF_WIDTH, ROAD_HALF_WIDTH]) {
      ctx.beginPath();
      ctx.moveTo(ROAD_X + edge, 0);
      ctx.lineTo(ROAD_X + edge, FIELD_HEIGHT);
      ctx.stroke();
    }
  }

  private drawTunnel(
    ctx: CanvasRenderingContext2D,
    top: number,
    colors: CanvasColors,
    px: (cssPixels: number) => number
  ): void {
    const left = ROAD_X - TUNNEL_HALF_WIDTH;
    const width = TUNNEL_HALF_WIDTH * 2;
    const height = GOAL_Y - top;
    // Offset shadow, like the neo cards.
    ctx.fillStyle = colors.border;
    ctx.beginPath();
    ctx.roundRect(left + px(6), top + px(6), width, height, px(12));
    ctx.fill();
    ctx.fillStyle = colors.tunnel;
    ctx.strokeStyle = colors.border;
    ctx.lineWidth = px(3);
    ctx.beginPath();
    ctx.roundRect(left, top, width, height, px(12));
    ctx.fill();
    ctx.stroke();
  }

  private drawGoal(ctx: CanvasRenderingContext2D, colors: CanvasColors): void {
    const left = ROAD_X - TUNNEL_HALF_WIDTH;
    const columns = Math.round((TUNNEL_HALF_WIDTH * 2) / GOAL_SQUARE);
    for (let row = 0; row < 2; row++) {
      for (let column = 0; column < columns; column++) {
        ctx.fillStyle = (row + column) % 2 === 0 ? colors.border : colors.ground;
        ctx.fillRect(
          left + column * GOAL_SQUARE,
          GOAL_Y - GOAL_SQUARE + row * GOAL_SQUARE,
          GOAL_SQUARE,
          GOAL_SQUARE
        );
      }
    }
  }
}
