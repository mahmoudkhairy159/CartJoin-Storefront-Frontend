import { Injectable, signal } from '@angular/core';

export type ToastTone = 'neutral' | 'success' | 'danger';

export interface Toast {
  id: number;
  message: string;
  translate: boolean;
  tone: ToastTone;
  /** Optional undo affordance — the toast stays 5s and renders an "Undo" pill. */
  undo?: () => void;
}

interface ToastOptions {
  translate?: boolean;
  tone?: ToastTone;
  undo?: () => void;
}

/** One toast at a time (the prototype's bottom pill); rendered by the layout. */
@Injectable({ providedIn: 'root' })
export class ToastService {
  private readonly currentSignal = signal<Toast | null>(null);
  private timer: ReturnType<typeof setTimeout> | null = null;
  private nextId = 1;

  readonly current = this.currentSignal.asReadonly();

  show(message: string, options: ToastOptions = {}): void {
    const toast: Toast = {
      id: this.nextId++,
      message,
      translate: options.translate ?? true,
      tone: options.tone ?? 'neutral',
      undo: options.undo,
    };
    this.currentSignal.set(toast);
    if (this.timer) {
      clearTimeout(this.timer);
    }
    this.timer = setTimeout(() => this.dismiss(toast.id), toast.undo ? 5000 : 2400);
  }

  dismiss(id?: number): void {
    if (id === undefined || this.currentSignal()?.id === id) {
      this.currentSignal.set(null);
    }
  }
}
