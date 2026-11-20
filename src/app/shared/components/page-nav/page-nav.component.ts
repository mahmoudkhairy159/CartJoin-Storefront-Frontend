import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { Pagination } from '@core/models/paginated.model';

@Component({
  selector: 'app-page-nav',
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (pagination(); as page) {
      @if (page.last_page > 1) {
        <nav class="page-nav" [attr.aria-label]="'pagination.label' | translate">
          <button class="chip" type="button" [disabled]="busy() || page.current_page <= 1"
            (click)="pageChange.emit(page.current_page - 1)">
            {{ 'pagination.previous' | translate }}
          </button>
          <span aria-live="polite">
            {{ 'pagination.page' | translate: { page: page.current_page, total: page.last_page } }}
          </span>
          <button class="chip" type="button" [disabled]="busy() || page.current_page >= page.last_page"
            (click)="pageChange.emit(page.current_page + 1)">
            {{ 'pagination.next' | translate }}
          </button>
        </nav>
      }
    }
  `,
  styles: `
    .page-nav {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.5rem;
      margin-block: 1rem;
    }
  `,
})
export class PageNavComponent {
  readonly pagination = input<Pagination | null>(null);
  readonly busy = input(false);
  readonly pageChange = output<number>();
}
