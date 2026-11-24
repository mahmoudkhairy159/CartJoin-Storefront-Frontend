import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';

import { Paginated } from '@core/models/paginated.model';
import { RecommendationRail, RecommendedProduct } from '@domain/models/catalog.model';
import {
  AppNotification,
  EligibleReviewItem,
  NotificationSubscription,
  NotificationTopic,
  PresignedUpload,
  PresignedUploadRequest,
  Review,
  ReviewPayload,
  SupportTicket,
  SupportTicketPayload,
} from '@domain/models/engagement.model';
import { ApiClient, QueryParams } from './api-client.service';

/** Shared NotificationResource emits `message`; older storefront payloads used `body`. */
type NotificationWire = AppNotification & { message?: string | null };

function normalizeNotification(notification: NotificationWire): AppNotification {
  return {
    ...notification,
    body: typeof notification.body === 'string'
      ? notification.body
      : typeof notification.message === 'string' ? notification.message : null,
  };
}

/** Notifications, support tickets, uploads, reviews and personal recommendations. */
@Injectable({ providedIn: 'root' })
export class EngagementApi {
  private readonly api = inject(ApiClient);

  eligibleReviews(page: number) {
    return this.api.list<EligibleReviewItem>('me/reviews/eligible-items', { params: { page } });
  }

  myReviews(page: number) {
    return this.api.list<Review>('me/reviews', { params: { page } });
  }

  editReview(productId: number, reviewId: number, payload: Omit<ReviewPayload, 'order_item_id'> & { expected_revision?: number }) {
    return this.api.put<Review>('products/' + productId + '/reviews/' + reviewId, payload);
  }

  deleteReview(productId: number, reviewId: number) {
    return this.api.delete<void>('products/' + productId + '/reviews/' + reviewId);
  }

  uploadReviewPhoto(productId: number, reviewId: number, file: File) {
    const body = new FormData();
    body.append('image', file);
    return this.api.post('products/' + productId + '/reviews/' + reviewId + '/images', body);
  }

  removeReviewPhoto(productId: number, reviewId: number, imageId: number) {
    return this.api.delete(`products/${productId}/reviews/${reviewId}/images/${imageId}`);
  }

  /* ---------- Notifications (`{ items: [], pagination }`) ---------- */
  notifications(params: QueryParams = {}): Observable<Paginated<AppNotification>> {
    return this.api.list<NotificationWire>('notifications', { params }).pipe(
      map((page) => ({ ...page, items: page.items.map(normalizeNotification) })),
    );
  }

  notification(id: string): Observable<AppNotification | undefined> {
    return this.api.get<NotificationWire>(`notifications/${id}`).pipe(
      map((notification) => notification ? normalizeNotification(notification) : undefined),
    );
  }

  markRead(id: string): Observable<AppNotification | undefined> {
    return this.api.post<NotificationWire>(`notifications/${id}/mark-as-read`).pipe(
      map((notification) => notification ? normalizeNotification(notification) : undefined),
    );
  }

  markAllRead(): Observable<void> {
    return this.api.post<void>('notifications/mark-all-as-read').pipe(map(() => undefined));
  }

  topics(): Observable<NotificationTopic[]> {
    return this.api
      .get<NotificationTopic[] | { data: NotificationTopic[] }>('notifications/topics')
      .pipe(map((result) => (Array.isArray(result) ? result : (result?.data ?? []))));
  }

  /** Subscribed topic keys, whatever shape the resource uses. */
  subscriptions(): Observable<string[]> {
    return this.api
      .get<NotificationSubscription[] | { data: NotificationSubscription[] }>('notifications/subscriptions')
      .pipe(
        map((result) => (Array.isArray(result) ? result : (result?.data ?? []))),
        map((entries) =>
          entries.map((entry) => (typeof entry === 'string' ? entry : 'topic' in entry ? entry.topic : entry.key)),
        ),
      );
  }

  subscribe(topic: string): Observable<void> {
    return this.api.post<void>('notifications/topics/subscribe', { topic }).pipe(map(() => undefined));
  }

  unsubscribe(topic: string): Observable<void> {
    return this.api.post<void>('notifications/topics/unsubscribe', { topic }).pipe(map(() => undefined));
  }

  /* ---------- Support ---------- */
  supportTickets(params: QueryParams = {}): Observable<Paginated<SupportTicket>> {
    return this.api.list<SupportTicket>('support-tickets', { params });
  }

  createSupportTicket(payload: SupportTicketPayload, idempotencyKey: string): Observable<SupportTicket | undefined> {
    const body = new FormData();
    body.append('subject', payload.subject);
    body.append('description', payload.description);
    body.append('priority', String(payload.priority));
    body.append('topic', String(payload.topic));
    if (payload.order_id != null) {
      body.append('order_id', String(payload.order_id));
    }
    for (const file of payload.attachments ?? []) {
      body.append('attachments[]', file);
    }
    return this.api.post<SupportTicket>('support-tickets', body, {
      headers: { 'Idempotency-Key': idempotencyKey },
    });
  }

  supportTicket(id: number | string): Observable<SupportTicket | undefined> {
    return this.api.get<SupportTicket>(`support-tickets/${id}`);
  }

  replyToSupportTicket(
    id: number, text: string, attachments: readonly File[], version?: number, followUpKey?: string,
  ) {
    const body = new FormData();
    body.append('body', text);
    if (version !== undefined) body.append('version', String(version));
    for (const file of attachments) {
      body.append('attachments[]', file);
    }
    const operation = followUpKey ? 'follow-ups' : 'messages';
    const headers = followUpKey ? { 'Idempotency-Key': followUpKey } : undefined;
    return this.api.post<SupportTicket>(`support-tickets/${id}/${operation}`, body, { headers });
  }

  changeSupportTicketStatus(id: number, status: number, version?: number) {
    return this.api.request<SupportTicket>('PATCH', `support-tickets/${id}/status`, {
      body: { status, version },
    });
  }

  downloadSupportTicketAttachment(ticketId: number, attachmentId: number) {
    return this.api.getBlob(`support-tickets/${ticketId}/attachments/${attachmentId}`);
  }

  downloadSupportTicketImage(ticketId: number) {
    return this.api.getBlob(`support-tickets/${ticketId}/image`);
  }

  /* ---------- Uploads ---------- */
  presignedUpload(request: PresignedUploadRequest): Observable<PresignedUpload | undefined> {
    return this.api.post<PresignedUpload>('presigned-upload', request);
  }

  /* ---------- Reviews ---------- */
  postReview(productId: number, payload: ReviewPayload): Observable<Review | undefined> {
    return this.api.post<Review>(`products/${productId}/reviews`, payload);
  }

  /* ---------- Recommendations ---------- */
  personalized(limit = 8): Observable<RecommendedProduct[]> {
    return this.api
      .get<RecommendedProduct[] | RecommendationRail | { data: RecommendedProduct[] | RecommendationRail }>(
        'recommendations/personalized',
        { params: { limit } },
      )
      .pipe(
        map((result) => {
          const inner = result && 'data' in result && !Array.isArray(result) ? result.data : result;
          if (Array.isArray(inner)) {
            return inner;
          }
          return inner?.products ?? [];
        }),
      );
  }
}
