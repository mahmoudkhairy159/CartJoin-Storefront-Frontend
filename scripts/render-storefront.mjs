import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

import { cmsBootstrap, htmlEscape, renderCmsPage, safeUrl } from './cms-markup.mjs';
import {
  SHOP_PAGE_SIZE, presentStorefrontSeo, privateStorefrontPath, redirectLocation, shopQueryKeys,
  storefrontDirectoryPresentation, storefrontDirectoryRoute, storefrontRouteKey,
} from '../src/app/core/seo/storefront-seo.mjs';

const supportedRedirectStatus = [301, 302];
const directoryEndpoints = {
  brands: 'brands', branches: 'tenant-branches', journal: 'cms/content-blocks?placement=journal',
  faqs: 'faqs', vendor: 'vendors', flash: 'flash-sales/active',
};

function directoryEndpoint(directory) {
  const { section, segment } = directory;
  if (!segment) return directoryEndpoints[section];
  const slug = decodeURIComponent(segment);
  if (!slug || /[\s/\\]/u.test(slug) || slug === '.' || slug === '..') return null;
  if (section === 'faqs' && !/^[1-9]\d*$/u.test(slug)) return null;
  if (section === 'flash' && ['active', 'upcoming'].includes(slug)) return null;
  return (section === 'vendor' ? 'vendors/slug/' : section === 'flash' ? 'flash-sales/' : 'faqs/')
    + encodeURIComponent(slug);
}

function directoryContent(record) {
  return {
    title: record?.title ?? record?.name ?? record?.question,
    description: record?.description ?? record?.answer,
    image_url: record?.image_url ?? record?.logo_url,
  };
}

function directoryList(directory, payload, lang) {
  const rows = Array.isArray(payload) ? payload : payload?.data ?? payload?.items;
  if (!Array.isArray(rows) || !rows.length) return '';
  const links = rows.slice(0, 20).map((row) => {
    const title = directoryContent(row).title;
    if (typeof title !== 'string' || !title.trim()) return '';
    const target = directory.section === 'faqs' ? row.id
      : ['flash', 'vendor'].includes(directory.section) ? row.slug : null;
    const text = htmlEscape(title);
    const validTarget = target && !/[\s/\\]/u.test(String(target)) && !['.', '..'].includes(String(target));
    return '<li>' + (validTarget
      ? '<a href="/' + directory.section + '/' + htmlEscape(encodeURIComponent(target)) + '?lang=' + lang + '">' + text + '</a>'
      : text) + '</li>';
  }).join('');
  return links ? '<ul>' + links + '</ul>' : '';
}

function documentAttributes(url, lang, { productMiss = false, requestLanguage = lang } = {}) {
  const key = htmlEscape(storefrontRouteKey(url));
  const missing = productMiss ? ' data-storefront-redirect-checked="' + key +
    '" data-storefront-guest-product-miss="' + htmlEscape(url.pathname) + '"' : '';
  const requested = requestLanguage !== lang ? ' data-storefront-request-lang="' + requestLanguage + '"' : '';
  return '<html data-storefront-url="' + key + '"' + missing + requested +
    ' lang="' + lang + '" dir="' + (lang === 'ar' ? 'rtl' : 'ltr') + '">';
}

function markupTags(tags) {
  return tags.map(({ tag, attributes, content }) => {
    const attrs = Object.entries(attributes)
      .map(([key, value]) => ' ' + key + '="' + htmlEscape(value) + '"').join('');
    return '<' + tag + ' data-storefront-seo' + attrs + '>' +
      (tag === 'script' ? content + '</script>' : '');
  }).join('');
}

function publicError(status, lang) {
  const message = status === 503
    ? (lang === 'ar' ? 'المتجر غير متاح مؤقتًا' : 'The store is temporarily unavailable')
    : status === 410
      ? (lang === 'ar' ? 'هذه الصفحة لم تعد متاحة' : 'This page is no longer available')
      : (lang === 'ar' ? 'الصفحة غير موجودة' : 'Page not found');
  return '<!doctype html><html lang="' + lang + '" dir="' + (lang === 'ar' ? 'rtl' : 'ltr') +
    '"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>' + message +
    '</title></head><body><main><h1>' + message + '</h1></main></body></html>';
}

