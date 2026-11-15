import { Injectable, computed, signal } from '@angular/core';

/** Full-screen image viewer (review photos, gallery zoom). Rendered by the layout. */
@Injectable({ providedIn: 'root' })
export class LightboxService {
  private readonly urlSignal = signal<string | null>(null);

  readonly alt = signal('');

  readonly url = this.urlSignal.asReadonly();
  readonly isOpen = computed(() => this.urlSignal() !== null);

  open(url: string, alt = ''): void {
    this.alt.set(alt);
    this.urlSignal.set(url);
  }

  close(): void {
    this.urlSignal.set(null);
  }
}
