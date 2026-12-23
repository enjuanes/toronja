import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { Sidebar } from '../../core/components/sidebar/sidebar';
import { LolChampion, LolItem } from '../../core/models/lol.models';
import { LolService } from '../../core/services/lol.service';
import { ChampionReel } from './champion-reel/champion-reel';
import { ItemSlot } from './item-slot/item-slot';
import { BUILD_SIZE, LolBuild, randomBuild, shuffle } from './lol-random.build';
import { easeOutCubic, injectTween } from './lol-random.tween';

type Phase = 'idle' | 'loading' | 'champion' | 'items' | 'done' | 'error';

const BUTTONS: Record<Phase, { label: string; icon: string }> = {
  idle: { label: '¡Sorpréndeme!', icon: 'casino' },
  loading: { label: 'Barajando…', icon: 'casino' },
  champion: { label: 'Eligiendo campeón…', icon: 'casino' },
  items: { label: 'Forjando la build…', icon: 'casino' },
  done: { label: '¡Otra vez!', icon: 'casino' },
  error: { label: 'Reintentar', icon: 'refresh' },
};

/** Different champions and items that go by in the reels. */
const CHAMPION_POOL = 20;
const ITEM_POOL = 24;

const FIRST_SLOT_MS = 1100;
const SLOT_DELAY_MS = 420;
const GOLD_MS = 350;
/** Images that take longer than this are not waited for. */
const PRELOAD_LIMIT_MS = 5000;

const CONFETTI_PIECES = 36;
const CONFETTI_COLORS = [
  'var(--color-toronja-500)',
  'var(--color-amber-300)',
  'var(--color-green-500)',
  'var(--color-blue-500)',
  'var(--color-purple-500)',
  'var(--color-red-500)',
];

/** Everything a roll needs, decided and downloaded before the button is pressed. */
interface Roll extends LolBuild {
  splash: string;
  championPool: LolChampion[];
  itemPool: LolItem[];
}

interface ConfettiPiece {
  left: string;
  color: string;
  drift: string;
  spin: string;
  duration: string;
  delay: string;
}

@Component({
  selector: 'app-lol-random',
  imports: [Sidebar, ChampionReel, ItemSlot],
  templateUrl: './lol-random.html',
  styleUrl: './lol-random.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LolRandom {
  private readonly lolService = inject(LolService);
  private readonly tween = injectTween();
  private readonly reel = viewChild.required(ChampionReel);
  private readonly slots = viewChildren(ItemSlot);

  protected readonly slotIndexes = Array.from({ length: BUILD_SIZE }, (_, i) => i);
  protected readonly sidebarOpen = signal(false);
  protected readonly phase = signal<Phase>('idle');
  protected readonly version = signal('');
  protected readonly gold = signal(0);
  protected readonly confetti = signal<ConfettiPiece[]>([]);
  protected readonly button = computed(() => BUTTONS[this.phase()]);
  protected readonly busy = computed(() => ['loading', 'champion', 'items'].includes(this.phase()));
  protected readonly goldLabel = computed(() =>
    this.gold() ? Math.round(this.gold()).toLocaleString('es-ES', { useGrouping: true }) : '–'
  );
  /** Read by screen readers once the animation ends. */
  protected readonly summary = signal('');

  private game = this.loadGame();
  private nextRoll = this.prepareRoll();

  protected async roll(): Promise<void> {
    if (this.busy()) return;
    if (this.phase() === 'error') {
      this.game = this.loadGame();
      this.nextRoll = this.prepareRoll();
    }

    this.phase.set('loading');
    let roll: Roll;
    try {
      roll = await this.nextRoll;
    } catch {
      this.phase.set('error');
      return;
    }

    const animated = !matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.summary.set('');
    this.confetti.set([]);
    this.gold.set(0);
    this.slots().forEach((slot) => slot.reset());

    this.phase.set('champion');
    await this.reel().spin(roll.champion, roll.splash, roll.championPool, animated);

    this.phase.set('items');
    let total = 0;
    await Promise.all(
      this.slots().map(async (slot, i) => {
        const item = roll.items[i];
        await slot.spin(item, roll.itemPool, animated ? FIRST_SLOT_MS + i * SLOT_DELAY_MS : 0);
        const before = total;
        total += item.gold;
        if (animated) {
          await this.tween(GOLD_MS, (t) => this.gold.set(before + item.gold * easeOutCubic(t)));
        }
      })
    );
    this.gold.set(total);

    if (animated) this.confetti.set(createConfetti());
    this.summary.set(
      `${roll.champion.name} con ${roll.items.map((item) => item.name).join(', ')}.`
    );
    this.phase.set('done');
    this.nextRoll = this.prepareRoll(roll.champion.id);
  }

  private async loadGame() {
    const game = await firstValueFrom(this.lolService.getGameData());
    this.version.set(game.version);
    return game;
  }

  private prepareRoll(previousChampionId?: string): Promise<Roll> {
    const roll = this.buildRoll(previousChampionId);
    // The error shows when the button is pressed, not before.
    roll.catch(() => undefined);
    return roll;
  }

  private async buildRoll(previousChampionId?: string): Promise<Roll> {
    const game = await this.game;
    const build = randomBuild(game, previousChampionId);
    const championPool = shuffle(game.champions)
      .filter((champion) => champion !== build.champion)
      .slice(0, CHAMPION_POOL);
    const itemPool = shuffle(game.legendaries).slice(0, ITEM_POOL);
    const [splash] = await Promise.all([
      preloadFirst(build.champion.splashes),
      preloadAll([build.champion, ...championPool, ...build.items, ...itemPool]),
    ]);
    return { ...build, splash, championPool, itemPool };
  }
}

function preload(url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve();
    image.onerror = reject;
    image.src = url;
  });
}

function limited(work: Promise<unknown>): Promise<unknown> {
  return Promise.race([work, new Promise((resolve) => setTimeout(resolve, PRELOAD_LIMIT_MS))]);
}

async function preloadAll(entries: { icon: string }[]): Promise<void> {
  await limited(Promise.allSettled(entries.map(({ icon }) => preload(icon))));
}

/** The first of the images that exists. */
async function preloadFirst(urls: string[]): Promise<string> {
  for (const url of urls) {
    try {
      await limited(preload(url));
      return url;
    } catch {
      // Try the next one.
    }
  }
  return urls[urls.length - 1];
}

function createConfetti(): ConfettiPiece[] {
  const between = (min: number, max: number) => min + Math.random() * (max - min);
  return Array.from({ length: CONFETTI_PIECES }, (_, i) => ({
    left: `${between(0, 100)}%`,
    color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
    drift: `${between(-8, 8)}rem`,
    spin: `${between(-900, 900)}deg`,
    duration: `${between(1.6, 3)}s`,
    delay: `${between(0, 0.5)}s`,
  }));
}
