import { isPlatformBrowser, NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  PLATFORM_ID,
  TemplateRef,
  effect,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { MeasuredBannerDirective } from '@core/measurement/measured-banner.directive';
import { Banner } from '@domain/models/storefront.model';
import { IconComponent } from '@shared/icons';
import { PromoTileComponent } from './promo-tile.component';

export type PromoShelfLayout = 'single' | 'pair' | 'trio' | 'rail';

/** Layout by count: one band, two equal tiles, lead + two stacked, lead + rail. */
export function promoShelfLayout(count: number): PromoShelfLayout {
  return count <= 1 ? 'single' : count === 2 ? 'pair' : count === 3 ? 'trio' : 'rail';
}

/** The schedule line is minute-precise; a slow tick is enough. */
const CLOCK_TICK_MS = 60_000;

/**
 * Home promotion shelf (`homepage_promo`): several campaigns read as one
 * deliberate shelf. Desktop layout follows the count; below 768px every count
 * becomes one swipeable rail where the next tile peeks.
 */
@Component({
  selector: 'app-promo-shelf',
  imports: [
    NgTemplateOutlet,
    TranslatePipe,
    IconComponent,
    MeasuredBannerDirective,
    PromoTileComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './promo-shelf.component.html',
  styleUrl: './promo-shelf.component.scss',
})
export class PromoShelfComponent {
  readonly banners = input.required<Banner[]>();
  /** `banner_schedule.server_time`, so the schedule line runs on the server clock. */
  readonly serverTime = input<string | null | undefined>(null);
  /** Banner slot this shelf renders, for measurement markup (hero campaigns reuse the shelf). */
  readonly placement = input<'homepage_promo' | 'homepage_hero'>('homepage_promo');
  /** The lead campaign's title is the page h1 (hero campaigns lead the home page). */
  readonly pageHeading = input(false);
  readonly statement = input<TemplateRef<unknown> | null>(null);
  readonly prioritizeLead = input(true);
  readonly supporting = input(false);

  readonly layout = computed(() => promoShelfLayout(this.banners().length));
  readonly compactPair = computed(() => this.supporting() && this.layout() === 'pair');
  readonly lead = computed(() => this.banners()[0]);
  readonly rest = computed(() => this.banners().slice(1));
  readonly leadKind = computed(() => {
    if (this.statement()) return 'window';
    if (this.layout() === 'single') return 'band';
    return this.layout() === 'pair' ? 'tile' : 'lead';
  });

  private readonly offset = computed(() => {
    const server = Date.parse(this.serverTime() ?? '');
    return Number.isFinite(server) ? server - Date.now() : 0;
  });
  private readonly tick = signal(Date.now());
  readonly now = computed(() => this.tick() + this.offset());

  private readonly shelfRef = viewChild<ElementRef<HTMLElement>>('shelf');
  private readonly railRef = viewChild<ElementRef<HTMLElement>>('rail');
  /** Keyboard focus only lands on a container that actually scrolls. */
  readonly shelfScrolls = signal(false);
  readonly railScrolls = signal(false);
  readonly railAtStart = signal(true);
  readonly railAtEnd = signal(false);

  constructor() {
    const destroyRef = inject(DestroyRef);
    if (!isPlatformBrowser(inject(PLATFORM_ID))) return;

    const timer = setInterval(() => this.tick.set(Date.now()), CLOCK_TICK_MS);
    destroyRef.onDestroy(() => clearInterval(timer));

    // Re-measure whenever the containers or the campaigns change, and on resize.
    effect((cleanup) => {
      this.banners();
      this.statement();
      const shelf = this.shelfRef()?.nativeElement;
      const rail = this.railRef()?.nativeElement;
      if (typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(() => this.measure());
      for (const element of [shelf, rail]) {
        if (element) observer.observe(element);
      }
      const frame = requestAnimationFrame(() => this.measure());
      cleanup(() => {
        observer.disconnect();
        cancelAnimationFrame(frame);
      });
    });
  }

  scrollRail(direction: 1 | -1): void {
    const rail = this.railRef()?.nativeElement;
    if (!rail) return;
    const rtl = getComputedStyle(rail).direction === 'rtl';
    const reduce = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    rail.scrollBy({
      left: direction * (rtl ? -1 : 1) * rail.clientWidth * 0.8,
      behavior: reduce ? 'auto' : 'smooth',
    });
  }

  measure(): void {
    const shelf = this.shelfRef()?.nativeElement;
    const rail = this.railRef()?.nativeElement;
    this.shelfScrolls.set(!!shelf && shelf.scrollWidth - shelf.clientWidth > 1);
    this.railScrolls.set(!!rail && rail.scrollWidth - rail.clientWidth > 1);
    if (rail) {
      // RTL scrollLeft runs 0 → negative, so measure on its magnitude.
      const offset = Math.abs(rail.scrollLeft);
      this.railAtStart.set(offset < 4);
      this.railAtEnd.set(rail.scrollWidth - rail.clientWidth - offset < 4);
    }
  }
}
