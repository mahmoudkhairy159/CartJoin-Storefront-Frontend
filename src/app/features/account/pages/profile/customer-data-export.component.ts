import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import { Observable, finalize } from 'rxjs';
import { AccountApi, CustomerDataExport } from '@core/api/account.api';
import { downloadBlob } from '../../../commerce-common/download';

@Component({
  selector: 'app-customer-data-export',
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="co-sec">
      <h2>{{ 'account.dataExport.title' | translate }}</h2>
      <p>{{ 'account.dataExport.description' | translate }}</p>
      @if (job(); as current) {
        <p role="status">{{ ('account.dataExport.' + current.status) | translate }}</p>
        @if (current.status === 'completed') {
          <button type="button" class="btn sm" [disabled]="busy()" (click)="download(current.id)">
            {{ 'account.dataExport.download' | translate }}
          </button>
        }
      }
      <button type="button" class="btn sm ghost" [disabled]="busy()" (click)="refresh()">
        {{ 'account.dataExport.refresh' | translate }}
      </button>
      @if (!job() || job()?.status === 'failed' || job()?.status === 'expired') {
        <form (submit)="request(password, $event)">
          <label class="field">
            {{ 'account.currentPassword' | translate }}
            <input #password type="password" autocomplete="current-password" required maxlength="128" [disabled]="busy()" />
          </label>
          <button type="submit" class="btn sm" [disabled]="busy()">{{ 'account.dataExport.request' | translate }}</button>
        </form>
      }
      @if (failed()) {
        <p role="alert">{{ 'account.dataExport.error' | translate }}</p>
      }
    </section>
  `,
})
export class CustomerDataExportComponent {
  private readonly api = inject(AccountApi);
  private readonly destroyRef = inject(DestroyRef);
  readonly job = signal<CustomerDataExport | null>(null);
  readonly busy = signal(false);
  readonly failed = signal(false);

  refresh(): void {
    this.run(this.api.dataExport(), (result) => this.job.set(result ?? null));
  }

  request(input: HTMLInputElement, event: Event): void {
    event.preventDefault();
    if (this.busy() || !input.value) return;
    const currentPassword = input.value;
    input.value = '';
    this.run(this.api.requestDataExport(currentPassword), (result) => this.job.set(result ?? null));
  }

  download(id: string): void {
    this.run(this.api.downloadDataExport(id), ({ body }) => {
      if (body) downloadBlob(body, 'cartjoin-customer-data.json');
    });
  }

  private run<T>(request: Observable<T>, success: (result: T) => void): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.failed.set(false);
    request.pipe(finalize(() => this.busy.set(false)), takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: success, error: () => this.failed.set(true) });
  }
}
