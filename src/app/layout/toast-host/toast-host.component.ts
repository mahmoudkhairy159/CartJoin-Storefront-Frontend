import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { Toast, ToastService } from '@core/notifications/toast.service';
import { IconComponent } from '@shared/icons';

/**
 * `<app-toast-host>` — the single bottom toast from `ToastService.current`,
 * with an Undo action. Both live regions stay in the DOM so screen readers
 * hear every message; errors are announced assertively.
 */
@Component({
  selector: 'app-toast-host',
  imports: [NgTemplateOutlet, TranslatePipe, IconComponent],
  template: `
    <div class="live" role="status" aria-live="polite" aria-atomic="true">
      @if (toast.current(); as t) {
        @if (t.tone !== 'danger') {
          <ng-container *ngTemplateOutlet="body; context: { $implicit: t }" />
        }
      }
    </div>
    <div class="live" role="alert" aria-live="assertive" aria-atomic="true">
      @if (toast.current(); as t) {
        @if (t.tone === 'danger') {
          <ng-container *ngTemplateOutlet="body; context: { $implicit: t }" />
        }
      }
    </div>

    <ng-template #body let-t>
      <div class="toast" [class]="t.tone">
        @if (t.tone !== 'neutral') {
          <app-icon class="tone" [name]="t.tone === 'danger' ? 'triangle-alert' : 'check'" />
        }
        <span class="msg">{{ t.translate ? (t.message | translate) : t.message }}</span>
        @if (t.undo) {
          <button type="button" class="btn sm ghost undo" (click)="undo(t)">
            {{ 'common.undo' | translate }}
          </button>
        }
        <button
          type="button"
          class="icon-btn"
          (click)="toast.dismiss(t.id)"
          [attr.aria-label]="'common.close' | translate"
        >
          <app-icon name="x" />
        </button>
      </div>
    </ng-template>
  `,
  styles: `
    .toast {
      position: fixed;
      inset-block-end: var(--cj-space-6);
      inset-inline: var(--cj-space-4);
      margin-inline: auto;
      width: fit-content;
      max-width: min(calc(100vw - 32px), 560px);
      background: var(--elevated);
      color: var(--ink);
      border: 1px solid var(--hairline);
      padding-inline: var(--cj-space-4) var(--cj-space-1);
      border-radius: var(--radius-md);
      font-size: var(--cj-text-md);
      font-weight: 500;
      z-index: 99;
      box-shadow: var(--shadow-3);
      display: flex;
      gap: var(--cj-space-3);
      align-items: center;
      animation: rise var(--dur-base) var(--ease);

      .tone {
        flex: none;
        color: var(--muted);
      }
      &.success .tone {
        color: var(--success);
      }
      &.danger {
        border-color: color-mix(in oklab, var(--danger) 35%, var(--hairline));
        .tone {
          color: var(--danger);
        }
      }
      .msg {
        padding-block: var(--cj-space-2);
      }
    }

    .undo {
      flex: none;
      min-height: var(--cj-size-touch);
    }

    @keyframes rise {
      from {
        opacity: 0;
        transform: translateY(8px);
      }
    }

    @media (max-width: 1023.98px) {
      .toast {
        inset-block-end: calc(var(--cj-space-4) + var(--mobile-nav-height, 0px));
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ToastHostComponent {
  readonly toast = inject(ToastService);

  undo(toast: Toast): void {
    toast.undo?.();
    this.toast.dismiss(toast.id);
  }
}
