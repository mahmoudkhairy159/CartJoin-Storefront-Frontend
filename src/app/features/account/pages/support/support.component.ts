import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { Observable, Subscription, distinctUntilChanged, finalize, map } from 'rxjs';

import { EngagementApi } from '@core/api/engagement.api';
import { mapLaravelErrorsToForm } from '@core/forms/laravel-errors';
import { Pagination } from '@core/models/paginated.model';
import { ToastService } from '@core/notifications/toast.service';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { BadgeTone } from '@domain/enums/order-status.enum';
import {
  SUPPORT_TICKET_STATUS,
  SUPPORT_TICKET_TOPIC,
  SupportTicket,
  SupportTicketAttachment,
  SupportTicketPayload,
  SupportTicketTopic,
} from '@domain/models/engagement.model';
import { EmptyStateComponent, SkeletonComponent, StatusBadgeComponent } from '@shared/components';
import { PageNavComponent } from '@shared/components/page-nav/page-nav.component';
import { downloadBlob } from '../../../commerce-common/download';
import { FieldErrorComponent } from '../../../commerce-common/field-error.component';
import { touchAll } from '../../../commerce-common/form.utils';
import { IconComponent } from '@shared/icons';

/** Priorities as the backend enum persists them (`tinyInteger`, first value 1). */
const PRIORITIES = [
  { value: 1, key: 'account.priorities.low' },
  { value: 2, key: 'account.priorities.normal' },
  { value: 3, key: 'account.priorities.high' },
  { value: 4, key: 'account.priorities.urgent' },
];

const LABELS: Readonly<Record<number, string>> = {
  [SUPPORT_TICKET_STATUS.submitted]: 'account.ticketStatus.submitted',
  [SUPPORT_TICKET_STATUS.reviewing]: 'account.ticketStatus.reviewing',
  [SUPPORT_TICKET_STATUS.resolved]: 'account.ticketStatus.resolved',
  [SUPPORT_TICKET_STATUS.rejected]: 'account.ticketStatus.rejected',
  [SUPPORT_TICKET_STATUS.waiting]: 'account.ticketStatus.waiting',
  [SUPPORT_TICKET_STATUS.closed]: 'account.ticketStatus.closed',
};

