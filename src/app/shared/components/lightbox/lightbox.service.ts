import { Injectable, computed, signal } from '@angular/core';
import type { ImageSource } from '@cartjoin/dashboard-core/image';

/** Full-screen image viewer (review photos, gallery zoom). Rendered by the layout. */
@Injectable({ providedIn: 'root' })
export class LightboxService {
  private readonly urlSignal = signal<string | null>(null);

  readonly alt = signal('');
  readonly sources = signal<readonly ImageSource[] | undefined>(undefined);

  readonly url = this.urlSignal.asReadonly();
  readonly isOpen = computed(() => this.urlSignal() !== null);

  open(url: string, alt = '', sources?: readonly ImageSource[]): void {
    this.alt.set(alt);
    this.sources.set(sources);
    this.urlSignal.set(url);
  }

  close(): void {
    this.urlSignal.set(null);
    this.sources.set(undefined);
  }
}
