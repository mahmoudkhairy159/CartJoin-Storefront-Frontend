import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';

import { GuestSheetService } from './guest-sheet.service';

/** `<app-guest-sheet>` — rendered by the layout; driven by `GuestSheetService`. */
@Component({
  selector: 'app-guest-sheet',
  imports: [RouterLink, TranslatePipe],
  template: `
    <div
      class="guest-sheet"
      [class.show]="sheet.visible()"
      role="dialog"
      [attr.aria-hidden]="!sheet.visible()"
    >
      <div>
        @switch (sheet.reason()) {
          @case ('wishlist') {
            <b class="display">{{ 'guest.wishlistTitle' | translate }}</b>
            <small>{{ 'guest.wishlistBody' | translate }}</small>
          }
          @case ('account') {
            <b class="display">{{ 'guest.accountTitle' | translate }}</b>
            <small>{{ 'guest.accountBody' | translate }}</small>
          }
          @default {
            <b class="display">{{ 'guest.title' | translate }}</b>
            <small>{{ 'guest.body' | translate }}</small>
          }
        }
      </div>
      <a
        class="btn accent sm"
        routerLink="/auth/sign-in"
        [queryParams]="{ returnUrl: router.url }"
        [tabindex]="sheet.visible() ? 0 : -1"
        (click)="sheet.hide()"
      >
        {{ 'common.signIn' | translate }}
      </a>
    </div>
  `,
  styles: `
    .guest-sheet {
      position: fixed;
      inset-inline: 16px;
      margin-inline: auto;
      inset-block-end: 24px;
      visibility: hidden;
      transform: translateY(140%);
      width: min(520px, 92vw);
      background: var(--ink);
      color: var(--paper);
      padding: 24px 24px;
      border-radius: var(--radius-lg);
      z-index: 80;
      box-shadow: var(--shadow-2);
      transition:
        color 160ms var(--ease),
        background-color 160ms var(--ease),
        border-color 160ms var(--ease),
        opacity 160ms var(--ease);
      display: grid;
      grid-template-columns: 1fr auto;
      gap: 16px;
      align-items: center;

      &.show {
        visibility: visible;
        transform: none;
      }

      b {
        font-size: 22px;
        font-weight: 400;
        display: block;
      }

      small {
        opacity: 0.7;
        font-size: 13px;
      }
    }

    @media (max-width: 860px) {
      .guest-sheet {
        inset-block-end: calc(16px + var(--mobile-nav-height, 0px));
        grid-template-columns: 1fr;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GuestSheetComponent {
  readonly sheet = inject(GuestSheetService);
  readonly router = inject(Router);
}