function bannerMarkup(banner, base, headingTag) {
  const title = String(banner.title ?? '').trim();
  if (!title) return '';

  const destination = (banner.link_url ?? banner.url ?? '').trim();
  const url = !/[\s\\]/u.test(destination) && /^(?:\/(?!\/)|https?:\/\/)/iu.test(destination)
    ? safeUrl(destination, base)
    : null;
  const link = url ? new URL(url) : null;
  const label = htmlEscape(title);
  const content = link && !link.username && !link.password
    ? '<a href="' + htmlEscape(link.href) + '"' +
      (banner.link_target === '_blank' ? ' target="_blank" rel="noopener noreferrer"' : '') +
      '>' + label + '</a>'
    : label;
  const copy = [banner.subtitle, banner.description]
    .filter(Boolean).map((line) => '<p>' + htmlEscape(line) + '</p>').join('');
  return '<article><' + headingTag + '>' + content + '</' + headingTag + '>' + copy + '</article>';
}

const defaultEditorOrigins = [
  'https://tenant-cart-join.mahmoud-khairy.com',
  'https://admin-cart-join.mahmoud-khairy.com',
];
const editorNonce = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu;

function editorOrigin(value, storefront, configured) {
  const isLocal = (host) => ['localhost', '127.0.0.1', '[::1]'].includes(host) || host.endsWith('.localhost');
  try {
    const candidate = new URL(value);
    return candidate.origin === value && ['http:', 'https:'].includes(candidate.protocol) &&
      ((candidate.protocol === 'https:' && configured.includes(value)) ||
        (isLocal(candidate.hostname) && isLocal(storefront.hostname)))
      ? value : null;
  } catch {
    return null;
  }
}

