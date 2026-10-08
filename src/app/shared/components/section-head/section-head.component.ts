import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';

import { RevealDirective } from '@shared/effects/reveal.directive';

export interface TitlePart {
  text: string;
  /** Render as the one italic serif accent word (`<em>`). */
  em?: boolean;
}

/**
 * `<app-section-head [label] [titleParts] [moreLink] [moreLabel]>` — the
 * `.sec-head` block: micro index label, Vero-style mixed-case headline with
 * a masked line rise and accent underline (both fire on reveal), and an
 * optional "View all" link. `titleParts` replaces `<em>` markup so nothing
 * is ever injected as HTML.
 */
@Component({
  selector: 'app-section-head',
  imports: [RouterLink, TranslatePipe, RevealDirective],
  template: `
    <div class="sec-head" appReveal>
      <div>
        @if (label(); as l) {
          <span class="idx-lbl">{{ l }}</span>
        }
        <h2 class="display vero">
          <span class="ln">
            <span>
              @for (part of titleParts(); track $index) {
                @if (part.em) {
                  <em class="gold">{{ part.text }}</em>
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
      margin-bottom: 14px;
    }

    .more em {
      display: inline-block;
      transition: transform 0.4s var(--ease);
    }

    .more:hover em {
      transform: translateX(4px);
    }

    :host-context(html[dir='rtl']) .more em {
      transform: scaleX(-1);
    }

    :host-context(html[dir='rtl']) .more:hover em {
      transform: scaleX(-1) translateX(4px);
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
