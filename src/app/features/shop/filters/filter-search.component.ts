import { ChangeDetectionStrategy, Component, ElementRef, input, output, viewChild } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { IconComponent } from '@shared/icons';

/**
 * Search field used by the product search and the in-list searches:
 * leading search icon, clear (×) button, Escape clears, Enter submits.
 */
@Component({
  selector: 'app-filter-search',
  imports: [IconComponent, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="box" [class.lg]="size() === 'lg'">
      <span class="lead" aria-hidden="true"><app-icon name="search" /></span>
      <input
        #field
        type="search"
        enterkeyhint="search"
        autocomplete="off"
        spellcheck="false"
        [attr.aria-label]="label()"
        [attr.aria-controls]="controls() || null"
        [placeholder]="placeholder()"
        [value]="value()"
        (input)="valueChange.emit(field.value)"
        (keydown.enter)="submitted.emit(field.value)"
        (keydown.escape)="clear($event)"
      />
      @if (value()) {
        <button type="button" class="x" (click)="clear()" [attr.aria-label]="'shopFilters.clearSearch' | translate">
          <app-icon name="x" />
        </button>
      }
    </div>
  `,
  styles: `
    :host {
      display: block;
    }
    .box {
      position: relative;
      display: flex;
      align-items: center;
    }
    .lead {
      position: absolute;
      inset-inline-start: var(--cj-space-3);
      color: var(--muted);
      font-size: var(--cj-text-lg);
      display: inline-grid;
      pointer-events: none;
    }
    input {
      inline-size: 100%;
      min-block-size: 40px;
      padding-block: 0;
      padding-inline: 36px 40px;
      border: 1px solid var(--control);
      border-radius: var(--radius-sm);
      background: var(--surface);
      color: var(--ink);
      font: 400 var(--cj-text-md) / 1.4 var(--font-body);
      transition: border-color var(--dur-fast) var(--ease);
      -webkit-appearance: none;
      appearance: none;

      &::placeholder {
        color: var(--muted);
      }
      &::-webkit-search-cancel-button {
        display: none;
      }
      &:hover {
        border-color: var(--ink-2);
      }
      &:focus {
        border-color: var(--accent);
      }
    }
    .lg input {
      min-block-size: 44px;
    }
    .x {
      position: absolute;
      inset-inline-end: 0;
      inline-size: 40px;
      block-size: 100%;
      min-block-size: 40px;
      display: grid;
      place-items: center;
      border: 0;
      background: none;
      color: var(--muted);
      font-size: var(--cj-text-lg);
      border-radius: var(--radius-sm);
      cursor: pointer;
      &:hover {
        color: var(--ink);
      }
    }
  `,
})
export class FilterSearchComponent {
  readonly value = input('');
  readonly label = input.required<string>();
  readonly placeholder = input('');
  readonly controls = input<string | null>(null);
  readonly size = input<'md' | 'lg'>('md');
  readonly valueChange = output<string>();
  readonly submitted = output<string>();
  readonly cleared = output<void>();

  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');

  clear(event?: Event): void {
    if (event && !this.value()) return;
    event?.preventDefault();
    this.valueChange.emit('');
    this.cleared.emit();
    this.field().nativeElement.focus();
  }
}
