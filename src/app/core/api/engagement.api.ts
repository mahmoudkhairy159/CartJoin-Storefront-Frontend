import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';

import { Paginated } from '@core/models/paginated.model';
import { RecommendationRail, RecommendedProduct } from '@domain/models/catalog.model';
import {
  AppNotification,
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

/** Notifications, support tickets, uploads, reviews and personal recommendations. */
@Injectable({ providedIn: 'root' })
export class EngagementApi {
  private readonly api = inject(ApiClient);

  /* ---------- Notifications (`{ items: [], pagination }`) ---------- */
  notifications(params: QueryParams = {}): Observable<Paginated<AppNotification>> {
    return this.api.list<AppNotification>('notifications', { params });
  }

  notification(id: string): Observable<AppNotification | undefined> {
    return this.api.get<AppNotification>(`notifications/${id}`);
  }

  markRead(id: string): Observable<AppNotification | undefined> {
    return this.api.post<AppNotification>(`notifications/${id}/mark-as-read`);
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

  createSupportTicket(payload: SupportTicketPayload): Observable<SupportTicket | undefined> {
    const body = new FormData();
    body.append('subject', payload.subject);
    body.append('description', payload.description);
    body.append('priority', String(payload.priority));
    if (payload.image) {
      body.append('image', payload.image);
    }
    return this.api.post<SupportTicket>('support-tickets', body);
  }

  supportTicket(id: number | string): Observable<SupportTicket | undefined> {
    return this.api.get<SupportTicket>(`support-tickets/${id}`);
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