/** Only public reads go to the configured API origin. Caller credentials never enter the render. */
export function createRenderer({ apiOrigin, sites, shell, fetcher = fetch, editorPreviewOrigins = defaultEditorOrigins }) {
  const tenants = new Map(sites.map(({ origin, tenantId, apiOrigin: channelOrigin }) => {
    const base = new URL(origin);
    const upstream = new URL(channelOrigin ?? apiOrigin);
    if (!Number.isSafeInteger(tenantId) || tenantId < 1) throw new Error('Invalid configured tenant');
    if (!['https:', 'http:'].includes(upstream.protocol) || upstream.username || upstream.password) {
      throw new Error('Invalid configured API origin');
    }
    return [base.host, { base, tenantId, upstream: upstream.origin, channel: Boolean(channelOrigin) }];
  }));
  return async (request, response) => {
    const site = tenants.get(request.headers.host?.toLowerCase());
    let privatePreview = false;
    let lang = 'en';
    const finish = (status, body, extra = {}) => {
      const previewHeaders = privatePreview
        ? { 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow' } : {};
      response.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff', ...previewHeaders, ...extra });
      response.end(request.method === 'HEAD' ? '' : body);
    };
    if (!site) return finish(404, '');
    if (!['HEAD', 'GET'].includes(request.method)) return finish(405, '', { Allow: 'GET, HEAD' });
    try {
      const url = new URL(request.url, site.base);
      if (url.origin !== site.base.origin) return finish(404, '');
      const requestedLocale = url.searchParams.get('lang');
      const hasExplicitLocale = requestedLocale === 'en' || requestedLocale === 'ar';
      lang = requestedLocale === 'ar' ? 'ar' : 'en';
      const product = url.pathname.match(/^\/product\/([^/]+)\/?$/u);
      const page = url.pathname.match(/^\/pages?\/([^/]+)\/?$/u);
      const preview = url.pathname.match(/^\/preview\/cms\/([a-zA-Z0-9_-]+)\/?$/u);
      const editor = /^\/preview\/cms-editor\/?$/u.test(url.pathname);
      privatePreview = editor || url.pathname.startsWith('/preview/cms/');
      if (editor) {
        const origin = editorOrigin(url.searchParams.get('previewOrigin'), site.base, editorPreviewOrigins);
        const valid = origin && editorNonce.test(url.searchParams.get('previewNonce') ?? '');
        const framing = { 'Content-Security-Policy': "frame-ancestors " + (valid ? origin : "'none'") };
        if (!valid) return finish(404, '', framing);

        const previewHtml = shell
          .replace(/<html[^>]*>/i, documentAttributes(url, lang))
          .replace('</head>', '<meta data-storefront-seo name="robots" content="noindex,nofollow"><meta data-storefront-seo name="referrer" content="no-referrer"></head>');
        return finish(200, previewHtml, framing);
      }
      const listing = ['/shop', '/shop/', '/'].includes(url.pathname);
      const directory = storefrontDirectoryRoute(url.pathname);
      const designPreview = editorNonce.test(url.searchParams.get('designPreview') ?? '');
      if (designPreview && (listing || product || directory ||
          url.pathname === '/design-preview-not-found')) {
        privatePreview = true;
        const locale = url.searchParams.get('previewLocale') === 'ar' ? 'ar' : 'en';
        const previewHtml = shell
          .replace(/<html[^>]*>/i, documentAttributes(url, locale))
          .replace('</head>', '<meta data-storefront-seo name="robots" content="noindex,nofollow"><meta data-storefront-seo name="referrer" content="no-referrer"></head>');
        return finish(200, previewHtml);
      }
      const headers = { Accept: 'application/json', 'X-Tenant-ID': String(site.tenantId) };
      if (hasExplicitLocale || preview) headers['Accept-Language'] = lang;
      if ((!product && !page && !listing && !preview) || url.pathname.startsWith('/pages/')) {
        if (privateStorefrontPath(url.pathname) || designPreview) return finish(404, publicError(404, lang));
        if (directory) {
          let path;
          try { path = directoryEndpoint(directory); } catch { path = null; }
          if (!path) return finish(404, publicError(404, lang));
          const read = (apiPath) => fetcher(new URL('/api/user/v1/' + apiPath, site.upstream), {
            redirect: 'error', signal: AbortSignal.timeout(6000), headers,
          });
          const [result, settings] = await Promise.all([read(path), read('storefront/settings')]);
          if (result.status === 404 || result.status === 410) return finish(result.status, publicError(result.status, lang));
          if (!result.ok || !settings.ok) return finish(503, publicError(503, lang));
          const { data } = await result.json();
          const { data: storefront } = await settings.json();
          if (!hasExplicitLocale) {
            const resolved = result.headers.get('Content-Language') ?? storefront?.default_locale;
            if (resolved === 'ar' || resolved === 'en') lang = resolved;
          }
          if (directory.segment && !data) return finish(404, publicError(404, lang));
          const input = storefrontDirectoryPresentation(directory, lang, directory.segment ? directoryContent(data) : {}, {
            canonical_origin: storefront?.canonical_origin,
            noindex: ['ended', 'cancelled'].includes(data?.phase),
          });
          const head = presentStorefrontSeo({ ...input, url, locale: lang, design: storefront?.design });
          const visible = '<main><h1>' + htmlEscape(head.title) + '</h1>' +
            (head.description ? '<p>' + htmlEscape(head.description) + '</p>' : '') +
            (directory.segment ? '' : directoryList(directory, data, lang)) + '</main>';
          return finish(200, shell.replace(/<html[^>]*>/i, documentAttributes(url, lang))
            .replace(/<title>.*?<\/title>/is, () => '<title>' + htmlEscape(head.title) + '</title>')
            .replace('</head>', () => markupTags(head.tags) + '</head>')
            .replace('<app-root></app-root>', () => '<app-root>' + visible + '</app-root>'));
        }
        const redirect = await readRedirect(fetcher, url, site, headers, true);
        return redirect.location
          ? finish(redirect.status, '', { Location: redirect.location })
          : finish(redirect.status, publicError(redirect.status, lang));
      }
      const home = url.pathname === '/';
      const slug = product?.[1] ?? page?.[1];
      let encodedSlug;
      try {
        encodedSlug = slug && encodeURIComponent(decodeURIComponent(slug));
      } catch {
        return finish(404, publicError(404, lang));
      }
      const endpoint = new URL('/api/user/v1/' + (product ? 'storefront/products/' + encodedSlug
        : page ? 'cms/pages/' + encodedSlug
        : preview ? 'cms/preview/' + preview[1]
        : home ? 'storefront/home' : 'storefront/products'), site.upstream);
      if (listing && !home) {
        endpoint.searchParams.set('per_page', String(SHOP_PAGE_SIZE));
        for (const key of shopQueryKeys) {
          const ids = ['categoryId', 'brandId', 'vendorId', 'attributeValueId'].includes(key);
          if (ids) {
            const values = [...url.searchParams.getAll(key), ...url.searchParams.getAll(key + '[]')];
            if (values.length === 1) endpoint.searchParams.set(key, values[0]);
            else for (const value of values) endpoint.searchParams.append(key + '[]', value);
          } else if (url.searchParams.has(key)) {
            endpoint.searchParams.set(key, url.searchParams.get(key));
          }
        }
      }
      const apiRequest = fetcher(endpoint, { redirect: 'error', signal: AbortSignal.timeout(6000), headers });
      const pagePresentation = home ? null : readDesign(fetcher, site.upstream, headers);
      const api = await apiRequest;
      const contentLocale = api.headers?.get('Content-Language');
      if (!hasExplicitLocale && !preview && (contentLocale === 'en' || contentLocale === 'ar')) lang = contentLocale;
      if (api.status === 404 && (page || product)) {
        const redirect = await readRedirect(fetcher, url, site, headers, !(product && site.channel));
        if (redirect.location) return finish(redirect.status, '', { Location: redirect.location });
        if (redirect.status !== 404) return finish(redirect.status, publicError(redirect.status, lang));
        if (product && site.channel) {
          // A public miss and a product visible only after sign-in share a guest 404.
          const handoff = shell
            .replace(/<html[^>]*>/i, documentAttributes(url, lang, { productMiss: true }))
            .replace('</head>', '<meta data-storefront-seo name="robots" content="noindex,follow"></head>');
          return finish(404, handoff);
        }
        return finish(404, publicError(404, lang));
      }
      if (!api.ok) {
        const status = [404, 410].includes(api.status) ? api.status : 503;
        return finish(status, publicError(status, lang));
      }
      const { data } = await api.json();
      const item = product ? data.product : (page || preview) ? data : null;
      const seo = data.seo ?? {};
      const contentLanguage = seo.content_locale ?? item?.content_locale;
      const headLanguage = ['en', 'ar'].includes(contentLanguage) ? contentLanguage : lang;
      const design = data.settings?.design ?? await pagePresentation;
      const hero = home && design?.sections?.hero !== false ? design?.hero?.[lang] : null;
      const introduction = home ? null : design?.templates?.[product ? 'product' : page ? 'page' : 'shop']?.[lang];
      const presentation = presentStorefrontSeo({
        kind: home ? 'home' : product ? 'product' : page || preview ? 'page' : 'shop',
        url, locale: headLanguage, seo, content: item ?? undefined, design, preview: Boolean(preview),
      });
      const { title: name, description } = presentation;
      const favicon = safeUrl(design?.chrome?.favicon_url, site.base);
      const head = markupTags(presentation.tags);
      const customHome = home && data.uses_custom_layout === true;
      const links = listing ? productLinks(data.data ?? [], lang) : '';
      const customSections = customHome ? renderCustomHomeSections(data, design, site.base, lang) : '';
      const introductionMarkup = item && (introduction?.heading || introduction?.description) ?
        '<div data-storefront-copy>' +
          (introduction.heading ? '<p>'+htmlEscape(introduction.heading)+'</p>' : '') +
          (introduction.description ? '<p>'+htmlEscape(introduction.description)+'</p>' : '') +
        '</div>' : '';
      const visibleHeading = hero?.heading?.trim() || (!home && !item ? introduction?.heading : null) || name;
      const visibleDescription = hero?.description?.trim() || (!home && !item ? introduction?.description : null) || description;
      const heroBanners = home && !customHome && design?.sections?.hero !== false
        ? (data.banners?.homepage_hero ?? data.homepage_hero ?? []).filter((banner) =>
            [banner.title, banner.subtitle, banner.description, banner.image_url,
              banner.mobile_image_url, banner.link_url ?? banner.url].some((value) => value?.trim()))
        : [];
      const placement = home && !customHome && design?.sections?.promotions !== false
        ? 'homepage_promo'
        : product ? 'product_page_side' : null;
      const secondaryBanners = placement
        ? (data.banners?.[placement] ?? (home ? data.homepage_promo : null) ?? [])
          .map((banner) => bannerMarkup(banner, site.base, 'h2')).join('')
        : '';
      const hasStatement = [hero?.heading, hero?.description, hero?.primary_label, hero?.secondary_label]
        .some((copy) => copy?.trim());
      const campaignOwnsHeading = Boolean(heroBanners[0]?.title?.trim()) && !hasStatement;
      const headingMarkup = (campaignOwnsHeading
        ? ''
        : '<h1>'+htmlEscape(visibleHeading)+'</h1><p>'+htmlEscape(visibleDescription)+'</p>') +
        heroBanners.map((banner, i) =>
          bannerMarkup(banner, site.base, campaignOwnsHeading && i === 0 ? 'h1' : 'h2'),
        ).join('');
      const cms = page || preview ? renderCmsPage(data, site.base, lang, Boolean(preview), design) : null;
      const visible = '<main>' + introductionMarkup +
        (cms?.markup ?? headingMarkup + secondaryBanners + customSections + (links ? '<ul>' + links + '</ul>' : '')) + '</main>';
      const bootstrap = cms ? cmsBootstrap(cms.payload, url.pathname, lang) : '';
      const icon = favicon ? '<link rel="icon" href="'+htmlEscape(favicon)+'">' : '';
      const index = icon ? shell.replace(/<link\b[^>]*\brel=["']icon["'][^>]*>/iu, '') : shell;
      finish(200, index.replace(/<html[^>]*>/i, documentAttributes(url, headLanguage, { requestLanguage: lang }))
        .replace(/<title>.*?<\/title>/is, () => '<title>'+htmlEscape(name)+'</title>')
        .replace('</head>', () => icon+head+'</head>')
        .replace('<app-root></app-root>', () => bootstrap+'<app-root>'+visible+'</app-root>'));
    } catch {
      finish(503, publicError(503, lang));
    }
  };
}

function productLinks(products, lang) {
  return products.filter(product => product.slug).map(product =>
    '<li><a href="/product/'+htmlEscape(encodeURIComponent(product.slug))+'?lang='+lang+'">'+htmlEscape(product.name || product.slug)+'</a></li>',
  ).join('');
}

function renderCustomHomeSections(data, design, base, lang) {
  return (data.sections ?? []).map(section => {
    if (section.type === 'banner_placement') {
      const placement = section.placement;
      if ((placement !== 'homepage_hero' && placement !== 'homepage_promo') ||
          design?.sections?.[placement === 'homepage_hero' ? 'hero' : 'promotions'] === false) return '';
      return (section.banners ?? []).map(banner => bannerMarkup(banner, base, 'h2')).join('');
    }
    if (design?.sections?.featured === false ||
        (section.type !== 'featured_products' && section.type !== 'featured_category')) return '';
    const links = productLinks(section.products ?? [], lang);
    if (!links) return '';
    const label = section.label?.trim() || (lang === 'ar' ? 'منتجات مميزة' : 'Featured products');
    return '<section><h2>'+htmlEscape(label)+'</h2><ul>'+links+'</ul></section>';
  }).join('');
}

async function readDesign(fetcher, upstream, headers) {
  try {
    const response = await fetcher(new URL('/api/user/v1/storefront/design', upstream), {
      redirect: 'error', signal: AbortSignal.timeout(1500), headers,
    });
    return response.ok ? (await response.json()).data?.design : null;
  } catch {
    return null;
  }
}

async function readRedirect(fetcher, source, site, headers, recordMiss) {
  const endpoint = new URL('/api/user/v1/seo/redirects/resolve', site.upstream);
  endpoint.searchParams.set('path', source.pathname + source.search);
  if (recordMiss) endpoint.searchParams.set('record_miss', '1');
  const outcome = await fetcher(endpoint, { redirect: 'error', signal: AbortSignal.timeout(2500), headers });
  if (outcome.status === 410) return { status: 410 };
  if (outcome.status === 404 || outcome.status === 422) return { status: 404 };
  if (!outcome.ok) return { status: 503 };
  const { data } = await outcome.json();
  const location = supportedRedirectStatus.includes(data?.status) && redirectLocation(data.to, source);
  return location ? { status: data.status, location } : { status: 404 };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const shell = await readFile(process.env.STOREFRONT_INDEX || 'dist/Angular-Multitenancy-Ecommerce-Storefront-Frontend/browser/index.html','utf8');
  const handler = createRenderer({
    shell,
    sites: JSON.parse(process.env.STOREFRONT_SITES || '[]'),
    apiOrigin: new URL(process.env.STOREFRONT_API_ORIGIN).origin,
    editorPreviewOrigins: process.env.STOREFRONT_CMS_EDITOR_ORIGINS
      ? JSON.parse(process.env.STOREFRONT_CMS_EDITOR_ORIGINS)
      : defaultEditorOrigins,
  });
  createServer(handler).listen(Number(process.env.PORT || 4305), '127.0.0.1');
}
