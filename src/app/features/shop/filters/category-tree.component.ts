import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import { debounceTime, distinctUntilChanged, map } from 'rxjs';

import { Category } from '@domain/models/catalog.model';
import { TreeIndex, TreeState, fold, indexTree, toggleTreeNode, treeState } from '../category-tree';
import { FilterSearchComponent } from './filter-search.component';
import { Segment, highlight } from './filter-checklist.component';

/** Keeps nodes that match `query` and the ancestors leading to them. */
export function pruneTree(nodes: readonly Category[], query: string): Category[] {
  const q = fold(query.trim());
  if (!q) return [...nodes];
  const out: Category[] = [];
  for (const node of nodes) {
    const children = pruneTree(node.children ?? [], query);
    if (fold(node.name).includes(q) || children.length) out.push({ ...node, children });
  }
  return out;
}

/**
 * The full category tree, expanded, with tri-state checkboxes. Checking a
 * parent selects its branch (the API includes descendants), children render
 * implied-checked; unchecking one of them converts the parent into explicit
 * siblings. Long trees collapse after `limit` roots.
 */
@Component({
  selector: 'app-category-tree',
  imports: [NgTemplateOutlet, TranslatePipe, FilterSearchComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (nodeCount() > 6) {
      <app-filter-search
        class="search"
        [value]="term()"
        [label]="'shopFilters.searchCategories' | translate"
        [placeholder]="'shopFilters.searchCategories' | translate"
        (valueChange)="term.set($event)"
      />
    }
    @if (roots().length) {
      <ul class="opts tree" [attr.aria-label]="'shopFilters.category' | translate">
        <ng-container *ngTemplateOutlet="level; context: { $implicit: roots() }" />
      </ul>
    } @else if (query()) {
      <p class="empty" role="status">{{ 'shopFilters.noCategories' | translate: { term: query() } }}</p>
    }
    @if (!query() && tree().length > limit()) {
      <button type="button" class="more" [attr.aria-expanded]="expanded()" (click)="expanded.set(!expanded())">
        {{ expanded() ? ('shopFilters.showLess' | translate) : ('shopFilters.showMore' | translate: { count: tree().length - limit() }) }}
      </button>
    }

    <ng-template #level let-nodes>
      @for (node of nodes; track node.id) {
        @let state = stateOf(node.id);
        <li>
          <label class="opt">
            <input
              class="cb"
              type="checkbox"
              [class.implied]="state === 'implied'"
              [checked]="state === 'on' || state === 'implied'"
              [indeterminate]="state === 'mixed'"
              (change)="toggle(node.id)"
            />
            <bdi class="name">
              @for (seg of segments(node.name); track $index) {
                @if (seg.mark) {<mark>{{ seg.text }}</mark>} @else {{{ seg.text }}}
              }
            </bdi>
            @if (state === 'implied') {
              <span class="sr-only">{{ 'shopFilters.included' | translate }}</span>
            }
            @if (node.products_count != null) {
              <span class="n">{{ node.products_count }}</span>
            }
          </label>
          @if (node.children?.length) {
            <ul class="opts sub">
              <ng-container *ngTemplateOutlet="level; context: { $implicit: node.children }" />
            </ul>
          }
        </li>
      }
    </ng-template>
  `,
  styleUrl: './filter-controls.scss',
  styles: `
    .sub {
      margin-inline-start: 8px;
      padding-inline-start: 16px;
      border-inline-start: 1px solid var(--hairline);
    }
    .sub .opt {
      font-size: var(--cj-text-sm);
      min-block-size: 36px;
    }
  `,
})
export class CategoryTreeComponent {
  readonly tree = input.required<readonly Category[]>();
  readonly selected = input<readonly number[]>([]);
  readonly limit = input(8);
  readonly selectedChange = output<number[]>();

  protected readonly term = signal('');
  protected readonly expanded = signal(false);
  protected readonly query = toSignal(
    toObservable(this.term).pipe(map((t) => t.trim()), debounceTime(120), distinctUntilChanged()),
    { initialValue: '' },
  );

  private readonly index = computed<TreeIndex>(() => indexTree(this.tree()));
  protected readonly nodeCount = computed(() => this.index().byId.size);

  protected readonly roots = computed(() => {
    const q = this.query();
    if (q) return pruneTree(this.tree(), q);
    return this.expanded() ? [...this.tree()] : this.tree().slice(0, this.limit());
  });

  protected stateOf(id: number): TreeState {
    return treeState(id, this.selected(), this.index());
  }

  protected toggle(id: number): void {
    this.selectedChange.emit(toggleTreeNode(id, this.selected(), this.index()));
  }

  protected segments(name: string): Segment[] {
    return highlight(name, this.query());
  }
}
