import { DOCUMENT } from '@angular/common';
import { Directive, ElementRef, OnDestroy, OnInit, inject, output } from '@angular/core';

/**
 * `[appStickyCta]` — put it on the PDP buy row. Emits `stickyChange(true)`
 * once the row has scrolled *above* the viewport (so the fixed buy bar should
 * show) and `false` when it is back in view or the footer is visible.
 * The footer must remain reachable without the fixed purchase bar covering its controls.
 */
@Directive({ selector: '[appStickyCta]' })
export class StickyCtaDirective implements OnInit, OnDestroy {
  readonly stickyChange = output<boolean>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly document = inject(DOCUMENT);
  private observer: IntersectionObserver | null = null;
  private footerObserver: IntersectionObserver | null = null;
  private rowAbove = false;
  private footerVisible = false;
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
      this.rowAbove = !entry.isIntersecting && entry.boundingClientRect.top < 0;
      this.updateVisibility();
    });
    this.observer.observe(this.host);
    const footer = this.document.querySelector('app-footer footer');
    if (footer) {
      this.footerObserver = new IntersectionObserver((entries) => {
        const entry = entries[0];
        if (!entry) return;
        this.footerVisible = entry.isIntersecting;
        this.updateVisibility();
      });
      this.footerObserver.observe(footer);
    }
  }

  private updateVisibility(): void {
    const sticky = this.rowAbove && !this.footerVisible;
    if (sticky !== this.last) {
      this.last = sticky;
      this.stickyChange.emit(sticky);
    }
  }

  ngOnDestroy(): void {
    this.observer?.disconnect();
    this.footerObserver?.disconnect();
  }
}
