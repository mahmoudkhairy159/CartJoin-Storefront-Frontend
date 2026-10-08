import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { LucideAngularModule, Paperclip, Plus } from 'lucide-angular';
import { finalize, map } from 'rxjs';

import { EngagementApi } from '@core/api/engagement.api';
import { mapLaravelErrorsToForm } from '@core/forms/laravel-errors';
import { ToastService } from '@core/notifications/toast.service';
import { BadgeTone } from '@domain/enums/order-status.enum';
import { SupportTicket } from '@domain/models/engagement.model';
import { EmptyStateComponent, LightboxService, SkeletonComponent, StatusBadgeComponent } from '@shared/components';
import { RevealDirective } from '@shared/effects';
import { provideLucideIcons } from '@shared/icons';
import { FieldErrorComponent } from '../../../commerce-common/field-error.component';
import { touchAll } from '../../../commerce-common/form.utils';

/** Priorities as the backend enum persists them (`tinyInteger`, first value 1). */
const PRIORITIES = [
  { value: 1, key: 'account.priorities.low' },
  { value: 2, key: 'account.priorities.normal' },
  { value: 3, key: 'account.priorities.high' },
  { value: 4, key: 'account.priorities.urgent' },
];

/**
 * New ticket (multipart) + ticket list; the selected ticket renders its
 * `description` and `response` as a two-message thread under the SLA pulse.
 */
@Component({
  selector: 'app-account-support',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    DatePipe,
    TranslatePipe,
    SkeletonComponent,
    EmptyStateComponent,
    StatusBadgeComponent,
    RevealDirective,
    FieldErrorComponent,
    LucideAngularModule,
  ],
  providers: [provideLucideIcons({ Paperclip, Plus })],
  templateUrl: './support.component.html',
  styleUrl: './support.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SupportComponent {
  private readonly api = inject(EngagementApi);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly route = inject(ActivatedRoute);
  private readonly toast = inject(ToastService);
  private readonly lightbox = inject(LightboxService);
  private readonly destroyRef = inject(DestroyRef);

  readonly priorities = PRIORITIES;
  readonly tickets = signal<SupportTicket[]>([]);
  readonly loading = signal(true);
  readonly selected = signal<SupportTicket | null>(null);
  readonly selectedLoading = signal(false);
  readonly submitting = signal(false);
  readonly attachment = signal<File | null>(null);
  readonly orderRef = toSignal(this.route.queryParamMap.pipe(map((params) => params.get('order'))), { initialValue: null });

  readonly form = this.fb.group({
    subject: ['', [Validators.required, Validators.minLength(4)]],
    priority: [2, [Validators.required]],
    description: ['', [Validators.required, Validators.minLength(10)]],
  });

  readonly others = computed(() => this.tickets().filter((ticket) => ticket.id !== this.selected()?.id));
  readonly isOpen = computed(() => {
    const ticket = this.selected();
    return !!ticket && !/resolved|closed/i.test(ticket.status_label);
  });

  constructor() {
    const order = this.orderRef();
    if (order) {
      this.form.patchValue({ subject: `${order} · ` });
    }
    this.api
      .supportTickets({ per_page: 20 })
      .pipe(
        finalize(() => this.loading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (page) => {
          this.tickets.set(page.items);
          if (page.items[0]) {
            this.select(page.items[0]);
          }
        },
        error: () => undefined,
      });
  }

  select(ticket: SupportTicket): void {
    this.selected.set(ticket);
    this.selectedLoading.set(true);
    this.api
      .supportTicket(ticket.id)
      .pipe(
        finalize(() => this.selectedLoading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (full) => {
          if (full && this.selected()?.id === ticket.id) {
            this.selected.set(full);
            this.tickets.update((list) => list.map((entry) => (entry.id === full.id ? full : entry)));
          }
        },
        error: () => undefined,
      });
  }

  onAttach(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.attachment.set(input.files?.[0] ?? null);
    input.value = '';
  }

  submit(): void {
    if (this.submitting()) {
      return;
    }
    if (this.form.invalid) {
      touchAll(this.form);
      return;
    }
    const value = this.form.getRawValue();
    this.submitting.set(true);
    this.api
      .createSupportTicket({
        subject: value.subject.trim(),
        description: value.description.trim(),
        priority: Number(value.priority),
        image: this.attachment(),
      })
      .pipe(
        finalize(() => this.submitting.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (ticket) => {
          this.form.reset({ subject: '', priority: 2, description: '' });
          this.attachment.set(null);
          this.toast.show('account.ticketCreated', { tone: 'success' });
          if (ticket) {
            this.tickets.update((list) => [ticket, ...list]);
            this.selected.set(ticket);
          }
        },
        error: (error: unknown) => {
          const unmapped = mapLaravelErrorsToForm(error, this.form);
          if (unmapped[0]) {
            this.toast.show(unmapped[0], { translate: false, tone: 'danger' });
          }
        },
      });
  }

  tone(ticket: SupportTicket): BadgeTone {
    if (/resolved|closed/i.test(ticket.status_label)) {
      return 'ok';
    }
    if (/progress|answered|replied/i.test(ticket.status_label)) {
      return 'info';
    }
    return 'pending';
  }

  openImage(url: string): void {
    this.lightbox.open(url);
  }
}
