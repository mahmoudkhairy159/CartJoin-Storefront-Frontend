import { DOCUMENT } from '@angular/common';
import { Injectable, inject, signal } from '@angular/core';

/**
 * One rAF-throttled, passive scroll listener for the whole app. Parallax,
 * the header progress hairline and the back-to-top button all read from here
 * instead of attaching their own listeners.
 */
@Injectable({ providedIn: 'root' })
export class ScrollService {
  private readonly document = inject(DOCUMENT);
  private readonly ySignal = signal(0);
  private readonly progressSignal = signal(0);
  private ticking = false;

  /** `window.scrollY` in px. */
  readonly y = this.ySignal.asReadonly();
  /** 0..1 fraction of the scrollable document that has been scrolled. */
  readonly progress = this.progressSignal.asReadonly();

  constructor() {
    const win = this.document.defaultView;
    if (!win) {
      return;
    }
    this.measure();
    win.addEventListener('scroll', this.onScroll, { passive: true });
    win.addEventListener('resize', this.onScroll, { passive: true });
  }

  private readonly onScroll = (): void => {
    if (this.ticking) {
      return;
    }
    this.ticking = true;
    requestAnimationFrame(() => {
      this.ticking = false;
      this.measure();
    });
  };

  private measure(): void {
    const win = this.document.defaultView;
    const root = this.document.documentElement;
    if (!win) {
      return;
    }
    const y = win.scrollY;
    const max = root.scrollHeight - root.clientHeight;
    this.ySignal.set(y);
    this.progressSignal.set(max > 0 ? Math.min(1, Math.max(0, y / max)) : 0);
  }
}
