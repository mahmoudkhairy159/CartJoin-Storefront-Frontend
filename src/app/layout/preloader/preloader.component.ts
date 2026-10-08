import { ChangeDetectionStrategy, Component, DestroyRef, afterNextRender, inject, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { easeOutCubic, prefersReducedMotion } from '@shared/effects/motion.util';

const SESSION_KEY = 'noor.storefront.preloaded';

/**
 * `<app-preloader>` — Vero-style curtain: three stacked mixed-case lines
 * over a hairline that fills 0→100% in 1.9s, then the curtain lifts. Shown
 * once per browser session; skipped entirely under reduced motion.
 */
@Component({
  selector: 'app-preloader',
  imports: [TranslatePipe],
  template: `
    @if (visible()) {
      <div class="pre" [class.done]="done()" aria-hidden="true">
        <div class="pre-w">
          <div class="pre-t vero">
            <span class="ln"><span>{{ 'preloader.l1' | translate }}</span></span>
            <span class="ln"><span><em>{{ 'preloader.l2a' | translate }}</em> {{ 'preloader.l2b' | translate }}</span></span>
            <span class="ln"><span>{{ 'preloader.l3a' | translate }} <em>{{ 'preloader.l3b' | translate }}</em> {{ 'preloader.l3c' | translate }}</span></span>
          </div>
          <div class="pre-r"><i [style.--w]="pct() + '%'"></i></div>
          <div class="pre-n">{{ pct() }}%</div>
        </div>
      </div>
    }
  `,
  styles: `
    .pre {
      position: fixed;
      inset: 0;
      z-index: 1000;
      background: var(--paper);
      color: var(--ink);
      display: grid;
      place-items: center;
      padding: clamp(20px, 4vw, 56px);
      transition: transform 1.1s var(--ease-curtain);
      will-change: transform;

      &.done {
        transform: translateY(-100%);
      }
    }

    .pre-w {
      width: min(720px, 90vw);
      text-align: center;
    }

    .pre-t {
      font-family: var(--font-display);
      font-weight: 300;
      font-size: clamp(26px, 3.6vw, 46px);
      line-height: 1.15;
      letter-spacing: -0.01em;

      em {
        font-family: var(--font-accent);
        font-style: italic;
        text-transform: none;
        font-weight: 400;
        font-size: 1.08em;
        color: var(--accent);
        opacity: 1;
      }

      .ln > span {
        transform: translateY(110%);
        animation: lnin 1s var(--ease) forwards;
      }

      .ln:nth-child(1) > span {
        animation-delay: 0.1s;
      }

      .ln:nth-child(2) > span {
        animation-delay: 0.22s;
      }

      .ln:nth-child(3) > span {
        animation-delay: 0.34s;
      }
    }

    @keyframes lnin {
      to {
        transform: none;
      }
    }

    .pre-r {
      margin-top: 34px;
      height: 1px;
      background: var(--line);
      position: relative;

      i {
        position: absolute;
        inset-inline-start: 0;
        top: 0;
        height: 100%;
        width: var(--w, 0%);
        background: currentColor;
        transition: width 0.12s linear;
      }
    }

    .pre-n {
      font-family: var(--font-body);
      font-size: 11px;
      letter-spacing: 0.2em;
      margin-top: 10px;
      text-align: end;
      font-variant-numeric: tabular-nums;
      opacity: 0.7;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PreloaderComponent {
  readonly visible = signal(false);
  readonly done = signal(false);
  readonly pct = signal(0);

  private frame = 0;
  private readonly timers: ReturnType<typeof setTimeout>[] = [];

  constructor() {
    if (alreadyShown() || prefersReducedMotion()) {
      return;
    }
    markShown();
    this.visible.set(true);
    afterNextRender(() => this.run());
    inject(DestroyRef).onDestroy(() => {
      cancelAnimationFrame(this.frame);
      this.timers.forEach(clearTimeout);
    });
  }

  private run(): void {
    const start = performance.now();
    const step = (now: number): void => {
      const k = Math.min(1, (now - start) / 1900);
      this.pct.set(Math.round(100 * easeOutCubic(k)));
      if (k < 1) {
        this.frame = requestAnimationFrame(step);
        return;
      }
      this.timers.push(
        setTimeout(() => {
          this.done.set(true);
          this.timers.push(setTimeout(() => this.visible.set(false), 1200));
        }, 250),
      );
    };
    this.frame = requestAnimationFrame(step);
  }
}

function alreadyShown(): boolean {
  try {
    return sessionStorage.getItem(SESSION_KEY) === '1';
  } catch {
    return true;
  }
}

function markShown(): void {
  try {
    sessionStorage.setItem(SESSION_KEY, '1');
  } catch {
    /* private mode — show every time, harmless */
  }
}
