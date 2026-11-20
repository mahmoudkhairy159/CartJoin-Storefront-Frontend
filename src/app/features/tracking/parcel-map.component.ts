import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterRenderEffect,
  computed,
  input,
  signal,
  viewChild,
} from '@angular/core';

const VIEW_W = 400;
const VIEW_H = 240;
const ROUTE = 'M40 200 C 120 200, 140 80, 230 90 S 340 60, 360 40';

/**
 * The prototype's grid "map": a dashed route, a pulsing pin that sits at
 * `progress` % along the path, a destination diamond and two labels. Purely
 * illustrative — tracking stays in-account, never on a carrier site.
 */
@Component({
  selector: 'app-parcel-map',
  template: `
    <div class="map" [style.min-height.px]="minHeight()">
      <svg [attr.viewBox]="'0 0 ' + viewW + ' ' + viewH" aria-hidden="true">
        <path #route [attr.d]="route" />
      </svg>
      <span
        class="pin"
        [style.inset-inline-start.%]="pin().x"
        [style.inset-block-start.%]="pin().y"
      ></span>
      <span class="dest" style="inset-inline-start: 90%; inset-block-start: 17%"></span>
      @if (origin()) {
        <span class="lbl" style="inset-inline-start: 6%; inset-block-start: 78%">{{
          origin()
        }}</span>
      }
      @if (destination()) {
        <span class="lbl" style="inset-inline-start: 62%; inset-block-start: 8%">{{
          destination()
        }}</span>
      }
      @if (current()) {
        <span
          class="lbl ink"
          [style.inset-inline-start.%]="pin().x + 3"
          [style.inset-block-start.%]="pin().y + 12"
          >{{ current() }}</span
        >
      }
    </div>
  `,
  styles: `
    :host {
      display: block;
    }

    .map {
      border-radius: var(--radius-md);
      min-height: 240px;
      background: var(--paper-2);
      position: relative;
      overflow: hidden;

      svg {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
      }

      path {
        fill: none;
        stroke: var(--ink);
        stroke-width: 2;
        stroke-dasharray: 6 6;
      }

      .pin {
        position: absolute;
        width: 14px;
        height: 14px;
        border-radius: 50%;
        background: var(--accent);
        box-shadow: none;
        transform: translate(-50%, -50%);
        transition:
          color var(--dur-fast) var(--ease),
          background-color var(--dur-fast) var(--ease),
          border-color var(--dur-fast) var(--ease),
          opacity var(--dur-fast) var(--ease);
      }

      .dest {
        position: absolute;
        width: 12px;
        height: 12px;
        border-radius: var(--radius-xs);
        background: var(--ink);
        transform: translate(-50%, -50%) rotate(45deg);
      }

      .lbl {
        position: absolute;
        font-size: var(--cj-text-xs);
        letter-spacing: 0;
        text-transform: none;
        background: var(--paper);
        padding: 4px 8px;
        border-radius: var(--radius-xs);
        border: 1px solid var(--line);
        white-space: nowrap;

        &.ink {
          background: var(--ink);
          color: var(--paper);
          border-color: var(--ink);
        }
      }
    }

    :host-context([dir='rtl']) .map svg {
      transform: scaleX(-1);
    }
    :host-context([dir='rtl']) .map .pin {
      transform: translate(50%, -50%);
    }
    :host-context([dir='rtl']) .map .dest {
      transform: translate(50%, -50%) rotate(45deg);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ParcelMapComponent {
  private readonly path = viewChild<ElementRef<SVGPathElement>>('route');
  private readonly point = signal<{ x: number; y: number } | null>(null);

  /** 0–100 along the route. */
  readonly progress = input(0);
  readonly origin = input<string | null>(null);
  readonly destination = input<string | null>(null);
  readonly current = input<string | null>(null);
  readonly minHeight = input(240);

  readonly viewW = VIEW_W;
  readonly viewH = VIEW_H;
  readonly route = ROUTE;
  readonly pin = computed(() => this.point() ?? { x: 57, y: 37 });

  constructor() {
    afterRenderEffect(() => {
      const element = this.path()?.nativeElement;
      const fraction = Math.min(1, Math.max(0, this.progress() / 100));
      if (!element || typeof element.getTotalLength !== 'function') {
        return;
      }
      const length = element.getTotalLength();
      // A route can exist before Angular sets its d attribute during navigation.
      if (!Number.isFinite(length) || length <= 0 || !Number.isFinite(fraction)) return;
      const at = element.getPointAtLength(length * fraction);
      this.point.set({ x: (at.x / VIEW_W) * 100, y: (at.y / VIEW_H) * 100 });
    });
  }
}
