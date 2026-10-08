import { Injectable, signal } from '@angular/core';

/**
 * ⌘K command palette state. The header search field, the 404 page and the
 * keyboard shortcuts (⌘K / ctrl+K / `/`) all call `open()`; the layout
 * renders `<app-palette>` once.
 */
@Injectable({ providedIn: 'root' })
export class PaletteService {
  private readonly openSignal = signal(false);

  readonly isOpen = this.openSignal.asReadonly();

  open(): void {
    this.openSignal.set(true);
  }

  close(): void {
    this.openSignal.set(false);
  }

  toggle(): void {
    this.openSignal.update((open) => !open);
  }
}
