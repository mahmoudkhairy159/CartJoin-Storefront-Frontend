import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { SkeletonComponent as SharedSkeletonComponent, type SkeletonKind as SharedKind } from '@cartjoin/dashboard-core/skeleton';

export type SkeletonKind = SharedKind | 'line' | 'block';

@Component({
  selector: 'app-skeleton',
  imports: [SharedSkeletonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (_ of items(); track $index; let first = $first) {
      <cj-skeleton [kind]="sharedKind()" [columns]="columns()" [label]="first ? label() : undefined"
        [class.product-card]="kind() === 'card'" />
    }
  `,
  styles: `
    :host {
      display: contents;
    }
    cj-skeleton {
      --cj-skeleton-base: var(--sunken);
      --cj-skeleton-highlight: var(--hairline);
    }
    cj-skeleton.product-card {
      --cj-skeleton-card-media-ratio: var(--storefront-skeleton-ratio, 4 / 5);
      --cj-skeleton-card-size: auto;
      --cj-skeleton-card-media-order: -1;
      --cj-skeleton-card-padding: 0;
    }
  `,
})
export class SkeletonComponent {
  readonly kind = input<SkeletonKind>('block');
  readonly count = input(1);
  readonly columns = input(4);
  readonly label = input<string>();

  protected readonly sharedKind = computed<SharedKind>(() => {
    const kind = this.kind();
    return kind === 'line' ? 'text' : kind === 'block' ? 'card' : kind;
  });
  protected readonly items = computed(() => Array.from({ length: Math.max(1, Math.min(25, this.count())) }));
}
