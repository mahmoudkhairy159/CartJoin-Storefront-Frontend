import { Directive, ElementRef, OnDestroy, OnInit, inject, output } from '@angular/core';

/**
 * `[appStickyCta]` — put it on the PDP buy row. Emits `stickyChange(true)`
 * once the row has scrolled *above* the viewport (so the fixed buy bar should
 * show) and `false` when it is back in view. Only emits on change.
 */
@Directive({ selector: '[appStickyCta]' })
export class StickyCtaDirective implements OnInit, OnDestroy {
  readonly stickyChange = output<boolean>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private observer: IntersectionObserver | null = null;
  private last = false;

  ngOnInit(): void {
    if (typeof IntersectionObserver === 'undefined') {
      return;
    }
    this.observer = new IntersectionObserver((entries) => {
      const entry = entries[0];
      if (!entry) {
        return;
      }
      const sticky = !entry.isIntersecting && entry.boundingClientRect.top < 0;
      if (sticky !== this.last) {
        this.last = sticky;
        this.stickyChange.emit(sticky);
      }
    });
    this.observer.observe(this.host);
  }

  ngOnDestroy(): void {
    this.observer?.disconnect();
  }
}
