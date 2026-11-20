import { DOCUMENT } from '@angular/common';
import { Directive, ElementRef, OnDestroy, effect, inject, input } from '@angular/core';

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'summary',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

/**
 * Modal focus management for dialogs, drawers and sheets:
 * when `appFocusTrap` becomes true it remembers the trigger, moves focus to
 * the first focusable child (or the host), keeps Tab / Shift+Tab inside the
 * host, and returns focus to the trigger when it becomes false or the host is
 * destroyed.
 *
 * ```html
 * <aside role="dialog" aria-modal="true" [appFocusTrap]="isOpen()">…</aside>
 * @if (open()) { <div role="dialog" aria-modal="true" appFocusTrap>…</div> }
 * ```
 */
@Directive({
  selector: '[appFocusTrap]',
  host: { '(keydown.tab)': 'onTab($event)', '(keydown.shift.tab)': 'onTab($event)' },
})
export class FocusTrapDirective implements OnDestroy {
  /** Active state; an empty attribute (`appFocusTrap`) means always active. */
  readonly appFocusTrap = input<boolean | ''>(true);

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly document = inject(DOCUMENT);
  private returnTo: HTMLElement | null = null;
  private active = false;

  constructor() {
    effect(() => {
      const on = this.appFocusTrap() !== false;
      if (on && !this.active) {
        this.activate();
      } else if (!on && this.active) {
        this.release();
      }
    });
  }

  ngOnDestroy(): void {
    if (this.active) {
      this.release();
    }
  }

  protected onTab(event: Event): void {
    if (!this.active) {
      return;
    }
    const items = this.focusables();
    if (!items.length) {
      event.preventDefault();
      this.host.focus();
      return;
    }
    const first = items[0]!;
    const last = items[items.length - 1]!;
    const current = this.document.activeElement;
    const backwards = (event as KeyboardEvent).shiftKey;
    if (backwards && (current === first || current === this.host)) {
      event.preventDefault();
      last.focus();
    } else if (!backwards && current === last) {
      event.preventDefault();
      first.focus();
    }
  }

  private activate(): void {
    this.active = true;
    const current = this.document.activeElement;
    this.returnTo = current instanceof HTMLElement ? current : null;
    if (!this.host.hasAttribute('tabindex')) {
      this.host.setAttribute('tabindex', '-1');
    }
    // Wait a frame so content projected in the same change detection exists.
    queueMicrotask(() => (this.focusables()[0] ?? this.host).focus({ preventScroll: true }));
  }

  private release(): void {
    this.active = false;
    const target = this.returnTo;
    this.returnTo = null;
    if (target?.isConnected) {
      target.focus({ preventScroll: true });
    }
  }

  private focusables(): HTMLElement[] {
    return Array.from(this.host.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
      (el) => !el.closest('[inert]') && el.getClientRects().length > 0,
    );
  }
}
