/** Resolve paths or HTTP(S) URLs for authored CMS media and links. */
export function cmsHttpUrl(value: string | null | undefined, origin: string): URL | null {
  if (!value || !/^(?:\/(?!\/)|https?:\/\/)/iu.test(value) || /[\s\\]/u.test(value)) {
    return null;
  }
  try {
    const url = new URL(value, origin);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

/** CMS page metadata must stay on the current storefront origin. */
export function storefrontPath(value: string | null | undefined, origin: string): URL | null {
  const url = cmsHttpUrl(value, origin);
  return url?.origin === origin ? url : null;
}

export function cmsPagePath(value: string | null | undefined, origin: string): URL | null {
  const url = storefrontPath(value, origin);
  return url && /^\/page\/[^/]+\/?$/u.test(url.pathname) ? url : null;
}

export function cmsRedirectPath(value: string | null | undefined, origin: string): URL | null {
  return value?.startsWith('/') && !value.startsWith('//') ? cmsPagePath(value, origin) : null;
}
