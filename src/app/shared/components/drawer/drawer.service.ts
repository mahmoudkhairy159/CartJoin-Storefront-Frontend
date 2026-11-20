import { Injectable, TemplateRef, computed, signal } from '@angular/core';

/**
 * Side drawer (size guide, proof-of-payment upload, mobile filters). Features
 * hand in a `TemplateRef` + optional context and an optional accessible
 * `label` (already translated) that names the dialog; the layout renders it
 * inside `<app-drawer>` with a scrim. One drawer at a time.
 */
@Injectable({ providedIn: 'root' })
export class DrawerService {
  private readonly templateSignal = signal<TemplateRef<unknown> | null>(null);
  private readonly contextSignal = signal<object | undefined>(undefined);
  private readonly labelSignal = signal<string | null>(null);

  readonly template = this.templateSignal.asReadonly();
  readonly context = this.contextSignal.asReadonly();
  readonly label = this.labelSignal.asReadonly();
  readonly isOpen = computed(() => this.templateSignal() !== null);

  open(template: TemplateRef<unknown>, context?: object, label?: string): void {
    this.contextSignal.set(context);
    this.labelSignal.set(label ?? null);
    this.templateSignal.set(template);
  }

  close(): void {
    this.templateSignal.set(null);
    this.contextSignal.set(undefined);
    this.labelSignal.set(null);
  }

  toggle(template: TemplateRef<unknown>, context?: object, label?: string): void {
    if (this.templateSignal() === template) {
      this.close();
    } else {
      this.open(template, context, label);
    }
  }
}
