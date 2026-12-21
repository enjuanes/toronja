import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { Sidebar } from '../../core/components/sidebar/sidebar';
import {
  BALL_RADIUS,
  BALL_Y,
  FIELD_HEIGHT,
  FIELD_WIDTH,
  GAME_SECONDS,
  PsicotecnicoEngine,
  Side,
  TRACK_HALF_WIDTH,
} from './psicotecnico.engine';

export type GameState = 'idle' | 'playing' | 'game_over';

/** Minimum joystick deflection before registering input (avoids drift). */
const GAMEPAD_DEADZONE = 0.12;
/** Axis indices for a standard gamepad layout. */
const GAMEPAD_AXIS: Record<Side, number> = { left: 0, right: 2 };
/** Button index for A (Xbox) / X (PlayStation). */
const GAMEPAD_START_BUTTON = 0;

/**
 * Touch control is direct, like a trackpad: the ball moves as soon as the finger does.
 * TOUCH_GAIN is how far the ball moves on screen per pixel the finger moves.
 */
const TOUCH_GAIN = 1.5;
/** How far, in CSS pixels, each pad's knob can show the finger's travel. */
const TOUCH_RANGE_PX = 44;

/** Rows of the track are sampled every this many logical units when drawing. */
const DRAW_STEP = 6;
/** Highest device pixel ratio the canvas renders at; more costs battery for no visible gain. */
const MAX_PIXEL_RATIO = 2;
/** Room the stage's neo border and offset shadow take around the canvas, in CSS pixels. */
const STAGE_FRAME_PX = 12;

const KEYS: Record<Side, { minus: string[]; plus: string[] }> = {
  left: { minus: ['a', 'A'], plus: ['d', 'D'] },
  right: { minus: ['ArrowLeft'], plus: ['ArrowRight'] },
};
const GAME_KEYS = ['a', 'A', 'd', 'D', 'ArrowLeft', 'ArrowRight', ' ', 'Enter'];

/** Canvas colours, matching the Tailwind palette and the neo-brutalism borders. */
const PALETTE = {
  light: {
    ground: '#fafafa', // neutral-50
    divider: '#d4d4d4', // neutral-300
    track: '#f98e40', // toronja-400
    border: '#171717', // neutral-900
    ball: '#fafafa',
    ballOut: '#ef4444', // red-500
  },
  dark: {
    ground: '#171717', // neutral-900
    divider: '#404040', // neutral-700
    track: '#e04f03', // toronja-600
    border: '#a3a3a3', // neutral-400
    ball: '#fafafa',
    ballOut: '#f87171', // red-400
  },
};

const RESULTS = [
  { maxSeconds: 0, label: '¡Perfecto!', color: 'text-amber-600 dark:text-amber-300' },
  { maxSeconds: 0.5, label: '¿Eres un robot?', color: 'text-purple-700 dark:text-purple-300' },
  { maxSeconds: 2, label: 'Excelente', color: 'text-green-700 dark:text-green-400' },
  { maxSeconds: 4, label: 'Muy bien', color: 'text-green-700 dark:text-green-300' },
  { maxSeconds: 7, label: 'Bien', color: 'text-blue-700 dark:text-blue-300' },
  { maxSeconds: 11, label: 'Pasable', color: 'text-yellow-700 dark:text-yellow-300' },
  { maxSeconds: 16, label: 'Flojillo', color: 'text-orange-700 dark:text-orange-300' },
  { maxSeconds: 22, label: 'Malo', color: 'text-red-600 dark:text-red-400' },
  { maxSeconds: 30, label: 'Muy malo', color: 'text-red-700 dark:text-red-400' },
  { maxSeconds: Infinity, label: 'Cómprate unas manos', color: 'text-red-800 dark:text-red-500' },
];

interface TouchPad {
  pointerId: number;
  originX: number;
  lastX: number;
}

@Component({
  selector: 'app-psicotecnico',
  imports: [Sidebar],
  templateUrl: './psicotecnico.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(window:keydown)': 'onKeydown($event)',
    '(window:keyup)': 'onKeyup($event)',
    '(window:blur)': 'keysHeld.clear()',
    '(window:gamepadconnected)': 'gamepadConnected.set(true)',
    '(window:gamepaddisconnected)': 'gamepadConnected.set(hasGamepad())',
  },
})
export class Psicotecnico {
  private readonly destroyRef = inject(DestroyRef);
  private readonly canvasRef = viewChild.required<ElementRef<HTMLCanvasElement>>('gameCanvas');
  private readonly stageAreaRef = viewChild.required<ElementRef<HTMLElement>>('stageArea');

