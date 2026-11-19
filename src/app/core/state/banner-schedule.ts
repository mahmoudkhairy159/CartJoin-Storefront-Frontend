import { isPlatformBrowser } from '@angular/common';
import { computed, effect, inject, PLATFORM_ID, signal, untracked } from '@angular/core';
import { Banner, BannerSchedule } from '@domain/models/storefront.model';

const MAX_TIMER_DELAY = 2_147_483_647;

/** Wakes at a published start or expiry without loading draft or future creatives. */
export function watchBannerSchedule(
  schedule: () => BannerSchedule | undefined,
  published: () => Banner[],
  refresh: () => void,
): (banners: Banner[]) => Banner[] {
  const browser = isPlatformBrowser(inject(PLATFORM_ID));
  const tick = signal(Date.now());
  const offset = computed(() => {
    const serverTime = Date.parse(schedule()?.server_time ?? '');
    return Number.isFinite(serverTime) ? serverTime - Date.now() : 0;
  });
  const currentTime = () => Math.max(tick(), Date.now()) + offset();
  const end = (banner: Banner) => Date.parse(banner.ends_at ?? '') + 1;
  let requestedStart: number | undefined;

  const visible = (banners: Banner[]) =>
    banners.filter((banner) => !banner.ends_at || end(banner) > currentTime());

  effect((cleanup) => {
    if (!browser) return;
    const now = currentTime();
    const nextStart = Date.parse(schedule()?.next_start_at ?? '');
    if (!Number.isFinite(nextStart)) requestedStart = undefined;
    if (nextStart <= now && nextStart !== requestedStart) {
      requestedStart = nextStart;
      untracked(refresh);
    }

    const deadlines = published().map(end).filter((time) => time > now);
    if (nextStart > now) deadlines.push(nextStart);
    const delay = Math.min(...deadlines) - now;
    if (Number.isFinite(delay)) {
      const timer = setTimeout(() => tick.set(Date.now()), Math.min(delay, MAX_TIMER_DELAY));
      cleanup(() => clearTimeout(timer));
    }
  });

  return visible;
}
