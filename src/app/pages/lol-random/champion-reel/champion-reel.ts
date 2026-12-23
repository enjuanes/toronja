import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import { LolChampion } from '../../../core/models/lol.models';
import { easeInOut, easeOutCubic, injectTween } from '../lol-random.tween';

/** Tiles kept on each side of the centered one, enough to fill the widest stage. */
const SIDE_TILES = 6;
/** Champions that go by before the chosen one. */
const PASSING_TILES = 32;

const WIND_UP_MS = 380;
const SPIN_MS = 3900;
const SETTLE_MS = 420;
const OPEN_MS = 700;
const CLOSE_MS = 350;

interface Tile {
  key: number;
  /** Null for a mystery tile. */
  champion: LolChampion | null;
}

/** Horizontal roulette of champions that opens the chosen one up to its splash art. */
@Component({
  selector: 'app-champion-reel',
  templateUrl: './champion-reel.html',
  styleUrl: './champion-reel.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'relative block overflow-hidden' },
})
export class ChampionReel {
  private readonly injector = inject(Injector);
  private readonly tween = injectTween();
  private readonly strip = viewChild.required<ElementRef<HTMLElement>>('strip');
  private readonly pointer = viewChild.required<ElementRef<HTMLElement>>('pointer');

  private nextKey = 0;
  /** Index of the tile under the pointer while the reel is still. */
  private center = SIDE_TILES;

  protected readonly tiles = signal<Tile[]>(
    Array.from({ length: SIDE_TILES * 2 + 1 }, () => this.createTile(null))
  );
  protected readonly winner = signal<{ champion: LolChampion; splash: string } | null>(null);
  protected readonly open = signal(false);

  /** Spins through `pool` until it stops at `champion`, then reveals its splash art. */
  async spin(
    champion: LolChampion,
    splash: string,
    pool: LolChampion[],
    animated: boolean
  ): Promise<void> {
    if (this.open()) {
      this.open.set(false);
      if (animated) await this.wait(CLOSE_MS);
    }

    // The new strip starts with the tiles in view, so the change is not noticeable.
    const visible = this.tiles().slice(this.center - SIDE_TILES, this.center + SIDE_TILES + 1);
    const passing = Array.from({ length: PASSING_TILES + SIDE_TILES }, (_, i) =>
      this.createTile(pool[i % pool.length])
    );
    passing.splice(PASSING_TILES, 0, this.createTile(champion));
    this.tiles.set([...visible, ...passing]);
    this.center = visible.length + PASSING_TILES;
    await this.nextRender(() => this.moveTo(animated ? SIDE_TILES : this.center));

    if (animated) await this.run();

    this.winner.set({ champion, splash });
    await this.nextRender();
    this.open.set(true);
    if (animated) await this.wait(OPEN_MS);
  }

  private async run(): Promise<void> {
    const start = SIDE_TILES;
    const windUp = start - 0.45;
    // Stops near an edge of the tile, as if it could still go to the next one.
    const stop = this.center + (Math.random() < 0.5 ? -1 : 1) * (0.25 + Math.random() * 0.18);

    await this.tween(WIND_UP_MS, (t) => this.moveTo(start + (windUp - start) * easeInOut(t)));

    let tile = Math.round(windUp);
    let kick = 0;
    await this.tween(SPIN_MS, (t) => {
      const position = windUp + (stop - windUp) * easeOutCubic(t);
      this.moveTo(position);
      // Every tile that goes by hits the pointer, which springs back.
      kick *= 0.82;
      if (Math.round(position) !== tile) {
        tile = Math.round(position);
        kick = 1;
      }
      this.pointer().nativeElement.style.transform = `rotate(${kick * 28}deg)`;
    });
    this.pointer().nativeElement.style.transform = '';

    await this.tween(SETTLE_MS, (t) => this.moveTo(stop + (this.center - stop) * easeInOut(t)));
  }

  /** Puts the tile at `position` (it can be fractional) under the pointer. */
  private moveTo(position: number): void {
    this.strip().nativeElement.style.transform = `translate3d(calc(var(--tile-step) * ${-position} - var(--tile-size) / 2), -50%, 0)`;
  }

  private createTile(champion: LolChampion | null): Tile {
    return { key: this.nextKey++, champion };
  }

  private wait(milliseconds: number): Promise<void> {
    return this.tween(milliseconds, () => undefined);
  }

  private nextRender(write?: () => void): Promise<void> {
    return new Promise((resolve) =>
      afterNextRender(
        {
          write: () => {
            write?.();
            resolve();
          },
        },
        { injector: this.injector }
      )
    );
  }
}