function positiveId(value: string | null): number | null {
  const id = value && /^[1-9]\d*$/.test(value) ? Number(value) : null;
  return id !== null && Number.isSafeInteger(id) ? id : null;
}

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
    FieldErrorComponent,
    IconComponent,
    PageNavComponent,
  ],
  templateUrl: './support.component.html',
  styleUrl: './support.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SupportComponent {
  private readonly api = inject(EngagementApi);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly route = inject(ActivatedRoute);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);
  private listRequest?: Subscription;
  private detailRequest?: Subscription;
  private createAttempt?: { payload: SupportTicketPayload; key: string };
  private followUpAttempt?: { id: number; body: string; files: readonly File[]; key: string };

  readonly priorities = PRIORITIES;
  readonly language = inject(PreferencesStore).language;
  readonly topics = Object.entries(SUPPORT_TICKET_TOPIC).map(([key, value]) => ({
    value,
    label: `account.ticketTopics.${key}`,
  }));
  readonly statuses = SUPPORT_TICKET_STATUS;
  readonly tickets = signal<SupportTicket[]>([]);
  readonly pagination = signal<Pagination | null>(null);
  readonly loading = signal(true);
  readonly listFailed = signal(false);
  readonly selected = signal<SupportTicket | null>(null);
  readonly selectedId = signal<number | null>(null);
  readonly selectedLoading = signal(false);
  readonly detailFailed = signal(false);
  readonly submitting = signal(false);
  readonly acting = signal(false);
  readonly confirmingClose = signal(false);
  readonly showOrderOnly = signal(false);
  readonly attachments = signal<readonly File[]>([]);
  readonly replyAttachments = signal<readonly File[]>([]);
  readonly orderId = toSignal(
    this.route.queryParamMap.pipe(map((params) => positiveId(params.get('order_id')))),
    { initialValue: null },
  );

  readonly form = this.fb.group({
    subject: ['', [Validators.required, Validators.maxLength(255)]],
    priority: [2, [Validators.required]],
    topic: this.fb.control<SupportTicketTopic>(SUPPORT_TICKET_TOPIC.general, [Validators.required]),
    description: ['', [Validators.required, Validators.maxLength(5000)]],
  });
  readonly replyForm = this.fb.group({
    body: ['', [Validators.required, Validators.maxLength(5000)]],
  });

  readonly others = computed(() =>
    this.tickets().filter((ticket) => ticket.id !== this.selectedId()),
  );
  readonly canReply = computed(() => {
    const status = this.selected()?.status;
    return (
      status === SUPPORT_TICKET_STATUS.submitted ||
      status === SUPPORT_TICKET_STATUS.reviewing ||
      status === SUPPORT_TICKET_STATUS.waiting
    );
  });
  readonly visibleMessages = computed(() =>
    (this.selected()?.messages ?? []).filter((message) => message.visibility === 1),
  );

  constructor() {
    this.route.queryParamMap
      .pipe(
        map((params) => positiveId(params.get('order_id'))),
        distinctUntilChanged(),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((orderId) => {
        this.form.controls.topic.setValue(
          orderId ? SUPPORT_TICKET_TOPIC.order : SUPPORT_TICKET_TOPIC.general,
        );
        this.filterOrder(orderId !== null);
      });
    this.route.queryParamMap
      .pipe(
        map((params) => positiveId(params.get('ticket'))),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((id) => {
        if (id !== null && id !== this.selectedId()) this.loadTicket(id);
      });
  }

  loadPage(page = this.pagination()?.current_page ?? 1): void {
    this.listRequest?.unsubscribe();
    this.loading.set(true);
    this.listFailed.set(false);
    this.listRequest = this.api
      .supportTickets({
        page,
        per_page: 20,
        orderId: this.showOrderOnly() ? this.orderId() : undefined,
      })
      .pipe(
        finalize(() => this.loading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (page) => {
          this.pagination.set(page.pagination);
          this.tickets.set(page.items);
          if (this.selectedId() === null && page.items[0]) {
            this.loadTicket(page.items[0].id);
          }
        },
        error: () => this.listFailed.set(true),
      });
  }

  refresh(): void {
    this.loadPage();
    const id = this.selectedId();
    if (id !== null) this.loadTicket(id);
  }

  filterOrder(onlyOrder: boolean): void {
    this.showOrderOnly.set(onlyOrder);
    this.detailRequest?.unsubscribe();
    this.selectedId.set(null);
    this.selected.set(null);
    this.loadPage(1);
  }

  loadTicket(id: number, acknowledgedTicket?: SupportTicket): void {
    this.detailRequest?.unsubscribe();
    if (this.selectedId() !== id) {
      this.selected.set(acknowledgedTicket ?? null);
      this.replyForm.reset();
      this.replyAttachments.set([]);
      this.confirmingClose.set(false);
    }
    this.selectedId.set(id);
    this.selectedLoading.set(true);
    this.detailFailed.set(false);
    this.detailRequest = this.api
      .supportTicket(id)
      .pipe(
        finalize(() => this.selectedLoading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (full) => {
          if (full) {
            this.selected.set(full);
            this.tickets.update((list) =>
              list.map((entry) => (entry.id === full.id ? full : entry)),
            );
          } else this.detailFailed.set(true);
        },
        error: () => this.detailFailed.set(true),
      });
  }

  onAttach(event: Event, reply = false): void {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = '';
    const target = reply ? this.replyAttachments : this.attachments;
    if (
      target().length + files.length > 5 ||
      files.some(
        (file) => file.size > 5 * 1024 * 1024 || !/\.(jpe?g|png|webp|pdf)$/i.test(file.name),
      )
    ) {
      this.toast.show('account.ticketAttachmentInvalid', { tone: 'danger' });
      return;
    }
    target.update((current) => [...current, ...files]);
  }

  removeAttachment(index: number, reply = false): void {
    const target = reply ? this.replyAttachments : this.attachments;
    target.update((files) => files.filter((_, position) => position !== index));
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
    const payload: SupportTicketPayload = {
      subject: value.subject.trim(),
      description: value.description.trim(),
      priority: value.priority,
      topic: value.topic,
      order_id: this.orderId(),
      attachments: this.attachments(),
    };
    if (!payload.subject || !payload.description) {
      this.toast.show('account.ticketTextRequired', { tone: 'danger' });
      return;
    }

    const previous = this.createAttempt?.payload;
    if (
      !previous ||
      previous.subject !== payload.subject ||
      previous.description !== payload.description ||
      previous.priority !== payload.priority ||
      previous.topic !== payload.topic ||
      previous.order_id !== payload.order_id ||
      previous.attachments !== payload.attachments
    ) {
      this.createAttempt = { payload, key: crypto.randomUUID() };
    }
    const key = this.createAttempt?.key;
    if (!key) return;

    this.submitting.set(true);
    this.api
      .createSupportTicket(payload, key)
      .pipe(
        finalize(() => this.submitting.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (ticket) => {
          this.createAttempt = undefined;
          this.form.reset({ subject: '', priority: 2, description: '', topic: payload.topic });
          this.attachments.set([]);
          this.toast.show('account.ticketCreated', { tone: 'success' });
          if (ticket) this.loadTicket(ticket.id, ticket);
          this.loadPage(1);
        },
        error: (error: unknown) => {
          const unmapped = mapLaravelErrorsToForm(error, this.form);
          if (unmapped[0]) this.toast.show(unmapped[0], { translate: false, tone: 'danger' });
        },
      });
  }

  tone(ticket: SupportTicket): BadgeTone {
    switch (ticket.status) {
      case SUPPORT_TICKET_STATUS.resolved:
      case SUPPORT_TICKET_STATUS.closed:
        return 'ok';
      case SUPPORT_TICKET_STATUS.rejected:
        return 'bad';
      case SUPPORT_TICKET_STATUS.reviewing:
        return 'info';
      case SUPPORT_TICKET_STATUS.waiting:
        return 'accent';
      default:
        return 'pending';
    }
  }

  label(ticket: SupportTicket): string {
    return LABELS[ticket.status] ?? 'account.ticketStatus.unknown';
  }

  priorityLabel(ticket: SupportTicket): string {
    return (
      PRIORITIES.find((item) => item.value === ticket.priority)?.key ??
      'account.ticketStatus.unknown'
    );
  }

  topicLabel(ticket: SupportTicket): string {
    return (
      this.topics.find((topic) => topic.value === ticket.topic)?.label ??
      'account.ticketTopics.general'
    );
  }

  reply(): void {
    const ticket = this.selected();
    const body = this.replyForm.controls.body.value.trim();
    if (!ticket || !body || this.replyForm.invalid) {
      touchAll(this.replyForm);
      return;
    }
    const followUp = ticket.status === SUPPORT_TICKET_STATUS.closed;
    if (!followUp && !this.canReply()) return;
    const files = this.replyAttachments();
    let followUpKey: string | undefined;
    if (followUp) {
      const previous = this.followUpAttempt;
      if (
        !previous ||
        previous.id !== ticket.id ||
        previous.body !== body ||
        previous.files !== files
      ) {
        this.followUpAttempt = { id: ticket.id, body, files, key: crypto.randomUUID() };
      }
      followUpKey = this.followUpAttempt?.key;
    }
    this.runAction(
      this.api.replyToSupportTicket(ticket.id, body, files, ticket.version, followUpKey),
      (result) => {
        if (followUp) this.followUpAttempt = undefined;
        this.replyForm.reset();
        this.replyAttachments.set([]);
        if (followUp && result) this.loadTicket(result.id, result);
        else this.loadTicket(ticket.id);
        this.loadPage(followUp ? 1 : undefined);
        this.toast.show(followUp ? 'account.ticketCreated' : 'account.ticketReplySent', {
          tone: 'success',
        });
      },
      (error) => {
        const unmapped = mapLaravelErrorsToForm(error, this.replyForm);
        if (unmapped[0]) this.toast.show(unmapped[0], { translate: false, tone: 'danger' });
      },
    );
  }

  transition(status: number): void {
    const ticket = this.selected();
    if (!ticket) return;
    this.runAction(this.api.changeSupportTicketStatus(ticket.id, status, ticket.version), () => {
      this.confirmingClose.set(false);
      this.loadTicket(ticket.id);
      this.loadPage();
    });
  }

  download(attachment: SupportTicketAttachment): void {
    const ticket = this.selected();
    if (!ticket || attachment.visibility !== 1) return;
    this.runAction(this.api.downloadSupportTicketAttachment(ticket.id, attachment.id), (result) => {
      if (result.body) downloadBlob(result.body, attachment.file_name);
    });
  }

  downloadImage(): void {
    const ticket = this.selected();
    if (!ticket?.image_url) return;
    this.runAction(this.api.downloadSupportTicketImage(ticket.id), ({ body }) => {
      if (body) downloadBlob(body, `ticket-${ticket.id}-image`);
    });
  }

  private runAction<T>(
    request: Observable<T>,
    next: (value: T) => void,
    error: (error: unknown) => void = () =>
      this.toast.show('account.ticketActionFailed', { tone: 'danger' }),
  ): void {
    if (this.acting()) return;
    this.acting.set(true);
    request
      .pipe(
        finalize(() => this.acting.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next,
        error: (failure: unknown) => {
          if (failure instanceof HttpErrorResponse && failure.status === 409) {
            this.toast.show('account.ticketConflict', { tone: 'danger' });
            this.refresh();
          } else {
            error(failure);
          }
        },
      });
  }
}
