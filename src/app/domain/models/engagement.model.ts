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
export interface AppNotification {
  id: string;
  title: string;
  body?: string | null;
  channel?: string;
  category?: string | null;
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

/** `GET notifications/subscriptions` — either topic keys or topic objects. */
export type NotificationSubscription = string | { topic: string } | NotificationTopic;

/* ---------- Support ---------- */
export interface SupportTicket {
  id: number;
  subject: string;
  description: string;
  priority: number;
  priority_label: string;
  status: number;
  status_label: string;
  response?: string | null;
  responded_at?: string | null;
  image_url?: string | null;
  order_number?: string | null;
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
  image?: File | null;
}

export interface PresignedUpload {
  upload_url: string;
  file_url: string;
  headers?: Record<string, string>;
}
