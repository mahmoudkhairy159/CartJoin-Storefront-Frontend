import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, input, output, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import { debounceTime, distinctUntilChanged, map } from 'rxjs';

import { fold, matchRange } from '../category-tree';
import { FilterSearchComponent } from './filter-search.component';

export interface ChecklistItem {
  id: number;
  name: string;
  count?: number | null;
}

export interface Segment {
  text: string;
  mark: boolean;
}

export function highlight(text: string, term: string): Segment[] {
  const range = matchRange(text, term);
  if (!range) return [{ text, mark: false }];
  const [start, end] = range;
  return [
    { text: text.slice(0, start), mark: false },
    { text: text.slice(start, end), mark: true },
    { text: text.slice(end), mark: false },
  ].filter((s) => s.text);
}

let nextId = 0;

/**
 * Multi-select checkbox list (brands, vendors). Lists longer than
 * `searchFrom` get their own search box that filters instantly (debounced),
 * highlights the match and says when nothing matches. Arrow keys move between
 * the search box and the options.
 */
@Component({
  selector: 'app-filter-checklist',
  imports: [TranslatePipe, FilterSearchComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(keydown)': 'onKeydown($event)' },
  template: `
    @if (items().length > searchFrom()) {
      <app-filter-search
        class="search"
        [value]="term()"
        [label]="searchLabel()"
        [placeholder]="searchLabel()"
        [controls]="listId"
        (valueChange)="term.set($event)"
      />
    }
    @if (visible().length) {
      <ul class="opts" [id]="listId" [attr.aria-label]="label()">
        @for (item of visible(); track item.id) {
          <li>
            <label class="opt">
              <input
                class="cb"
                type="checkbox"
                [checked]="selected().includes(item.id)"
                (change)="toggled.emit(item.id)"
              />
              <bdi class="name">
                @for (seg of segments(item.name); track $index) {
                  @if (seg.mark) {<mark>{{ seg.text }}</mark>} @else {{{ seg.text }}}
                }
              </bdi>
              @if (item.count != null) {
                <span class="n">{{ item.count }}</span>
              }
            </label>
          </li>
        }
      </ul>
    } @else if (query()) {
      <p class="empty" role="status">{{ emptyKey() | translate: { term: query() } }}</p>
    }
    @if (!query() && hidden() > 0) {
      <button type="button" class="more" [attr.aria-expanded]="expanded()" [attr.aria-controls]="listId" (click)="expanded.set(!expanded())">
        {{ expanded() ? ('shopFilters.showLess' | translate) : ('shopFilters.showMore' | translate: { count: hidden() }) }}
      </button>
    }
  `,
  styleUrl: './filter-controls.scss',
})
export class FilterChecklistComponent {
  readonly items = input.required<readonly ChecklistItem[]>();
  readonly selected = input<readonly number[]>([]);
  readonly label = input.required<string>();
  readonly searchLabel = input.required<string>();
  readonly emptyKey = input.required<string>();
  readonly searchFrom = input(6);
  readonly limit = input(8);
  readonly toggled = output<number>();

  protected readonly listId = `filter-list-${++nextId}`;
  protected readonly term = signal('');
  protected readonly expanded = signal(false);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  /** Debounced, trimmed search term that drives the filtering and highlight. */
  protected readonly query = toSignal(
    toObservable(this.term).pipe(map((t) => t.trim()), debounceTime(120), distinctUntilChanged()),
    { initialValue: '' },
  );

  private readonly matches = computed(() => {
    const q = fold(this.query());
    return q ? this.items().filter((item) => fold(item.name).includes(q)) : this.items();
  });

  protected readonly visible = computed(() => {
    const all = this.matches();
    if (this.query() || this.expanded() || all.length <= this.limit()) return all;
    const head = all.slice(0, this.limit());
    const picked = all.slice(this.limit()).filter((item) => this.selected().includes(item.id));
    return [...head, ...picked];
  });

  protected readonly hidden = computed(() =>
    this.expanded() ? this.items().length - this.limit() : this.items().length - this.visible().length,
  );

  protected segments(name: string): Segment[] {
    return highlight(name, this.query());
  }

  protected onKeydown(event: KeyboardEvent): void {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const stops = Array.from(this.host.querySelectorAll<HTMLInputElement>('input'));
    const at = stops.indexOf(event.target as HTMLInputElement);
    if (at < 0) return;
    const next = stops[at + (event.key === 'ArrowDown' ? 1 : -1)];
    if (next) {
      event.preventDefault();
      next.focus();
    }
  }
}
