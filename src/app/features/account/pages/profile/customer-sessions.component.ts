import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { finalize } from 'rxjs';
import { AccountApi, CustomerSession } from '@core/api/account.api';
import { SessionStore } from '@core/auth/session.store';
import { Paginated } from '@core/models/paginated.model';

@Component({
  selector: 'app-customer-sessions',
  imports: [DatePipe, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="co-sec">
      <h2>{{ 'account.sessions.title' | translate }}</h2>
      @if (failed()) {
        <p role="alert">{{ 'account.sessions.failed' | translate }}</p>
      }
      @if (page(); as result) {
        @for (session of result.items; track session.id) {
          <div class="actions">
            <span>{{ ('account.sessions.' + session.surface) | translate }} · {{ session.created_at | date: 'medium' }}</span>
            @if (session.current) { <span>{{ 'account.sessions.current' | translate }}</span> }
            <button type="button" class="btn sm ghost" [disabled]="busy()" (click)="revoke(session.id)">
              {{ 'account.sessions.revoke' | translate }}
            </button>
          </div>
        } @empty {
          <p>{{ 'account.sessions.empty' | translate }}</p>
        }
        @if (result.pagination.last_page > 1) {
          <div class="actions">
            <button type="button" class="btn sm ghost" [disabled]="busy() || result.pagination.current_page <= 1"
              (click)="load(result.pagination.current_page - 1)">{{ 'account.previousOrderPage' | translate }}</button>
            <span>{{ 'account.orderPage' | translate: { page: result.pagination.current_page, total: result.pagination.last_page } }}</span>
            <button type="button" class="btn sm ghost" [disabled]="busy() || result.pagination.current_page >= result.pagination.last_page"
              (click)="load(result.pagination.current_page + 1)">{{ 'account.nextOrderPage' | translate }}</button>
          </div>
        }
      }
      <button type="button" class="btn sm ghost" [disabled]="busy()" (click)="load()">
        {{ (page() ? 'account.sessions.refresh' : 'account.sessions.show') | translate }}
      </button>
    </section>
  `,
  styles: `
    :host { display: block; }
    .actions { display: flex; flex-wrap: wrap; gap: .75rem; align-items: center; margin-block: .75rem; }
  `,
})
export class CustomerSessionsComponent {
  private readonly api = inject(AccountApi);
  private readonly session = inject(SessionStore);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  readonly page = signal<Paginated<CustomerSession> | null>(null);
  readonly busy = signal(false);
  readonly failed = signal(false);

  load(page = 1): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.failed.set(false);
    this.api.sessions(page).pipe(finalize(() => this.busy.set(false)), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => this.page.set(result),
        error: () => this.failed.set(true),
      });
  }

  revoke(id: number): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.failed.set(false);
    this.api.revokeSession(id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (result) => {
        this.busy.set(false);
        if (result?.current) {
          this.session.clear();
          void this.router.navigate(['/']);
        } else {
          this.load();
        }
      },
      error: () => {
        this.busy.set(false);
        this.failed.set(true);
      },
    });
  }
}
