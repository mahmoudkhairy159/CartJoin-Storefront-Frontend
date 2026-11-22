import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

import { cmsBootstrap, cmsPageUrl, htmlEscape, renderCmsPage, safeUrl } from './cms-markup.mjs';

const plain = (value) => String(value ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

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
    const finish = (status, body, extra = {}) => {
      const previewHeaders = privatePreview
        ? { 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow' } : {};
      response.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff', ...previewHeaders, ...extra });
      response.end(request.method === 'HEAD' ? '' : body);
    };
    if (!site) return finish(404, '');
    if (!['HEAD', 'GET'].includes(request.method)) return finish(405, '');
    try {
      const url = new URL(request.url, site.base);
      if (url.origin !== site.base.origin) return finish(404, '');
      const requestedLocale = url.searchParams.get('lang');
      const hasExplicitLocale = requestedLocale === 'en' || requestedLocale === 'ar';
      let lang = requestedLocale === 'ar' ? 'ar' : 'en';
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
          .replace(/<html[^>]*>/i, '<html lang="' + lang + '" dir="' + (lang === 'ar' ? 'rtl' : 'ltr') + '">')
          .replace('</head>', '<meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer"></head>');
        return finish(200, previewHtml, framing);
      }
      const listing = url.pathname === '/shop' || url.pathname === '/';
      if ((listing || product) && editorNonce.test(url.searchParams.get('designPreview') ?? '')) {
        privatePreview = true;
        const locale = url.searchParams.get('previewLocale') === 'ar' ? 'ar' : 'en';
        const previewHtml = shell
          .replace(/<html[^>]*>/i, '<html lang="' + locale + '" dir="' + (locale === 'ar' ? 'rtl' : 'ltr') + '">')
          .replace('</head>', '<meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer"></head>');
        return finish(200, previewHtml);
      }
      if (!product && !page && !listing && !preview) return finish(404, '');
      if (page && url.pathname.startsWith('/pages/')) {
        return finish(301, '', { Location: '/page/' + page[1] + url.search });
      }
      const publicUrl = new URL(url.pathname, site.base);
      for (const key of ['lang', 'categoryId', 'brandId', 'vendorId', 'minPrice', 'maxPrice', 'inStock', 'sort', 'search', 'page', 'minRating', 'attributeValueId']) {
        if (url.searchParams.has(key)) publicUrl.searchParams.set(key, url.searchParams.get(key));
      }
      const home = url.pathname === '/';
      const endpoint = new URL('/api/user/v1/' + (product ? 'storefront/products/' + encodeURIComponent(decodeURIComponent(product[1]))
        : page ? 'cms/pages/' + encodeURIComponent(decodeURIComponent(page[1]))
        : preview ? 'cms/preview/' + preview[1]
        : home ? 'storefront/home' : 'storefront/products'), site.upstream);
      if (listing) {
        for (const key of ['categoryId','brandId','vendorId','minPrice','maxPrice','inStock','sort','search','page','minRating','attributeValueId']) {
          if (url.searchParams.has(key)) endpoint.searchParams.set(key, url.searchParams.get(key));
        }
      }
      const headers = { Accept: 'application/json', 'X-Tenant-ID': String(site.tenantId) };
      if (hasExplicitLocale || preview) headers['Accept-Language'] = lang;
      const apiRequest = fetcher(endpoint, { redirect: 'error', signal: AbortSignal.timeout(6000), headers });
      const pagePresentation = home ? null : readDesign(fetcher, site.upstream, headers);
      const api = await apiRequest;
      const contentLocale = api.headers?.get('Content-Language');
      if (!hasExplicitLocale && !preview && (contentLocale === 'en' || contentLocale === 'ar')) lang = contentLocale;
      if (api.status === 404 && page) {
        const redirect = await readCmsRedirect(fetcher, endpoint, headers, site.base);
        if (redirect && redirect.path !== url.pathname + url.search) {
          return finish(redirect.status, '', { Location: redirect.path });
        }
      }
      if (api.status === 404 && product && site.channel) {
        // Let the authenticated application check restricted products.
        return finish(200, shell.replace('</head>', '<meta name="robots" content="noindex,follow"></head>'));
      }
      if (!api.ok) return finish(api.status === 404 ? 404 : 503, '');
      const { data } = await api.json();
      const item = product ? data.product : (page || preview) ? data : null;
      const seo = data.seo ?? {};
      const design = data.settings?.design ?? await pagePresentation;
      const hero = home && design?.sections?.hero !== false ? design?.hero?.[lang] : null;
      const introduction = home ? null : design?.templates?.[product ? 'product' : page ? 'page' : 'shop']?.[lang];
      const siteName = design?.site_name;
      const name = plain(seo.title || item?.meta_title || item?.title || item?.name || (home ? siteName || site.base.hostname : introduction?.heading) || (lang === 'ar' ? 'تسوق المنتجات' : 'Shop products'));
      const description = plain(seo.description || item?.meta_description || item?.short_description || item?.description || item?.content || (home ? hero?.description : introduction?.description));
      const canonical = new URL(safeUrl(seo.canonical_url, site.base, true) ||
        (page && (cmsPageUrl(data.canonical_path, site.base)?.href || cmsPageUrl(data.localized_paths?.[lang], site.base)?.href)) || publicUrl.href);
      if (!page) {
        canonical.searchParams.delete('lang');
        if (lang === 'ar') canonical.searchParams.set('lang', 'ar');
      }
      const alternates = ['en', 'ar'].map(locale => {
        const translated = page ? cmsPageUrl(data.localized_paths?.[locale], site.base) : new URL(canonical);
        if (!translated) return '';
        if (!page) translated.searchParams.set('lang', locale);
        return '<link data-storefront-seo rel="alternate" hreflang="'+locale+'" href="'+htmlEscape(translated.href)+'">';
      }).join('');
      const image = safeUrl(seo.og_image || item?.image_url, site.base) || safeUrl(design?.chrome?.share_image_url, site.base);
      const favicon = safeUrl(design?.chrome?.favicon_url, site.base);
      const head = preview
        ? '<meta data-storefront-seo name="robots" content="noindex,nofollow"><meta data-storefront-seo name="referrer" content="no-referrer">'
        : '<link data-storefront-seo rel="canonical" href="'+htmlEscape(canonical.href)+'">'+alternates+
        '<meta data-storefront-seo property="og:type" content="'+(product ? 'product' : 'website')+'">'+
        '<meta data-storefront-seo property="og:title" content="'+htmlEscape(name)+'">'+
        (siteName ? '<meta data-storefront-seo property="og:site_name" content="'+htmlEscape(siteName)+'">' : '')+
        '<meta data-storefront-seo property="og:url" content="'+htmlEscape(canonical.href)+'">'+
        (description ? '<meta data-storefront-seo name="description" content="'+htmlEscape(description)+'"><meta data-storefront-seo property="og:description" content="'+htmlEscape(description)+'">' : '')+
        (image ? '<meta data-storefront-seo property="og:image" content="'+htmlEscape(image)+'">' : '')+
        (seo.noindex ? '<meta data-storefront-seo name="robots" content="noindex,follow">' : '')+
        (seo.json_ld ? '<script data-storefront-seo type="application/ld+json">'+JSON.stringify(seo.json_ld).replace(/</g,'\\u003c')+'</script>' : '');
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
      finish(200, index.replace(/<html[^>]*>/i, '<html data-storefront-url="'+htmlEscape(publicUrl.pathname+publicUrl.search)+'" lang="'+lang+'" dir="'+(lang==='ar'?'rtl':'ltr')+'">')
        .replace(/<title>.*?<\/title>/is, () => '<title>'+htmlEscape(name)+'</title>')
        .replace('</head>', () => icon+head+'</head>')
        .replace('<app-root></app-root>', () => bootstrap+'<app-root>'+visible+'</app-root>'));
    } catch {
      finish(503, '');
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

async function readCmsRedirect(fetcher, pageEndpoint, headers, base) {
  const outcome = await fetcher(new URL(pageEndpoint.href + '/redirect'), {
    redirect: 'error', signal: AbortSignal.timeout(1500), headers,
  });
  if (!outcome.ok) return null;
  const { data } = await outcome.json();
  if (![301, 302].includes(data?.status) || typeof data?.to !== 'string' ||
      !data.to.startsWith('/') || data.to.startsWith('//')) return null;
  const destination = cmsPageUrl(data.to, base);
  return destination ? { path: destination.pathname + destination.search, status: data.status } : null;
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
