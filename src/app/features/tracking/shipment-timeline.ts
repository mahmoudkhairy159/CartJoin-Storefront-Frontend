import { ShippingStatus } from '@domain/enums/order-status.enum';
import { Shipment, ShipmentEvent } from '@domain/models/commerce.model';

export type TimelineState = 'done' | 'now' | 'next';

export interface TimelineStep {
  key: TimelineKey;
  /** i18n key `tracking.steps.<key>` */
  labelKey: string;
  description: string | null;
  when: string | null;
  location: string | null;
  state: TimelineState;
}

export type TimelineKey = 'confirmed' | 'packed' | 'in_transit' | 'out_for_delivery' | 'delivered';

export const TIMELINE_KEYS: TimelineKey[] = ['confirmed', 'packed', 'in_transit', 'out_for_delivery', 'delivered'];

/** Carrier event wording → one of the five canonical milestones. */
export function classifyEvent(status: string | null | undefined): TimelineKey {
  const text = (status ?? '').toLowerCase();
  if (/out[\s_-]*for[\s_-]*delivery|courier|with driver|attempt/.test(text)) {
    return 'out_for_delivery';
  }
  if (/deliver|signed|received by/.test(text)) {
    return 'delivered';
  }
  if (/transit|depart|arriv|hub|sort|shipped|in route|en route|dispatch/.test(text)) {
    return 'in_transit';
  }
  if (/pack|handed|pickup|picked|label|ready/.test(text)) {
    return 'packed';
  }
  if (/confirm|accept|creat|pending|placed|process/.test(text)) {
    return 'confirmed';
  }
  return 'in_transit';
}

/**
 * Folds the carrier's event feed onto the five milestones: every milestone
 * that has an event (or sits below the latest one) is done, the latest is
 * `now`, the rest are `next`. A delivered shipment completes the row.
 */
export function buildTimeline(shipment: Shipment | null | undefined, events: ShipmentEvent[] = []): TimelineStep[] {
  const byKey = new Map<TimelineKey, ShipmentEvent>();
  const sorted = [...events].sort((a, b) => new Date(a.occurred_at).getTime() - new Date(b.occurred_at).getTime());
  for (const event of sorted) {
    byKey.set(classifyEvent(event.status), event);
  }
  const delivered = isDelivered(shipment) || byKey.has('delivered');
  let highest = -1;
  TIMELINE_KEYS.forEach((key, index) => {
    if (byKey.has(key)) {
      highest = index;
    }
  });
  if (highest < 0 && shipment) {
    highest = statusIndex(shipment.status);
  }
  if (delivered) {
    highest = TIMELINE_KEYS.length - 1;
  }
  return TIMELINE_KEYS.map((key, index) => {
    const event = byKey.get(key);
    const state: TimelineState = delivered
      ? 'done'
      : index < highest
        ? 'done'
        : index === highest
          ? 'now'
          : 'next';
    return {
      key,
      labelKey: `tracking.steps.${key}`,
      description: event?.description ?? null,
      when: event?.occurred_at ?? (key === 'delivered' && shipment?.delivered_at ? shipment.delivered_at : null),
      location: event?.location ?? null,
      state,
    };
  });
}

/** 0–100 for the timeline `--h` fill and the map pin. */
export function timelineProgress(steps: TimelineStep[]): number {
  const now = steps.findIndex((step) => step.state === 'now');
  if (now < 0) {
    return steps.every((step) => step.state === 'done') ? 100 : 0;
  }
  return Math.round(((now + 0.5) / steps.length) * 100);
}

export function isDelivered(shipment: Shipment | null | undefined): boolean {
  if (!shipment) {
    return false;
  }
  if (typeof shipment.status === 'number') {
    return shipment.status === ShippingStatus.Delivered;
  }
  return /deliver/i.test(shipment.status) || !!shipment.delivered_at;
}

function statusIndex(status: ShippingStatus | string): number {
  if (typeof status === 'number') {
    switch (status) {
      case ShippingStatus.Pending:
        return 0;
      case ShippingStatus.Processing:
        return 1;
      case ShippingStatus.Shipped:
        return 2;
      case ShippingStatus.Delivered:
        return 4;
      default:
        return 0;
    }
  }
  return TIMELINE_KEYS.indexOf(classifyEvent(status));
}
