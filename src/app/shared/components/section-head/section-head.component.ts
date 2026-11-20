import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';

import { IconComponent } from '@shared/icons';

export interface TitlePart {
  text: string;
  /** Legacy phrase boundary; every part shares the same display treatment. */
  em?: boolean;
}

/** Translated section heading with a quiet navigation link. */
@Component({
  selector: 'app-section-head',
  imports: [RouterLink, TranslatePipe, IconComponent],
  template: `
    <div class="sec-head">
      <div>
        @if (label(); as l) {
          <span class="idx-lbl">{{ l }}</span>
        }
        <h2 class="display">
          @for (part of titleParts(); track $index) {
            {{ part.text }}
          }
        </h2>
      </div>
      @if (moreLink(); as link) {
        <a class="more" [routerLink]="link">
          {{ moreLabel() || ('common.viewAll' | translate) }}
          <app-icon name="arrow-right" />
        </a>
      }
    </div>
  `,
  styles: `
    :host {
      display: block;
    }

    .idx-lbl {
      display: inline-flex;
      margin-block-end: 8px;
      font-size: var(--cj-text-sm);
      color: var(--muted);
    }

    h2 {
      text-wrap: balance;
    }

    .more {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-block-size: 44px;
    }

    .more app-icon {
      transition: translate var(--dur-fast) var(--ease);
    }

    @media (hover: hover) and (prefers-reduced-motion: no-preference) {
      .more:hover app-icon {
        translate: 2px 0;
      }

      :host-context([dir='rtl']) .more:hover app-icon {
        translate: -2px 0;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SectionHeadComponent {
  /** Micro index label above the title (already translated). */
  readonly label = input<string | null | undefined>(null);
  readonly titleParts = input<TitlePart[]>([]);
  readonly moreLink = input<string | unknown[] | null | undefined>(null);
  /** Defaults to `common.viewAll`. */
  readonly moreLabel = input<string | null | undefined>(null);
}
