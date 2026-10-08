import { Injectable, TemplateRef, computed, signal } from '@angular/core';

/**
 * Side drawer (size guide, proof-of-payment upload, mobile filters). Features
 * hand in a `TemplateRef` + optional context; the layout renders it inside
 * `<app-drawer>` with a scrim. One drawer at a time.
 */
@Injectable({ providedIn: 'root' })
export class DrawerService {
  private readonly templateSignal = signal<TemplateRef<unknown> | null>(null);
  private readonly contextSignal = signal<object | undefined>(undefined);

  readonly template = this.templateSignal.asReadonly();
  readonly context = this.contextSignal.asReadonly();
  readonly isOpen = computed(() => this.templateSignal() !== null);

  open(template: TemplateRef<unknown>, context?: object): void {
    this.contextSignal.set(context);
    this.templateSignal.set(template);
  }

  close(): void {
    this.templateSignal.set(null);
    this.contextSignal.set(undefined);
  }

  toggle(template: TemplateRef<unknown>, context?: object): void {
    if (this.templateSignal() === template) {
      this.close();
    } else {
      this.open(template, context);
    }
  }
}
