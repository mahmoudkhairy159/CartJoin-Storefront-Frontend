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
export function classifyEvent(status: number | string | null | undefined): TimelineKey {
  // Shipment's parcel statuses differ from the order-level shipping status.
  switch (status) {
    case 1: return 'confirmed';
    case 2:
    case 3: return 'packed';
    case 4:
    case 5:
    case 7: return 'in_transit';
    case 6: return 'delivered';
    default: break;
  }
  const text = String(status ?? '').toLowerCase();
  if (/out[\s_-]*for[\s_-]*delivery|courier|with driver|attempt|fail|except|refus|undeliver|not[\s_-]+deliver/.test(text)) {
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
  const hasProofField = shipment?.verified_status !== undefined;
  for (const event of sorted) {
    const key = classifyEvent(event.status);
    if (event.is_test || (key === 'delivered' && hasProofField && !event.is_verified)) continue;
    byKey.set(key, event);
  }
  const delivered = isDelivered(shipment) || (!hasProofField && byKey.has('delivered'));
  let highest = -1;
  TIMELINE_KEYS.forEach((key, index) => {
    if (byKey.has(key)) {
      highest = index;
    }
  });
  if (highest < 0 && shipment) {
    const status = shipment.verified_status ?? shipment.status;
    const milestone = classifyEvent(status);
    highest = TIMELINE_KEYS.indexOf(!delivered && milestone === 'delivered' ? 'in_transit' : milestone);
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
      when: event?.occurred_at ?? (key === 'delivered' && delivered ? shipment?.delivered_at ?? shipment?.verified_status_at ?? null : null),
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
  if (shipment.verified_status !== undefined) {
    return shipment.verified_status === 6;
  }
  if (typeof shipment.status === 'number') {
    return shipment.status === 6;
  }
  return /^delivered$/i.test(shipment.status) || !!shipment.delivered_at;
}
