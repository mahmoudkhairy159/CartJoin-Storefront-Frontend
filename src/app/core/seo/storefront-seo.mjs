export const shopQueryKeys = [
  'categoryId', 'brandId', 'vendorId', 'minPrice', 'maxPrice', 'inStock',
  'sort', 'search', 'page', 'minRating', 'attributeValueId',
];
export const SHOP_PAGE_SIZE = 24;

export function storefrontRouteKey(url) {
  const query = new URLSearchParams(url.search);
  query.sort();
  const path = url.pathname.replace(/%[a-f0-9]{2}/giu, (escape) => escape.toUpperCase());
  return path + (query.size ? '?' + query : '');
}

export function storefrontSeoRouteKey(url) {
  const relevant = new URL(url.origin);
  relevant.pathname = url.pathname.replace(/\/$/u, '') || '/';
  const fields = ['lang', 'designPreview', 'previewLocale', 'previewNonce', 'previewOrigin'];
  if (/^\/shop\/?$/u.test(url.pathname)) {
    fields.push(...shopQueryKeys, ...shopQueryKeys.map((key) => key + '[]'));
  }
  for (const key of fields) {
    for (const value of url.searchParams.getAll(key)) relevant.searchParams.append(key, value);
  }
  return storefrontRouteKey(relevant);
}

function webUrl(value, base) {
  if (typeof value !== 'string' || /[\s\\]/u.test(value) ||
      !/^(?:\/(?!\/)|https?:\/\/)/iu.test(value)) return null;
  try {
    const url = new URL(value, base);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

export function redirectLocation(value, source) {
  const target = webUrl(value, source.origin);
  if (!target || (target.origin === source.origin && storefrontRouteKey(target) === storefrontRouteKey(source))) {
    return null;
  }
  return target.origin === source.origin ? target.pathname + target.search + target.hash : target.href;
}

export function privateStorefrontPath(path) {
  return /^\/(?:api|auth|account|cart|wishlist|checkout|order-drafts|track|maintenance|preview)(?:\/|$)/u.test(path);
}

function plain(value) {
  return (typeof value === 'string' ? value : '').replace(/<[^>]*>/gu, ' ').replace(/\s+/gu, ' ').trim();
}

function listedCanonical(url) {
  const facets = ['categoryId', 'brandId'];
  const values = (key) => [...url.searchParams.getAll(key), ...url.searchParams.getAll(key + '[]')];
  const selected = facets.filter((key) => values(key).length);
  const id = selected.length === 1 && values(selected[0]).length === 1 ? values(selected[0])[0] : null;
  const facet = id && /^[1-9]\d*$/u.test(id) ? selected[0] : null;
  const nonIndexable = shopQueryKeys.some((key) => (url.searchParams.has(key) || url.searchParams.has(key + '[]')) &&
    key !== facet && !(key === 'page' && url.searchParams.getAll(key).length === 1 && url.searchParams.get(key) === '1'));
  const canonical = new URL('/shop', url);
  if (facet) canonical.searchParams.set(facet, id);
  return { canonical, nonIndexable };
}

export function presentStorefrontSeo({ kind, url, locale, seo = {}, content = {}, design, preview }) {
  const hero = kind === 'home' && design?.sections?.hero !== false ? design?.hero?.[locale] : null;
  const template = kind === 'home' ? null : design?.templates?.[kind]?.[locale];
  const siteName = plain(design?.site_name);
  const title = [seo.title, content.meta_title, content.title, content.name,
    kind === 'home' ? siteName || url.hostname : template?.heading]
    .map(plain).find(Boolean) || (locale === 'ar' ? 'تسوق المنتجات' : 'Shop products');
  const description = [seo.description, content.meta_description, content.short_description,
    content.description, content.rendered_html ?? content.content,
    kind === 'home' ? hero?.description : template?.description].map(plain).find(Boolean) || '';

  const meta = (name, content) => ({ tag: 'meta', attributes: { name, content } });
  const property = (property, content) => ({ tag: 'meta', attributes: { property, content } });
  const link = (rel, href, extra = {}) => ({ tag: 'link', attributes: { rel, href, ...extra } });
  if (preview) {
    return { title, description, tags: [meta('robots', 'noindex,nofollow'), meta('referrer', 'no-referrer')] };
  }

  const verified = webUrl(seo.canonical_origin, url.origin);
  const primary = verified?.origin ?? url.origin;
  function canonicalUrl(value) {
    const candidate = webUrl(value, primary);
    if (!candidate || candidate.origin !== primary) return null;
    candidate.hash = '';
    return candidate;
  }

  const listing = kind === 'shop' ? listedCanonical(url) : null;
  const fallback = listing?.canonical ?? new URL(url.pathname.replace(/\/$/u, '') || '/', url);
  const fallbackUrl = new URL(fallback.pathname + fallback.search, primary);
  fallbackUrl.searchParams.set('lang', locale);
  const canonical = canonicalUrl(seo.canonical_url) ?? canonicalUrl(content.canonical_path) ?? fallbackUrl;
  const alternatePaths = seo.localized_paths ?? content.localized_paths;
  const tags = [link('canonical', canonical.href)];
  for (const language of ['en', 'ar']) {
    let proposed = canonicalUrl(alternatePaths?.[language]);
    if (!alternatePaths && (kind === 'home' || kind === 'shop')) {
      proposed = new URL(fallbackUrl);
      proposed.searchParams.set('lang', language);
    }
    if (proposed && !listing?.nonIndexable && !seo.noindex) {
      tags.push(link('alternate', proposed.href, { hreflang: language }));
    }
  }

  tags.push(
    property('og:type', kind === 'product' ? 'product' : 'website'),
    property('og:title', title),
    property('og:url', canonical.href),
  );
  if (siteName) tags.push(property('og:site_name', siteName));
  if (description) tags.push(meta('description', description), property('og:description', description));
  const image = [seo.og_image, content.image_url, design?.chrome?.share_image_url]
    .map((value) => webUrl(value, url.origin)).find(Boolean);
  if (image) tags.push(property('og:image', image.href));
  if (seo.noindex || listing?.nonIndexable) tags.push(meta('robots', 'noindex,follow'));
  if (seo.json_ld) {
    tags.push({
      tag: 'script',
      attributes: { type: 'application/ld+json' },
      content: JSON.stringify(seo.json_ld).replace(/</gu, '\\u003c'),
    });
  }
  return { title, description, tags };
}
