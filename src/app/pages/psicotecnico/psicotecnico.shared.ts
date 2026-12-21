/** Pieces shared by the psicotécnico games: field size, canvas colours and sizing, HUD. */

export type GameState = 'idle' | 'playing' | 'game_over';

/** Logical size of the playing field. Each canvas scales it to fit the screen. */
export const FIELD_WIDTH = 480;
export const FIELD_HEIGHT = 600;
export const BALL_RADIUS = 11;

/** One value shown in the page header while a game runs. */
export interface HudItem {
  label: string;
  value: string;
  /** Shows the value in red, for errors. */
  danger?: boolean;
}

/** A verdict at the end of a game, with its Tailwind text colour for light and dark modes. */
export interface ResultTier {
  max: number;
  label: string;
  color: string;
}

/** Button index for A (Xbox) / X (PlayStation). */
export const GAMEPAD_START_BUTTON = 0;

export function connectedGamepad(): Gamepad | null {
  if (typeof navigator.getGamepads !== 'function') return null;
  return navigator.getGamepads().find((gamepad) => gamepad !== null) ?? null;
}

/** Canvas colours, matching the Tailwind palette and the neo-brutalism borders. */
const PALETTE = {
  light: {
    ground: '#fafafa', // neutral-50
    divider: '#d4d4d4', // neutral-300
    track: '#f98e40', // toronja-400
    border: '#171717', // neutral-900
    tunnel: '#262626', // neutral-800
    ball: '#fafafa',
    ballOut: '#ef4444', // red-500
    ghost: '#3b82f6', // blue-500
  },
  dark: {
    ground: '#171717', // neutral-900
    divider: '#404040', // neutral-700
    track: '#e04f03', // toronja-600
    border: '#a3a3a3', // neutral-400
    tunnel: '#404040', // neutral-700
    ball: '#fafafa',
    ballOut: '#f87171', // red-400
    ghost: '#60a5fa', // blue-400
  },
};

export type CanvasColors = (typeof PALETTE)['light'];

export function canvasColors(): CanvasColors {
  return document.documentElement.classList.contains('dark') ? PALETTE.dark : PALETTE.light;
}

/** Highest device pixel ratio a canvas renders at; more costs battery for no visible gain. */
const MAX_PIXEL_RATIO = 2;
/** Room the stage's neo border and offset shadow take around the canvas, in CSS pixels. */
const STAGE_FRAME_PX = 12;

export interface CanvasFit {
  /** Canvas size in CSS pixels. */
  width: number;
  height: number;
  /** Device pixels per field unit, for ctx.setTransform. */
  pixelScale: number;
  /** Field units that measure `cssPixels` on screen, for line widths. */
  px: (cssPixels: number) => number;
}

/**
 * Sizes a canvas to the largest box that fits `area` with the field's aspect ratio,
 * at the device's pixel ratio.
 */
export function fitCanvas(area: HTMLElement, canvas: HTMLCanvasElement): CanvasFit {
  const scale = Math.max(
    0,
    Math.min(
      (area.clientWidth - STAGE_FRAME_PX) / FIELD_WIDTH,
      (area.clientHeight - STAGE_FRAME_PX) / FIELD_HEIGHT
    )
  );
  const width = Math.floor(FIELD_WIDTH * scale);
  const height = Math.floor(FIELD_HEIGHT * scale);
  const pixelRatio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
  canvas.width = Math.max(1, Math.round(width * pixelRatio));
  canvas.height = Math.max(1, Math.round(height * pixelRatio));
  const cssScale = width / FIELD_WIDTH || 1;
  return {
    width,
    height,
    pixelScale: canvas.width / FIELD_WIDTH,
    px: (cssPixels) => cssPixels / cssScale,
  };
}

export function drawBall(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  fill: string,
  border: string,
  borderWidth: number
): void {
  ctx.beginPath();
  ctx.arc(x, y, BALL_RADIUS, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = border;
  ctx.lineWidth = borderWidth;
  ctx.stroke();
}
