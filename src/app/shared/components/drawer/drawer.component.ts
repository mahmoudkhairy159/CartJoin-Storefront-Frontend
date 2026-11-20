import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { DrawerService } from './drawer.service';
import { FocusTrapDirective } from '@shared/effects';
import { IconComponent } from '@shared/icons';

/**
 * `<app-drawer>` — rendered by the layout; slides in from the inline end.
 * Modal: focus moves inside and is trapped while open, Escape or the scrim
 * closes it, and focus returns to the trigger. Closed, the panel is `inert`.
 */
@Component({
  selector: 'app-drawer',
  imports: [NgTemplateOutlet, TranslatePipe, IconComponent, FocusTrapDirective],
  host: { '(document:keydown.escape)': 'onEscape()' },
  template: `
    <div class="scrim" [class.open]="drawer.isOpen()" (click)="drawer.close()"></div>
    <aside
      class="drawer"
      [class.open]="drawer.isOpen()"
      role="dialog"
      aria-modal="true"
      [attr.aria-label]="drawer.label() || null"
      [attr.inert]="drawer.isOpen() ? null : ''"
      [appFocusTrap]="drawer.isOpen()"
    >
      <button
        type="button"
        class="icon-btn x"
        (click)="drawer.close()"
        [attr.aria-label]="'common.close' | translate"
      >
        <app-icon name="x" />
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
      background: color-mix(in oklab, var(--cj-stone-1000) 45%, transparent);
      z-index: 140;
      opacity: 0;
      pointer-events: none;
      transition: opacity var(--dur-slow) var(--ease);

      &.open {
        opacity: 1;
        pointer-events: auto;
      }
    }

    .drawer {
      position: fixed;
      inset-block: 0;
      inset-inline-end: 0;
      width: min(440px, 94vw);
      background: var(--elevated);
      color: var(--text);
      z-index: 150;
      box-shadow: var(--shadow-3);
      border-inline-start: 1px solid var(--hairline);
      padding: var(--cj-space-8) var(--cj-space-6) var(--cj-space-6);
      overflow: auto;
      overscroll-behavior: contain;
      visibility: hidden;
      transform: translateX(100%);
      /* Exit: ease-in, then hide once off-screen. */
      transition:
        transform var(--dur-base) var(--ease-in),
        visibility 0s linear var(--dur-base);

      &.open {
        visibility: visible;
        transform: none;
        /* Enter: ease-out over the sheet duration. */
        transition:
          transform var(--dur-slow) var(--ease),
          visibility 0s;
      }

      &:focus {
        outline: none;
      }
    }

    :host-context(html[dir='rtl']) .drawer:not(.open) {
      transform: translateX(-100%);
    }

    .x {
      position: absolute;
      inset-block-start: var(--cj-space-3);
      inset-inline-end: var(--cj-space-3);
    }

    .body {
      padding-block-start: var(--cj-space-2);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DrawerComponent {
  readonly drawer = inject(DrawerService);

  protected onEscape(): void {
    if (this.drawer.isOpen()) {
      this.drawer.close();
    }
  }
}
