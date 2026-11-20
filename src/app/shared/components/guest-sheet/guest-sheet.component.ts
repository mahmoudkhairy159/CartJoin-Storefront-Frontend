import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';

import { GuestSheetService } from './guest-sheet.service';
import { FocusTrapDirective } from '@shared/effects';
import { IconComponent } from '@shared/icons';

/**
 * `<app-guest-sheet>` — rendered by the layout; driven by `GuestSheetService`.
 * A modal bottom sheet: focus moves to it and stays inside while it is open,
 * Escape / the close button / the scrim dismiss it, and focus returns to the
 * control that opened it. Not rendered at all while hidden.
 */
@Component({
  selector: 'app-guest-sheet',
  imports: [RouterLink, TranslatePipe, IconComponent, FocusTrapDirective],
  host: { '(document:keydown.escape)': 'onEscape()' },
  template: `
    @if (sheet.visible()) {
      <div class="scrim" (click)="sheet.hide()"></div>
      <div
        class="guest-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="guest-sheet-title"
        aria-describedby="guest-sheet-body"
        appFocusTrap
      >
        <div class="copy">
          @switch (sheet.reason()) {
            @case ('wishlist') {
              <h2 id="guest-sheet-title" class="display">{{ 'guest.wishlistTitle' | translate }}</h2>
              <p id="guest-sheet-body">{{ 'guest.wishlistBody' | translate }}</p>
            }
            @case ('account') {
              <h2 id="guest-sheet-title" class="display">{{ 'guest.accountTitle' | translate }}</h2>
              <p id="guest-sheet-body">{{ 'guest.accountBody' | translate }}</p>
            }
            @default {
              <h2 id="guest-sheet-title" class="display">{{ 'guest.title' | translate }}</h2>
              <p id="guest-sheet-body">{{ 'guest.body' | translate }}</p>
            }
          }
        </div>
        <a
          class="btn"
          routerLink="/auth/sign-in"
          [queryParams]="{ returnUrl: router.url }"
          (click)="sheet.hide()"
        >
          {{ 'common.signIn' | translate }}
        </a>
        <button
          type="button"
          class="icon-btn x"
          (click)="sheet.hide()"
          [attr.aria-label]="'common.close' | translate"
        >
          <app-icon name="x" />
        </button>
      </div>
    }
  `,
  styles: `
    .scrim {
      position: fixed;
      inset: 0;
      z-index: 79;
      background: color-mix(in oklab, var(--cj-stone-1000) 30%, transparent);
      animation: fade var(--dur-base) var(--ease);
    }

    .guest-sheet {
      position: fixed;
      inset-inline: 0;
      inset-block-end: var(--cj-space-6);
      margin-inline: auto;
      width: min(520px, calc(100vw - 32px));
      background: var(--elevated);
      color: var(--text);
      border: 1px solid var(--hairline);
      padding: var(--cj-space-6);
      padding-inline-end: var(--cj-space-12);
      border-radius: var(--radius-lg);
      z-index: 80;
      box-shadow: var(--shadow-3);
      display: grid;
      grid-template-columns: 1fr auto;
      gap: var(--cj-space-4);
      align-items: center;
      animation: rise var(--dur-slow) var(--ease);

      &:focus {
        outline: none;
      }

      h2 {
        font-size: var(--cj-text-xl);
        color: var(--ink);
        margin: 0 0 var(--cj-space-1);
      }

      p {
        margin: 0;
        color: var(--muted);
        font-size: var(--cj-text-md);
      }
    }

    .x {
      position: absolute;
      inset-block-start: var(--cj-space-2);
      inset-inline-end: var(--cj-space-2);
    }

    @keyframes rise {
      from {
        opacity: 0;
        transform: translateY(16px);
      }
    }

    @keyframes fade {
      from {
        opacity: 0;
      }
    }

    @media (max-width: 1023.98px) {
      .guest-sheet {
        inset-block-end: calc(var(--cj-space-4) + var(--mobile-nav-height, 0px));
        grid-template-columns: 1fr;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GuestSheetComponent {
  readonly sheet = inject(GuestSheetService);
  readonly router = inject(Router);

  protected onEscape(): void {
    if (this.sheet.visible()) {
      this.sheet.hide();
    }
  }
}
