import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { IconComponent } from '@shared/icons';

export interface SortOption<T extends string = string> {
  value: T;
  labelKey: string;
}

let nextId = 0;

/**
 * Sort select-menu: a button that opens a listbox (not a native select).
 * Arrow keys / Home / End move, Enter or Space picks, Escape or Tab closes,
 * typing a letter jumps to the matching option.
 */
@Component({
  selector: 'app-sort-menu',
  imports: [TranslatePipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:pointerdown)': 'onOutside($event)' },
  template: `
    <span class="lbl" [id]="labelId">{{ 'shopFilters.sortBy' | translate }}</span>
    <button
      #trigger
      type="button"
      class="trigger"
      aria-haspopup="listbox"
      [attr.aria-expanded]="open()"
      [attr.aria-controls]="listId"
      [attr.aria-labelledby]="labelId + ' ' + buttonId"
      [id]="buttonId"
      (click)="toggle()"
      (keydown.arrowdown)="openAt($event, current())"
      (keydown.arrowup)="openAt($event, current())"
    >
      <span>{{ currentLabel() | translate }}</span>
      <app-icon name="chevron-down" />
    </button>
    @if (open()) {
      <ul
        #list
        class="menu"
        role="listbox"
        tabindex="-1"
        [id]="listId"
        [attr.aria-labelledby]="labelId"
        [attr.aria-activedescendant]="optionId(active())"
        (keydown)="onKey($event)"
        (blur)="close(false)"
      >
        @for (option of options(); track option.value; let i = $index) {
          <li
            role="option"
            [id]="optionId(i)"
            [attr.aria-selected]="option.value === value()"
            [class.active]="i === active()"
            (pointerdown)="$event.preventDefault()"
            (click)="pick(i)"
            (pointermove)="active.set(i)"
          >
            <span>{{ option.labelKey | translate }}</span>
            @if (option.value === value()) {
              <app-icon name="check" />
            }
          </li>
        }
      </ul>
    }
  `,
  styles: `
    :host {
      position: relative;
      display: inline-flex;
      align-items: center;
      gap: var(--cj-space-2);
    }
    .lbl {
      font-size: var(--cj-text-sm);
      color: var(--muted);
      white-space: nowrap;
    }
    .trigger {
      display: inline-flex;
      align-items: center;
      gap: var(--cj-space-2);
      min-block-size: 44px;
      padding-inline: var(--cj-space-3) var(--cj-space-2);
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      background: var(--surface);
      color: var(--ink);
      font: 500 var(--cj-text-md) / 1.4 var(--font-body);
      white-space: nowrap;
      cursor: pointer;
      transition: border-color var(--dur-fast) var(--ease);

      &:hover,
      &[aria-expanded='true'] {
        border-color: var(--control);
      }
      app-icon {
        color: var(--muted);
        font-size: var(--cj-text-lg);
      }
    }
    .menu {
      position: absolute;
      inset-block-start: calc(100% + var(--cj-space-1));
      inset-inline-end: 0;
      z-index: var(--cj-z-dropdown, 40);
      min-inline-size: 220px;
      margin: 0;
      padding: var(--cj-space-1);
      list-style: none;
      background: var(--elevated);
      border: 1px solid var(--border);
      border-radius: var(--radius-md);
      box-shadow: var(--shadow-2);
      animation: menu-in var(--dur-base) var(--ease);

      &:focus-visible {
        outline: none !important;
      }
    }
    li {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--cj-space-3);
      min-block-size: 40px;
      padding-inline: var(--cj-space-3);
      border-radius: var(--radius-xs);
      font-size: var(--cj-text-md);
      color: var(--text);
      cursor: pointer;

      &.active {
        background: var(--sunken);
        color: var(--ink);
      }
      &[aria-selected='true'] {
        color: var(--ink);
        font-weight: 500;
      }
      app-icon {
        color: var(--accent-text);
      }
    }
    .menu:focus-visible li.active {
      box-shadow: inset 0 0 0 2px var(--focus);
    }
    @keyframes menu-in {
      from {
        opacity: 0;
        transform: translateY(-4px);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .menu {
        animation: none;
      }
    }
  `,
})
export class SortMenuComponent<T extends string = string> {
  readonly options = input.required<readonly SortOption<T>[]>();
  readonly value = input.required<T>();
  readonly valueChange = output<T>();

  protected readonly open = signal(false);
  protected readonly active = signal(0);
  private readonly uid = ++nextId;
  protected readonly labelId = `sort-label-${this.uid}`;
  protected readonly buttonId = `sort-button-${this.uid}`;
  protected readonly listId = `sort-list-${this.uid}`;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly trigger = viewChild.required<ElementRef<HTMLButtonElement>>('trigger');
  private readonly list = viewChild<ElementRef<HTMLUListElement>>('list');

  protected readonly current = computed(() => Math.max(0, this.options().findIndex((o) => o.value === this.value())));
  protected readonly currentLabel = computed(() => this.options()[this.current()]?.labelKey ?? '');

  protected optionId(i: number): string {
    return `sort-${this.uid}-opt-${i}`;
  }

  protected toggle(): void {
    if (this.open()) this.close();
    else this.show(this.current());
  }

  protected openAt(event: Event, index: number): void {
    event.preventDefault();
    this.show(index);
  }

  private show(index: number): void {
    this.active.set(index);
    this.open.set(true);
    queueMicrotask(() => this.list()?.nativeElement.focus());
  }

  close(refocus = true): void {
    if (!this.open()) return;
    this.open.set(false);
    if (refocus) this.trigger().nativeElement.focus();
  }

  protected pick(index: number): void {
    const option = this.options()[index];
    if (option && option.value !== this.value()) this.valueChange.emit(option.value);
    this.close();
  }

  protected onKey(event: KeyboardEvent): void {
    const last = this.options().length - 1;
    switch (event.key) {
      case 'ArrowDown':
        this.active.update((i) => Math.min(last, i + 1));
        break;
      case 'ArrowUp':
        this.active.update((i) => Math.max(0, i - 1));
        break;
      case 'Home':
        this.active.set(0);
        break;
      case 'End':
        this.active.set(last);
        break;
      case 'Enter':
      case ' ':
        this.pick(this.active());
        break;
      case 'Escape':
        event.stopPropagation();
        this.close();
        break;
      case 'Tab':
        this.close(false);
        return;
      default: {
        if (event.key.length !== 1) return;
        const labels = Array.from(this.host.querySelectorAll('li'), (li) => li.textContent?.trim().toLowerCase() ?? '');
        const hit = labels.findIndex((label) => label.startsWith(event.key.toLowerCase()));
        if (hit >= 0) this.active.set(hit);
      }
    }
    event.preventDefault();
  }

  protected onOutside(event: Event): void {
    if (this.open() && !this.host.contains(event.target as Node)) this.close(false);
  }
}
