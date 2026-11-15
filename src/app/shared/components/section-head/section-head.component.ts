import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';

export interface TitlePart {
  text: string;
  /** Legacy phrase boundary; every part shares the same display treatment. */
  em?: boolean;
}

/** Translated section heading with a quiet navigation link. */
@Component({
  selector: 'app-section-head',
  imports: [RouterLink, TranslatePipe],
  template: `
    <div class="sec-head">
      <div>
        @if (label(); as l) {
          <span class="idx-lbl">{{ l }}</span>
        }
        <h2 class="display vero">
          <span class="ln">
            <span>
              @for (part of titleParts(); track $index) {
                @if (part.em) {
                  <span>{{ part.text }}</span>
                } @else {
                  {{ part.text }}
                }
              }
            </span>
          </span>
        </h2>
      </div>
      @if (moreLink(); as link) {
        <a class="more" [routerLink]="link">
          {{ moreLabel() || ('common.viewAll' | translate) }}
          <em aria-hidden="true">→</em>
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
      margin-block-end: 16px;
    }

    .more em {
      display: inline-block;
      transition:
        color 160ms var(--ease),
        background-color 160ms var(--ease),
        border-color 160ms var(--ease),
        opacity 160ms var(--ease);
    }

    .more:hover em {
      transform: none;
    }

    :host-context(html[dir='rtl']) .more em {
      transform: scaleX(-1);
    }

    :host-context(html[dir='rtl']) .more:hover em {
      transform: scaleX(-1);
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
