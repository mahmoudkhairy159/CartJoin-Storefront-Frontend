import type { ImageSource } from '@cartjoin/dashboard-core/image';

/* ---------- Reviews & Q&A ---------- */
export interface ReviewResponse {
  body: string;
  is_official?: boolean;
  kind?: 'seller' | 'store';
  author_name?: string;
  created_at: string;
}

export interface ReviewImage {
  id?: number;
  url?: string | null;
  variants?: ImageSource[];
}

export interface Review {
  id: number;
  product_id?: number;
  product_name?: string | null;
  status_label?: string;
  status?: number;
  revision?: number;
  rating: number;
  title?: string | null;
  body: string;
  images?: ReviewImage[];
  is_verified_purchase: boolean;
  helpful_count: number;
  author_name?: string;
  created_at: string;
  responses?: ReviewResponse[];
}

export interface EligibleReviewItem {
  id: number;
  product_id: number;
  product_name: string;
}

export interface ReviewPayload {
  order_item_id: number;
  rating: number;
  title?: string;
  body: string;
}

export interface ProductQuestion {
  id: number;
  question: string;
  author_name?: string;
  created_at: string;
  answers?: { body: string; is_official: boolean; author_name?: string; created_at: string }[];
}

/* ---------- Notifications ---------- */
export const NOTIFICATION_CATEGORIES = ['orders', 'billing', 'reviews', 'promotions', 'account', 'system'] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export interface NotificationUnreadCount {
  unread_count: number;
}

export interface AppNotification {
  id: string;
  title: string;
  body?: string | null;
  channel?: string;
  category?: NotificationCategory | null;
  status?: string;
  read_at?: string | null;
  action_url?: string | null;
  data?: Record<string, unknown> | null;
  created_at: string;
}

export interface NotificationTopic {
  key: string;
  label: string;
  description?: string | null;
  subscribed: boolean;
}

export interface NotificationSubscription {
  topic_key: string;
}

/* ---------- Support ---------- */
export const SUPPORT_TICKET_STATUS = {
  submitted: 1,
  reviewing: 2,
  resolved: 3,
  rejected: 4,
  waiting: 5,
  closed: 6,
} as const;

export const SUPPORT_TICKET_TOPIC = { general: 1, order: 2, payment: 3, return: 4 } as const;
export type SupportTicketTopic = (typeof SUPPORT_TICKET_TOPIC)[keyof typeof SUPPORT_TICKET_TOPIC];

export interface SupportTicketAttachment {
  id: number;
  file_name: string;
  visibility: number;
}

export interface SupportTicketMessage {
  id: number;
  body: string;
  author?: { type: string; id: number | null; name?: string | null } | null;
  visibility: number;
  created_at: string;
  attachments?: SupportTicketAttachment[];
}

export interface SupportTicket {
  unread?: boolean;
  latest_message_id?: number | null;
  id: number;
  subject: string;
  description: string;
  priority: number;
  priority_label: string;
  status: number;
  status_label: string;
  response?: string | null;
  image_url?: string | null;
  reviewed_at?: string | null;
  order_id?: number | null;
  topic?: SupportTicketTopic;
  parent_ticket_id?: number | null;
  version?: number;
  allowed_statuses?: number[];
  first_response_due_at?: string | null;
  resolution_due_at?: string | null;
  first_responded_at?: string | null;
  messages?: SupportTicketMessage[];
  attachments?: SupportTicketAttachment[];
  created_at: string;
  updated_at?: string;
}

export interface PresignedUploadRequest {
  filename: string;
  mime_type: string;
  size?: number;
  purpose?: string;
}

export interface SupportTicketPayload {
  subject: string;
  description: string;
  priority: number;
  order_id?: number | null;
  topic: SupportTicketTopic;
  attachments?: readonly File[];
}

export interface PresignedUpload {
  upload_url: string;
  file_url: string;
  headers?: Record<string, string>;
}
