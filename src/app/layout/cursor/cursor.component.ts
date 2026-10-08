import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnDestroy,
  OnInit,
  ViewEncapsulation,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { hasFinePointer, prefersReducedMotion } from '@shared/effects/motion.util';

/**
 * `<app-cursor>` — custom cursor: a dot that snaps to the pointer and a ring
 * that lags behind (lerp .18). State classes come from the hovered element:
 * `hot` on links/buttons, `txt` in text fields, `view` (with the "View"
 * label) over `.photo`, `.card` and `a.media`, `down` while pressed.
 * Fine pointers only; disabled under reduced motion. Styles are global
 * (`ViewEncapsulation.None`) because the native cursor is hidden on `<html>`.
 */
@Component({
  selector: 'app-cursor',
  imports: [TranslatePipe],
  encapsulation: ViewEncapsulation.None,
  template: `
    @if (enabled) {
      <div id="cur" aria-hidden="true" [class.hot]="hot()" [class.txt]="txt()" [class.view]="view()" [class.down]="down()">
        <div class="ring" #ring></div>
        <div class="dot" #dot></div>
        <span class="lbl" #lbl>{{ 'cursor.view' | translate }}</span>
      </div>
    }
  `,
  styles: `
    @media (hover: hover) and (pointer: fine) {
      html.cur-on,
      html.cur-on a,
      html.cur-on button,
      html.cur-on input,
      html.cur-on select,
      html.cur-on textarea,
      html.cur-on label,
      html.cur-on summary {
        cursor: none;
      }

      #cur {
        position: fixed;
        top: 0;
        left: 0;
        z-index: 999;
        pointer-events: none;
        /* difference blending inverts whatever is underneath, so the cursor is drawn in pure white on purpose. */
        mix-blend-mode: difference;
      }

      #cur .dot {
        position: absolute;
        width: 6px;
        height: 6px;
        border-radius: 50%;
        background: white;
        transform: translate(-50%, -50%);
        transition: opacity 0.2s;
      }

      #cur .ring {
        position: absolute;
        width: 34px;
        height: 34px;
        border-radius: 50%;
        border: 1.5px solid white;
        transition:
          width 0.35s var(--ease),
          height 0.35s var(--ease),
          opacity 0.3s,
          border-color 0.3s,
          background 0.3s;
        transform: translate(-50%, -50%);
      }

      #cur.hot .ring {
        width: 56px;
        height: 56px;
        border-color: var(--accent);
      }

      #cur.txt .ring {
        width: 4px;
        height: 28px;
        border-radius: 2px;
        border: 0;
        background: white;
      }

      #cur.down .ring {
        width: 24px;
        height: 24px;
      }

      #cur .lbl {
        position: absolute;
        font-size: 9px;
        letter-spacing: 0.28em;
        text-transform: uppercase;
        color: var(--paper);
        opacity: 0;
        transition: opacity 0.3s;
        font-weight: 600;
        white-space: nowrap;
        transform: translate(-50%, -50%);
      }

      #cur.view {
        mix-blend-mode: normal;
      }

      #cur.view .ring {
        width: 76px;
        height: 76px;
        background: var(--ink);
        border: 0;
        opacity: 0.96;
      }

      #cur.view .lbl {
        opacity: 1;
      }

      #cur.view .dot {
        opacity: 0;
      }
    }

    @media not ((hover: hover) and (pointer: fine)) {
      #cur {
        display: none;
      }
    }

    @media (prefers-reduced-motion: reduce) {
      html.cur-on,
      html.cur-on a,
      html.cur-on button {
        cursor: auto;
      }

      #cur {
        display: none;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CursorComponent implements OnInit, OnDestroy {
  readonly enabled = hasFinePointer() && !prefersReducedMotion();
  readonly hot = signal(false);
  readonly txt = signal(false);
  readonly view = signal(false);
  readonly down = signal(false);

  private readonly document = inject(DOCUMENT);
  private readonly ring = viewChild<ElementRef<HTMLElement>>('ring');
  private readonly dot = viewChild<ElementRef<HTMLElement>>('dot');
  private readonly lbl = viewChild<ElementRef<HTMLElement>>('lbl');

  private mx = 0;
  private my = 0;
  private rx = 0;
  private ry = 0;
  private frame = 0;

  ngOnInit(): void {
    if (!this.enabled) {
      return;
    }
    const win = this.document.defaultView;
    this.mx = this.rx = (win?.innerWidth ?? 0) / 2;
    this.my = this.ry = (win?.innerHeight ?? 0) / 2;
    this.document.documentElement.classList.add('cur-on');
    this.document.addEventListener('mousemove', this.onMove, { passive: true });
    this.document.addEventListener('mousedown', this.onDown);
    this.document.addEventListener('mouseup', this.onUp);
    this.frame = requestAnimationFrame(this.loop);
  }

  ngOnDestroy(): void {
    if (!this.enabled) {
      return;
    }
    cancelAnimationFrame(this.frame);
    this.document.documentElement.classList.remove('cur-on');
    this.document.removeEventListener('mousemove', this.onMove);
    this.document.removeEventListener('mousedown', this.onDown);
    this.document.removeEventListener('mouseup', this.onUp);
  }

  private readonly onMove = (event: MouseEvent): void => {
    this.mx = event.clientX;
    this.my = event.clientY;
    const dot = this.dot()?.nativeElement;
    if (dot) {
      dot.style.transform = `translate(${this.mx}px, ${this.my}px) translate(-50%, -50%)`;
    }
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }
    const media = target.closest('.photo, .card, a.media');
    const hot = target.closest('a, button, summary, [role="button"], .chip, .addr, .radio, .toggle');
    const txt = target.closest('input, textarea, [contenteditable="true"]');
    this.view.set(!!media);
    this.hot.set(!!hot && !media);
    this.txt.set(!!txt);
  };

  private readonly onDown = (): void => this.down.set(true);
  private readonly onUp = (): void => this.down.set(false);

  private readonly loop = (): void => {
    this.rx += (this.mx - this.rx) * 0.18;
    this.ry += (this.my - this.ry) * 0.18;
    const transform = `translate(${this.rx.toFixed(2)}px, ${this.ry.toFixed(2)}px) translate(-50%, -50%)`;
    const ring = this.ring()?.nativeElement;
    const lbl = this.lbl()?.nativeElement;
    if (ring) {
      ring.style.transform = transform;
    }
    if (lbl) {
      lbl.style.transform = transform;
    }
    this.frame = requestAnimationFrame(this.loop);
  };
}