  protected readonly fieldAspectRatio = `${FIELD_WIDTH} / ${FIELD_HEIGHT}`;
  protected readonly gameMinutes = GAME_SECONDS / 60;
  protected readonly sides: readonly Side[] = ['left', 'right'];
  protected readonly touchRangePx = TOUCH_RANGE_PX;

  protected readonly sidebarOpen = signal(false);
  protected readonly gameState = signal<GameState>('idle');
  protected readonly muted = signal(false);
  protected readonly gamepadConnected = signal(false);
  /** Touch controls show on touch screens, or as soon as the screen is touched. */
  protected readonly touchMode = signal(
    typeof matchMedia === 'function' && matchMedia('(any-pointer: coarse)').matches
  );
  /** Stage size in CSS pixels, fitted to the available space keeping the field's aspect ratio. */
  protected readonly stageSize = signal({ width: 0, height: 0 });

  /** HUD values, rounded so they only change (and re-render) a few times per second. */
  protected readonly secondsLeft = signal(GAME_SECONDS);
  protected readonly tenthsOutside = signal(0);
  /** Finger travel on each pad since it touched down, -1 … 1, to draw the pad's knob. */
  protected readonly padAxis = signal<Record<Side, number>>({ left: 0, right: 0 });

  protected readonly timeLeftLabel = computed(() => {
    const seconds = this.secondsLeft();
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  });
  protected readonly timeOutsideLabel = computed(
    () => `${(this.tenthsOutside() / 10).toFixed(1)} s`
  );
  protected readonly result = computed(() => {
    const seconds = this.tenthsOutside() / 10;
    return RESULTS.find((result) => seconds <= result.maxSeconds)!;
  });

  protected readonly keysHeld = new Set<string>();
  private readonly engine = new PsicotecnicoEngine();
  private readonly touchPads: Record<Side, TouchPad | null> = { left: null, right: null };

  private ctx: CanvasRenderingContext2D | null = null;
  private pixelScale = 1;
  private animationFrameId = 0;
  private lastFrameTime = 0;
  private startButtonWasPressed = true;

  /** Created lazily on the first user gesture to comply with the browser autoplay policy. */
  private audioContext: AudioContext | null = null;
  private beepOscillator: OscillatorNode | null = null;
  private beepGain: GainNode | null = null;

  constructor() {
    this.engine.reset();

    afterNextRender(() => {
      this.ctx = this.canvasRef().nativeElement.getContext('2d');
      const resizeObserver = new ResizeObserver(() => this.fitStage());
      resizeObserver.observe(this.stageAreaRef().nativeElement);
      const darkModeObserver = new MutationObserver(() => this.render());
      darkModeObserver.observe(document.documentElement, { attributeFilter: ['class'] });
      this.gamepadConnected.set(this.hasGamepad());
      this.animationFrameId = requestAnimationFrame((time) => this.frame(time));

      this.destroyRef.onDestroy(() => {
        cancelAnimationFrame(this.animationFrameId);
        resizeObserver.disconnect();
        darkModeObserver.disconnect();
        this.stopBeep();
        void this.audioContext?.close();
      });
    });
  }

  protected startGame(): void {
    this.audioContext ??= new AudioContext();
    this.engine.reset();
    this.secondsLeft.set(GAME_SECONDS);
    this.tenthsOutside.set(0);
    this.lastFrameTime = 0;
    this.gameState.set('playing');
  }

  protected toggleMute(): void {
    this.muted.update((muted) => !muted);
    if (this.muted()) this.stopBeep();
  }

  protected onKeydown(event: KeyboardEvent): void {
    if (!GAME_KEYS.includes(event.key)) return;
    // Let buttons and links keep their own Space / Enter behaviour.
    const target = event.target as HTMLElement | null;
    if ((event.key === ' ' || event.key === 'Enter') && target?.closest('button, a, input')) return;
    if (this.sidebarOpen()) return;

    event.preventDefault();
    this.keysHeld.add(event.key);
    if ((event.key === ' ' || event.key === 'Enter') && this.gameState() !== 'playing') {
      this.startGame();
    }
  }

