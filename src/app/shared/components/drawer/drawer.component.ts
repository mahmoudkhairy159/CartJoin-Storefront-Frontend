import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { LucideAngularModule, X } from 'lucide-angular';

import { provideLucideIcons } from '@shared/icons';
import { DrawerService } from './drawer.service';

/** `<app-drawer>` — rendered by the layout; slides in from the inline end, Escape closes. */
@Component({
  selector: 'app-drawer',
  imports: [NgTemplateOutlet, TranslatePipe, LucideAngularModule],
  providers: [provideLucideIcons({ X })],
  host: { '(document:keydown.escape)': 'drawer.close()' },
  template: `
    <div class="scrim" [class.open]="drawer.isOpen()" (click)="drawer.close()"></div>
    <aside
      class="drawer"
      [class.open]="drawer.isOpen()"
      role="dialog"
      aria-modal="true"
      [attr.aria-hidden]="!drawer.isOpen()"
    >
      <button
        type="button"
        class="icon-btn x"
        (click)="drawer.close()"
        [attr.aria-label]="'common.close' | translate"
      >
        <lucide-icon name="x" />
      </button>
      @if (drawer.template(); as tpl) {
        <div class="body">
          <ng-container *ngTemplateOutlet="tpl; context: drawer.context() ?? null" />
        </div>
      }
    </aside>
  `,
  styles: `
    .scrim {
      position: fixed;
      inset: 0;
      background: color-mix(in srgb, var(--paper) 35%, transparent);
      z-index: 140;
      opacity: 0;
      pointer-events: none;
      transition:
        color 160ms var(--ease),
        background-color 160ms var(--ease),
        border-color 160ms var(--ease),
        opacity 160ms var(--ease);

      &.open {
        opacity: 1;
        pointer-events: auto;
      }
    }

    .drawer {
      position: fixed;
      inset-block-start: 0;
      inset-block-end: 0;
      inset-inline-end: 0;
      width: min(440px, 94vw);
      background: var(--paper-3);
      z-index: 150;
      box-shadow: var(--shadow-2);
      transform: translateX(105%);
      transition:
        color 160ms var(--ease),
        background-color 160ms var(--ease),
        border-color 160ms var(--ease),
        opacity 160ms var(--ease);
      padding: 28px;
      overflow: auto;
      border-inline-start: 1px solid var(--line);

      &.open {
        transform: none;
      }
    }

    :host-context(html[dir='rtl']) .drawer:not(.open) {
      transform: translateX(-105%);
    }

    .x {
      position: absolute;
      inset-block-start: 18px;
      inset-inline-end: 18px;
    }

    .body {
      padding-block-start: 8px;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DrawerComponent {
  readonly drawer = inject(DrawerService);
}
