import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { AppLanguage, I18nService } from '@core/i18n/i18n.service';
import { IconComponent } from '@shared/icons';

/** Native names of the language a switch leads TO (shown in that language). */
const TARGET: Record<AppLanguage, { name: string; short: string }> = {
  ar: { name: 'العربية', short: 'ع' },
  en: { name: 'English', short: 'EN' },
};

/**
 * The storefront's one language control: a globe plus the TARGET language's
 * native name ("العربية" while English is active, "English" while Arabic is).
 * The visible label carries its own `lang`; the accessible name is a full
 * instruction in the current language. Below the md breakpoint the label
 * shortens to "ع" / "EN" unless `full` is set (mobile menu, auth aside).
 * While `I18nService.switching()` the control is busy and inert.
 */
@Component({
  selector: 'app-language-switch',
  imports: [TranslatePipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.full]': 'full()',
    '[class.inverse]': 'inverse()',
  },
  template: `
    <button
      type="button"
      class="lang-switch"
      [attr.aria-label]="'nav.switchLanguage' | translate"
      [attr.aria-busy]="busy() || null"
      [attr.aria-disabled]="busy() || null"
      (click)="switch()"
    >
      <app-icon name="globe" />
      <span class="name" [attr.lang]="target()" [attr.dir]="target() === 'ar' ? 'rtl' : 'ltr'">
        <span class="long">{{ label().name }}</span>
        <span class="short" aria-hidden="true">{{ label().short }}</span>
      </span>
    </button>
    <span class="sr-only" role="status">{{
      busy() ? ('nav.switchingLanguage' | translate) : ''
    }}</span>
  `,
  styles: `
    :host {
      display: inline-flex;
    }
    .lang-switch {
      position: relative;
      display: inline-flex;
      align-items: center;
      gap: var(--cj-space-2);
      min-block-size: 40px;
      padding-inline: var(--cj-space-3);
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      background: transparent;
      color: var(--ink);
      font: 500 var(--cj-text-md) / 1 var(--font-body);
      white-space: nowrap;
      cursor: pointer;
      transition:
        background-color var(--dur-fast) var(--ease),
        border-color var(--dur-fast) var(--ease),
        transform var(--dur-fast) var(--ease);
    }
    /* 44px hit area around the 40px visual control. */
    .lang-switch::after {
      content: '';
      position: absolute;
      inset: -2px;
    }
    .lang-switch:hover {
      background: var(--sunken);
      border-color: var(--control);
    }
    .lang-switch:active {
      transform: scale(0.98);
    }
    .lang-switch:focus-visible {
      outline: 2px solid var(--focus);
      outline-offset: 2px;
    }
    .lang-switch[aria-busy] {
      cursor: progress;
      pointer-events: none;
      color: var(--muted);
      app-icon {
        animation: lang-pulse 1s var(--ease) infinite alternate;
      }
    }
    app-icon {
      color: var(--muted);
    }
    // The alternate-language label alone should not fetch another script font.
    .name[lang="ar"] {
      font-family: system-ui, sans-serif;
    }
    .short {
      display: none;
    }
    @media (pointer: coarse) {
      .lang-switch {
        min-block-size: var(--cj-size-touch);
      }
    }
    @media (max-width: 767.98px) {
      :host(:not(.full)) .long {
        display: none;
      }
      :host(:not(.full)) .short {
        display: inline;
      }
      :host(:not(.full)) .lang-switch {
        min-inline-size: var(--cj-size-touch);
        justify-content: center;
        padding-inline: var(--cj-space-2);
      }
    }
    /* On an ink surface (auth aside). */
    :host(.inverse) .lang-switch {
      min-block-size: var(--cj-size-touch);
      color: var(--paper);
      border-color: color-mix(in oklab, var(--paper) 35%, var(--ink));
      app-icon {
        color: inherit;
      }
      &:hover {
        background: color-mix(in oklab, var(--paper) 10%, var(--ink));
        border-color: color-mix(in oklab, var(--paper) 60%, var(--ink));
      }
    }
    @keyframes lang-pulse {
      from {
        opacity: 1;
      }
      to {
        opacity: 0.35;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .lang-switch[aria-busy] app-icon {
        animation: none;
        opacity: 0.5;
      }
    }
  `,
})
export class LanguageSwitchComponent {
  private readonly i18n = inject(I18nService);

  /** Always show the full native name (stacked menus, auth aside). */
  readonly full = input(false);
  /** Paper-on-ink colours for dark panels. */
  readonly inverse = input(false);

  readonly busy = this.i18n.switching;
  readonly target = this.i18n.other;
  readonly label = computed(() => TARGET[this.target()]);

  switch(): void {
    if (this.busy()) {
      return;
    }
    void this.i18n.toggle();
  }
}