  protected onKeyup(event: KeyboardEvent): void {
    this.keysHeld.delete(event.key);
  }

  protected hasGamepad(): boolean {
    return typeof navigator.getGamepads === 'function' && navigator.getGamepads().some(Boolean);
  }

  protected onPadDown(event: PointerEvent, side: Side): void {
    if (event.pointerType === 'touch') this.touchMode.set(true);
    if (this.touchPads[side]) return;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    this.touchPads[side] = {
      pointerId: event.pointerId,
      originX: event.clientX,
      lastX: event.clientX,
    };
    if (this.gameState() !== 'playing') this.startGame();
  }

  protected onPadMove(event: PointerEvent, side: Side): void {
    const pad = this.touchPads[side];
    if (pad?.pointerId !== event.pointerId) return;

    const movedPx = event.clientX - pad.lastX;
    pad.lastX = event.clientX;
    const canvasScale = this.stageSize().width / FIELD_WIDTH;
    if (this.gameState() === 'playing' && canvasScale > 0) {
      this.engine.nudge(side, (movedPx * TOUCH_GAIN) / canvasScale);
    }

    const axis = Math.max(-1, Math.min(1, (event.clientX - pad.originX) / TOUCH_RANGE_PX));
    this.padAxis.update((current) => ({ ...current, [side]: axis }));
  }

  protected onPadUp(event: PointerEvent, side: Side): void {
    if (this.touchPads[side]?.pointerId !== event.pointerId) return;
    this.touchPads[side] = null;
    this.padAxis.update((current) => ({ ...current, [side]: 0 }));
  }

  protected onStagePointerDown(event: PointerEvent): void {
    if (event.pointerType === 'touch') this.touchMode.set(true);
  }

  private frame(time: number): void {
    this.animationFrameId = requestAnimationFrame((next) => this.frame(next));
    this.pollStartButton();

    if (this.gameState() === 'playing') {
      const frameSeconds = this.lastFrameTime ? (time - this.lastFrameTime) / 1000 : 0;
      this.lastFrameTime = time;
      this.engine.advance(frameSeconds, this.readInput());

      this.secondsLeft.set(Math.ceil(this.engine.timeLeft));
      this.tenthsOutside.set(Math.floor(this.engine.timeOutside * 10));

      const outside = this.engine.isOutside('left') || this.engine.isOutside('right');
      if (outside && !this.engine.finished) this.startBeep();
      else this.stopBeep();

      if (this.engine.finished) this.gameState.set('game_over');
      this.render();
    }
  }

  /** Combined input for each ball from the keyboard and gamepad sticks (touch moves balls directly). */
  private readInput(): Record<Side, number> {
    const gamepad = this.activeGamepad();
    const axis = (side: Side) => {
      let value = 0;
      if (KEYS[side].minus.some((key) => this.keysHeld.has(key))) value -= 1;
      if (KEYS[side].plus.some((key) => this.keysHeld.has(key))) value += 1;
      const stick = gamepad?.axes[GAMEPAD_AXIS[side]] ?? 0;
      if (Math.abs(stick) > GAMEPAD_DEADZONE) value += stick;
      return value;
    };
    return { left: axis('left'), right: axis('right') };
  }

  private activeGamepad(): Gamepad | null {
    if (!this.gamepadConnected()) return null;
    return navigator.getGamepads().find((gamepad) => gamepad !== null) ?? null;
  }

  /** Starts a game on the rising edge of the gamepad's A / X button. */
  private pollStartButton(): void {
    const pressed = this.activeGamepad()?.buttons[GAMEPAD_START_BUTTON]?.pressed ?? false;
    if (pressed && !this.startButtonWasPressed && this.gameState() !== 'playing') {
      this.startGame();
    }
    this.startButtonWasPressed = pressed;
  }

