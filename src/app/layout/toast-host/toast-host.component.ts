import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { Toast, ToastService } from '@core/notifications/toast.service';

/** `<app-toast-host>` — the single bottom pill from `ToastService.current`, with an Undo chip. */
@Component({
  selector: 'app-toast-host',
  imports: [TranslatePipe],
  template: `
    @if (toast.current(); as t) {
      <div class="toast" [class]="t.tone" role="status" aria-live="polite">
        <i></i>
        <span>{{ t.translate ? (t.message | translate) : t.message }}</span>
        @if (t.undo) {
          <button type="button" class="undo" (click)="undo(t)">{{ 'common.undo' | translate }}</button>
        }
      </div>
    }
  `,
  styles: `
    .toast {
      position: fixed;
      bottom: 24px;
      left: 50%;
      transform: translateX(-50%);
      background: var(--ink);
      color: var(--paper);
      padding: 14px 22px;
      border-radius: var(--radius-pill);
      font-size: 14px;
      font-weight: 600;
      z-index: 99;
      box-shadow: var(--shadow-2);
      display: flex;
      gap: 12px;
      align-items: center;
      max-width: min(92vw, 560px);
      animation: toast-in 0.3s var(--ease);

      i {
        width: 8px;
        height: 8px;
        background: var(--accent);
        border-radius: 50%;
        flex: none;
      }

      &.success i {
        background: var(--accent-2);
      }

      &.danger i {
        background: var(--danger);
      }
    }

    .undo {
      display: inline-flex;
      gap: 8px;
      align-items: center;
      margin-inline-start: 4px;
      padding: 4px 10px;
      border-radius: var(--radius-pill);
      background: var(--accent);
      color: var(--accent-ink);
      font-size: 12px;
      font-weight: 800;
    }

    @keyframes toast-in {
      from {
        opacity: 0;
        transform: translate(-50%, 20px);
      }
    }

    @media (max-width: 860px) {
      .toast {
        bottom: 86px;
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
