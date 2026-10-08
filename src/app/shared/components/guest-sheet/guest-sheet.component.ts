import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';

import { GuestSheetService } from './guest-sheet.service';

/** `<app-guest-sheet>` — rendered by the layout; driven by `GuestSheetService`. */
@Component({
  selector: 'app-guest-sheet',
  imports: [RouterLink, TranslatePipe],
  template: `
    <div class="guest-sheet" [class.show]="sheet.visible()" role="dialog" [attr.aria-hidden]="!sheet.visible()">
      <div>
        <b class="display">{{ 'guest.title' | translate }}</b>
        <small>{{ 'guest.body' | translate }}</small>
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
      left: 50%;
      bottom: 24px;
      transform: translate(-50%, 120%);
      width: min(520px, 92vw);
      background: var(--ink);
      color: var(--paper);
      padding: 22px 24px;
      border-radius: var(--radius-lg);
      z-index: 80;
      box-shadow: var(--shadow-2);
      transition: transform 0.6s var(--ease);
      display: grid;
      grid-template-columns: 1fr auto;
      gap: 18px;
      align-items: center;

      &.show {
        transform: translate(-50%, 0);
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
        bottom: 86px;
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