  private fitStage(): void {
    const area = this.stageAreaRef().nativeElement;
    const scale = Math.max(
      0,
      Math.min(
        (area.clientWidth - STAGE_FRAME_PX) / FIELD_WIDTH,
        (area.clientHeight - STAGE_FRAME_PX) / FIELD_HEIGHT
      )
    );
    const width = Math.floor(FIELD_WIDTH * scale);
    const height = Math.floor(FIELD_HEIGHT * scale);
    this.stageSize.set({ width, height });

    const canvas = this.canvasRef().nativeElement;
    const pixelRatio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
    canvas.width = Math.max(1, Math.round(width * pixelRatio));
    canvas.height = Math.max(1, Math.round(height * pixelRatio));
    this.pixelScale = canvas.width / FIELD_WIDTH;
    this.render();
  }

  private render(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const colors = document.documentElement.classList.contains('dark')
      ? PALETTE.dark
      : PALETTE.light;
    const cssScale = this.pixelScale / Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
    // Line widths are given in CSS pixels, like the neo-brutalism borders.
    const px = (cssPixels: number) => cssPixels / cssScale;

    ctx.setTransform(this.pixelScale, 0, 0, this.pixelScale, 0, 0);
    ctx.fillStyle = colors.ground;
    ctx.fillRect(0, 0, FIELD_WIDTH, FIELD_HEIGHT);

    ctx.strokeStyle = colors.divider;
    ctx.lineWidth = px(2);
    ctx.setLineDash([px(10), px(10)]);
    ctx.beginPath();
    ctx.moveTo(FIELD_WIDTH / 2, 0);
    ctx.lineTo(FIELD_WIDTH / 2, FIELD_HEIGHT);
    ctx.stroke();
    ctx.setLineDash([]);

    for (const side of ['left', 'right'] as const) {
      this.drawTrack(ctx, side, colors, px(3));
      this.drawBall(ctx, side, colors, px(3));
    }
  }

  private drawTrack(
    ctx: CanvasRenderingContext2D,
    side: Side,
    colors: (typeof PALETTE)['light'],
    borderWidth: number
  ): void {
    const centers: number[] = [];
    for (let y = 0; y <= FIELD_HEIGHT + DRAW_STEP; y += DRAW_STEP) {
      centers.push(this.engine.trackCenter(side, y));
    }

    ctx.beginPath();
    centers.forEach((x, i) => ctx.lineTo(x - TRACK_HALF_WIDTH, i * DRAW_STEP));
    for (let i = centers.length - 1; i >= 0; i--)
      ctx.lineTo(centers[i] + TRACK_HALF_WIDTH, i * DRAW_STEP);
    ctx.closePath();
    ctx.fillStyle = colors.track;
    ctx.fill();

    ctx.strokeStyle = colors.border;
    ctx.lineWidth = borderWidth;
    ctx.lineJoin = 'round';
    for (const edge of [-TRACK_HALF_WIDTH, TRACK_HALF_WIDTH]) {
      ctx.beginPath();
      centers.forEach((x, i) => ctx.lineTo(x + edge, i * DRAW_STEP));
      ctx.stroke();
    }
  }

  private drawBall(
    ctx: CanvasRenderingContext2D,
    side: Side,
    colors: (typeof PALETTE)['light'],
    borderWidth: number
  ): void {
    ctx.beginPath();
    ctx.arc(this.engine.ballX[side], BALL_Y, BALL_RADIUS, 0, Math.PI * 2);
    ctx.fillStyle = this.engine.isOutside(side) ? colors.ballOut : colors.ball;
    ctx.fill();
    ctx.strokeStyle = '#171717';
    ctx.lineWidth = borderWidth;
    ctx.stroke();
  }

  private startBeep(): void {
    if (!this.audioContext || this.beepOscillator || this.muted()) return;
    this.beepGain = this.audioContext.createGain();
    this.beepGain.gain.value = 0.2;
    this.beepGain.connect(this.audioContext.destination);
    this.beepOscillator = this.audioContext.createOscillator();
    this.beepOscillator.frequency.value = 880;
    this.beepOscillator.connect(this.beepGain);
    this.beepOscillator.start();
  }

  private stopBeep(): void {
    if (!this.beepOscillator || !this.beepGain || !this.audioContext) return;
    // Short fade-out to avoid an audible click.
    const now = this.audioContext.currentTime;
    this.beepGain.gain.setValueAtTime(this.beepGain.gain.value, now);
    this.beepGain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
    this.beepOscillator.stop(now + 0.04);
    this.beepOscillator = null;
    this.beepGain = null;
  }
}
