import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, linkedSignal, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { PriceLimits, clampPriceRange } from '../shop-filters';

export interface PriceChange {
  minPrice: string | null;
  maxPrice: string | null;
}

/**
 * Dual-thumb price slider bound to min/max fields. Limits come from the
 * facets' `min_price`/`max_price`; changes apply on thumb release and on
 * field blur/Enter (debounced), so there is no Apply button. A typed range
 * with min > max is flagged and not applied.
 */
@Component({
  selector: 'app-price-range',
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (limits(); as range) {
      <div class="slider" [style.--lo]="pct(lo()) + '%'" [style.--hi]="pct(hi()) + '%'">
        <div class="track" aria-hidden="true"><i></i></div>
        <input
          type="range"
          [min]="range.min"
          [max]="range.max"
          [step]="step()"
          [value]="lo()"
          [attr.aria-label]="'shopFilters.priceMin' | translate"
          [attr.aria-valuetext]="lo() + ' ' + currency()"
          (input)="slide('lo', $event)"
          (change)="commit(0)"
        />
        <input
          type="range"
          [min]="range.min"
          [max]="range.max"
          [step]="step()"
          [value]="hi()"
          [attr.aria-label]="'shopFilters.priceMax' | translate"
          [attr.aria-valuetext]="hi() + ' ' + currency()"
          (input)="slide('hi', $event)"
          (change)="commit(0)"
        />
      </div>
    }
    <div class="fields">
      <label class="money">
        <span class="sr-only">{{ 'shopFilters.priceMin' | translate }}</span>
        <input
          type="text"
          inputmode="decimal"
          autocomplete="off"
          [value]="minText()"
          [placeholder]="limits()?.min ?? ('shop.min' | translate)"
          [attr.aria-invalid]="invalid() || null"
          [attr.aria-describedby]="invalid() ? errorId : null"
          (input)="minText.set(field($event))"
          (blur)="commit()"
          (keydown.enter)="commit(0)"
        />
        <span class="cur" aria-hidden="true">{{ currency() }}</span>
      </label>
      <span class="dash" aria-hidden="true">–</span>
      <label class="money">
        <span class="sr-only">{{ 'shopFilters.priceMax' | translate }}</span>
        <input
          type="text"
          inputmode="decimal"
          autocomplete="off"
          [value]="maxText()"
          [placeholder]="limits()?.max ?? ('shop.max' | translate)"
          [attr.aria-invalid]="invalid() || null"
          [attr.aria-describedby]="invalid() ? errorId : null"
          (input)="maxText.set(field($event))"
          (blur)="commit()"
          (keydown.enter)="commit(0)"
        />
        <span class="cur" aria-hidden="true">{{ currency() }}</span>
      </label>
    </div>
    @if (invalid()) {
      <p class="error" [id]="errorId" role="alert">{{ 'shopFilters.priceInvalid' | translate }}</p>
    }
  `,
  styles: `
    :host {
      display: block;
      padding-block-end: var(--cj-space-1);
    }
    .slider {
      position: relative;
      block-size: var(--cj-size-touch);
    }
    /* Inset by half a thumb so the fill meets the thumb centres. */
    .track {
      position: absolute;
      inset-inline: calc(var(--cj-space-6) / 2);
      inset-block-start: 50%;
      block-size: 4px;
      margin-block-start: -2px;
      border-radius: var(--radius-full);
      background: var(--sunken);
      box-shadow: inset 0 0 0 1px var(--hairline);

      i {
        position: absolute;
        inset-block: 0;
        inset-inline-start: var(--lo);
        inset-inline-end: calc(100% - var(--hi));
        border-radius: inherit;
        background: var(--accent);
      }
    }
    input[type='range'] {
      position: absolute;
      inset: 0;
      inline-size: 100%;
      block-size: 100%;
      margin: 0;
      background: none;
      pointer-events: none;
      -webkit-appearance: none;
      appearance: none;

      &::-webkit-slider-runnable-track {
        background: none;
        block-size: var(--cj-size-touch);
      }
      &::-moz-range-track {
        background: none;
      }
      &::-webkit-slider-thumb {
        -webkit-appearance: none;
        pointer-events: auto;
        box-sizing: border-box;
        inline-size: var(--cj-space-6);
        block-size: var(--cj-space-6);
        margin-block-start: calc((var(--cj-size-touch) - var(--cj-space-6)) / 2);
        border-radius: 50%;
        background: var(--surface);
        border: 2px solid var(--accent);
        box-shadow: var(--shadow-1);
        cursor: grab;
        transition: transform var(--dur-fast) var(--ease);
      }
      &::-moz-range-thumb {
        pointer-events: auto;
        box-sizing: border-box;
        inline-size: var(--cj-space-6);
        block-size: var(--cj-space-6);
        border-radius: 50%;
        background: var(--surface);
        border: 2px solid var(--accent);
        box-shadow: var(--shadow-1);
        cursor: grab;
      }
      &:active::-webkit-slider-thumb {
        cursor: grabbing;
        transform: scale(1.08);
      }
      &:focus-visible {
        outline: none !important;
      }
      &:focus-visible::-webkit-slider-thumb {
        outline: 2px solid var(--focus);
        outline-offset: 2px;
      }
      &:focus-visible::-moz-range-thumb {
        outline: 2px solid var(--focus);
        outline-offset: 2px;
      }
    }
    .fields {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
      align-items: center;
      gap: var(--cj-space-2);
    }
    .money {
      position: relative;
      display: flex;
      align-items: center;

      input {
        inline-size: 100%;
        min-block-size: 40px;
        padding-block: 0;
        padding-inline: var(--cj-space-3) 44px;
        border: 1px solid var(--control);
        border-radius: var(--radius-sm);
        background: var(--surface);
        color: var(--ink);
        font: 400 var(--cj-text-md) / 1.4 var(--font-body);
        font-variant-numeric: tabular-nums;
        transition: border-color var(--dur-fast) var(--ease);

        &::placeholder {
          color: var(--muted);
        }
        &:hover {
          border-color: var(--ink-2);
        }
        &:focus {
          border-color: var(--accent);
        }
        &[aria-invalid='true'] {
          border-color: var(--danger);
        }
      }
    }
    .cur {
      position: absolute;
      inset-inline-end: var(--cj-space-3);
      font-size: var(--cj-text-xs);
      color: var(--muted);
      pointer-events: none;
    }
    .dash {
      color: var(--muted);
    }
    .error {
      margin: var(--cj-space-2) 0 0;
      font-size: var(--cj-text-xs);
      color: var(--danger);
    }
    @media (prefers-reduced-motion: reduce) {
      input[type='range']::-webkit-slider-thumb {
        transition: none;
      }
    }
  `,
})
export class PriceRangeComponent {
  readonly limits = input<PriceLimits | null>(null);
  readonly minPrice = input<string | null>(null);
  readonly maxPrice = input<string | null>(null);
  readonly currency = input('');
  /** Debounce before a change is applied (ms). */
  readonly delay = input(350);
  readonly changed = output<PriceChange>();

  protected readonly errorId = `price-error-${Math.random().toString(36).slice(2, 8)}`;
  protected readonly minText = linkedSignal(() => this.minPrice() ?? '');
  protected readonly maxText = linkedSignal(() => this.maxPrice() ?? '');

  protected readonly lo = computed(() => this.bound(this.minText(), this.limits()?.min ?? 0));
  protected readonly hi = computed(() => this.bound(this.maxText(), this.limits()?.max ?? 0));
  protected readonly step = computed(() => {
    const range = this.limits();
    const span = range ? range.max - range.min : 0;
    return span > 2000 ? 10 : span > 200 ? 5 : 1;
  });
  protected readonly invalid = computed(() => {
    const min = this.num(this.minText());
    const max = this.num(this.maxText());
    return min !== null && max !== null && min > max;
  });

  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.timer && clearTimeout(this.timer));
  }

  protected pct(value: number): number {
    const range = this.limits();
    if (!range || range.max <= range.min) return 0;
    return ((value - range.min) / (range.max - range.min)) * 100;
  }

  protected field(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  /** Thumbs never cross: each one stops at the other. */
  protected slide(which: 'lo' | 'hi', event: Event): void {
    const input = event.target as HTMLInputElement;
    const value = Number(input.value);
    if (which === 'lo') {
      const next = Math.min(value, this.hi());
      input.value = String(next);
      this.minText.set(String(next));
    } else {
      const next = Math.max(value, this.lo());
      input.value = String(next);
      this.maxText.set(String(next));
    }
  }

  protected commit(delay = this.delay()): void {
    if (this.invalid()) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      const next = clampPriceRange(this.minText(), this.maxText(), this.limits());
      this.minText.set(next.minPrice ?? '');
      this.maxText.set(next.maxPrice ?? '');
      if (next.minPrice !== this.minPrice() || next.maxPrice !== this.maxPrice()) {
        this.changed.emit(next);
      }
    }, delay);
  }

  private num(text: string): number | null {
    const trimmed = text.trim().replace(/,/g, '');
    if (!trimmed) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : null;
  }

  private bound(text: string, fallback: number): number {
    const range = this.limits();
    const n = this.num(text) ?? fallback;
    return range ? Math.min(Math.max(n, range.min), range.max) : n;
  }
}
