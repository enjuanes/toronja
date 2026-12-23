import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import { LolItem } from '../../../core/models/lol.models';
import { easeOutCubic, injectTween } from '../lol-random.tween';

/** Items that go by per second, on average, so every slot spins at the same speed. */
const ITEMS_PER_SECOND = 11;

/** One reel of the slot machine: spins vertically until it stops at an item. */
@Component({
  selector: 'app-item-slot',
  templateUrl: './item-slot.html',
  styleUrl: './item-slot.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'flex min-w-0 flex-col items-center gap-2' },
})
export class ItemSlot {
  private readonly injector = inject(Injector);
  private readonly tween = injectTween();
  private readonly strip = viewChild.required<ElementRef<HTMLElement>>('strip');

  /** From top to bottom; the strip moves down, so the result comes first. Null is a mystery. */
  protected readonly cells = signal<(LolItem | null)[]>([null]);
  protected readonly landed = signal(false);
  protected readonly item = computed(() => (this.landed() ? this.cells()[0] : null));

  /** Goes back to the mystery cell. */
  reset(): void {
    this.landed.set(false);
    this.cells.set([null]);
    this.moveTo(0);
  }

  async spin(item: LolItem, pool: LolItem[], milliseconds: number): Promise<void> {
    if (milliseconds > 0) {
      const count = Math.round((milliseconds / 1000) * ITEMS_PER_SECOND);
      const offset = Math.floor(Math.random() * pool.length);
      const passing = Array.from({ length: count }, (_, i) => pool[(offset + i) % pool.length]);
      this.cells.set([item, ...passing, null]);
      const last = count + 1;
      await new Promise<void>((resolve) =>
        afterNextRender(
          {
            write: () => {
              this.moveTo(last);
              resolve();
            },
          },
          { injector: this.injector }
        )
      );
      await this.tween(milliseconds, (t) => this.moveTo(last * (1 - easeOutCubic(t))));
    }
    // Only the result is left, so there are no hidden images in the page.
    this.cells.set([item]);
    this.landed.set(true);
    this.moveTo(0);
  }

  private moveTo(position: number): void {
    this.strip().nativeElement.style.transform = `translate3d(0, calc(var(--cell-size) * ${-position}), 0)`;
  }
}
