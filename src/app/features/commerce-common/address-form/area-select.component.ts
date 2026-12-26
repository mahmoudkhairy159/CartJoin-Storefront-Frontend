import {
  ChangeDetectionStrategy, Component, computed, effect, inject, input, linkedSignal,
  output, signal, untracked,
} from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { TranslatePipe } from '@ngx-translate/core';
import { catchError, debounceTime, distinctUntilChanged, map, of, startWith, switchMap } from 'rxjs';

import { AreaLevel, ReferenceApi } from '@core/api/reference.api';
import { Paginated } from '@core/models/paginated.model';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { AreaEntry } from '@domain/models/customer.model';
import { PageNavComponent } from '@shared/components/page-nav/page-nav.component';

@Component({
  selector: 'app-area-select',
  imports: [ReactiveFormsModule, TranslatePipe, PageNavComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (canSearch()) {
      <input type="search" [value]="search()" [attr.aria-label]="'nav.search' | translate"
        [placeholder]="'nav.search' | translate" (input)="search.set($any($event.target).value)" />
    }
    <select [id]="fieldId()" [formControl]="control()"
      [attr.autocomplete]="autocomplete()" [attr.aria-describedby]="descriptionIds()"
      [attr.aria-busy]="loading()">
      <option [ngValue]="null">{{ (loading() ? 'common.loading' : 'checkout.select') | translate }}</option>
      @for (entry of options(); track entry.id) {
        <option [ngValue]="entry.id">{{ entry.name }}</option>
      }
    </select>
    @if (loadFailed()) {
      <span class="inline-err" role="alert" [id]="fieldId() + '-load-error'">
        {{ 'checkout.areaOptionsUnavailable' | translate }}
      </span>
      <button type="button" class="btn sm ghost" (click)="retry()">{{ 'errors.retry' | translate }}</button>
    }
    <app-page-nav [pagination]="data()?.pagination ?? null" [busy]="loading()" (pageChange)="page.set($event)" />
  `,
  styles: `
    :host { display: grid; gap: var(--cj-space-2); }
  `,
})
export class AreaSelectComponent {
  private readonly reference = inject(ReferenceApi);
  private readonly preferences = inject(PreferencesStore);

  readonly level = input.required<AreaLevel>();
  readonly control = input.required<FormControl<number | null>>();
  readonly fieldId = input.required<string>();
  readonly autocomplete = input.required<string>();
  readonly describedBy = input<string>();
  readonly parentId = input<number | null>(null);
  readonly selectedChange = output<AreaEntry | null>();

  readonly search = signal('');
  private readonly term = toSignal(toObservable(this.search).pipe(
    map((value) => value.trim()),
    debounceTime(250),
    distinctUntilChanged(),
  ), { initialValue: '' });
  private readonly group = computed(() => JSON.stringify([this.level(), this.parentId(), this.preferences.language()]));
  readonly data = linkedSignal({ source: this.group, computation: (): Paginated<AreaEntry> | null => null });
  readonly page = linkedSignal({ source: () => [this.group(), this.term()], computation: () => 1 });
  readonly loading = signal(false);
  readonly loadFailed = signal(false);
  readonly descriptionIds = computed(() => this.loadFailed()
    ? [this.describedBy(), this.fieldId() + '-load-error'].filter(Boolean).join(' ')
    : this.describedBy());
  private readonly revision = signal(0);
  private readonly selected = signal<AreaEntry | null>(null);
  readonly canSearch = computed(() =>
    this.level() === 'countries' || !!this.search() || (this.data()?.pagination.last_page ?? 0) > 1,
  );
  readonly options = computed(() => {
    const entries = this.data()?.items ?? [];
    const selected = this.selected();
    const visible = selected && !entries.some((entry) => entry.id === selected.id) ? [selected, ...entries] : [...entries];
    return visible.sort((a, b) => a.name.localeCompare(b.name));
  });

  constructor() {
    effect((cleanup) => {
      this.group();
      this.revision();
      this.loadFailed.set(false);
      const level = this.level();
      const parent = this.parentId();
      const page = this.page();
      const term = this.term();
      if (level !== 'countries' && parent === null) {
        this.loading.set(false);
        return;
      }
      this.loading.set(true);
      const read = this.reference.areaPage(level, parent ?? undefined, page, term).subscribe({
        next: (data) => { this.data.set(data); this.loading.set(false); },
        error: () => { this.loadFailed.set(true); this.loading.set(false); },
      });
      cleanup(() => read.unsubscribe());
    });

    effect((cleanup) => {
      this.preferences.language();
      const control = this.control();
      const level = this.level();
      const read = control.valueChanges.pipe(
        startWith(control.value),
        distinctUntilChanged(),
        switchMap((id) => {
          if (id === null) return of(null);
          const visible = untracked(() => this.data()?.items.find((entry) => entry.id === id));
          return visible ? of(visible) : this.reference.area(level, id).pipe(catchError(() => of(null)));
        }),
      ).subscribe((entry) => {
        this.selected.set(entry ?? null);
        this.selectedChange.emit(entry ?? null);
      });
      cleanup(() => read.unsubscribe());
    });
  }

  retry(): void {
    this.revision.update((revision) => revision + 1);
  }
}
