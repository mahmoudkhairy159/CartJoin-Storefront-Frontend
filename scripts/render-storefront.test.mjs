import test from 'node:test';
import assert from 'node:assert/strict';
import {createRenderer} from './render-storefront.mjs';

async function render(host, url, fetcher) {
  const handler = createRenderer({apiOrigin:'https://api.test', sites:[{origin:'https://a.test',tenantId:1},{origin:'https://b.test',tenantId:2}],
    shell:'<html><head><title>Shop</title></head><body><app-root></app-root></body></html>', fetcher});
  const response = {writeHead(code, headers){this.code=code;this.headers=headers}, end(body){this.body=body}};
  await handler({url,method:'GET',headers:{host,'x-tenant-id':'8',cookie:'private',authorization:'private'}},response);
  return response;
}
test('render uses the configured tenant and locale and safely serializes product metadata',async()=>{
  const response=await render('b.test','/product/demo?lang=ar',async(url,{headers})=>{
    assert.equal(url.href,'https://api.test/api/user/v1/storefront/products/demo');
    assert.deepEqual(headers,{Accept:'application/json','Accept-Language':'ar','X-Tenant-ID':'2'});
    return Response.json({data:{product:{name:'A & B'},seo:{canonical_url:'https://a.test/leak',json_ld:{name:'</script>'}}}});
  });
  assert.equal(response.code,200);
  assert.match(response.body,/lang="ar" dir="rtl">/);
  assert.match(response.body,/<h1>A &amp; B<\/h1>/);
  assert.match(response.body,/rel="canonical" href="https:\/\/b.test\/product\/demo\?lang=ar"/);
  assert.ok(!response.body.includes('a.test') && !response.body.includes('"</script>"'));
});
test('rejects unknown tenants and private routes without making any backend request',async()=>{
  const noFetch=()=>assert.fail('unexpected request');
  assert.equal((await render('unknown.test','/',noFetch)).code,404);
  assert.equal((await render('a.test','/account',noFetch)).code,404);
  assert.equal((await render('a.test','/order-drafts/ae18ea50-5d10-4bff-b188-d037e91f3d12?lang=ar',noFetch)).code,404);
});

test('public directories render localized head tags and links on the primary storefront', async () => {
  const response = await render('b.test', '/vendor?utm_source=example', async (url, { headers }) => {
    assert.equal(headers['X-Tenant-ID'], '2');
    if (url.pathname.endsWith('/storefront/settings')) {
      return Response.json({ data: { default_locale: 'ar', canonical_origin: 'https://store.test' } });
    }
    assert.equal(url.pathname, '/api/user/v1/vendors');
    return Response.json({ data: { data: [{ name: 'بائع', slug: 'seller' }] } });
  });
  assert.equal(response.code, 200);
  assert.match(response.body, /lang="ar" dir="rtl"/);
  assert.match(response.body, /<title>البائعون<\/title>/);
  assert.match(response.body, /rel="canonical" href="https:\/\/store.test\/vendor\?lang=ar"/);
  assert.match(response.body, /href="\/vendor\/seller\?lang=ar"/);
});

test('public directory detail uses guest visibility and preserves upstream failures', async () => {
  const request = (status) => render('a.test', '/faqs/22?lang=en', async (url, { headers }) => {
    assert.equal(headers['Accept-Language'], 'en');
    if (url.pathname.endsWith('/storefront/settings')) return Response.json({ data: {} });
    assert.equal(url.pathname, '/api/user/v1/faqs/22');
    return status === 200
      ? Response.json({ data: { question: 'Where is my order?', answer: '<p>Open your orders.</p>' } })
      : new Response(null, { status });
  });
  const page = await request(200);
  assert.match(page.body, /<title>Where is my order\?<\/title>/);
  assert.match(page.body, /name="description" content="Open your orders\."/);
  assert.equal((await request(404)).code, 404);
  assert.equal((await request(500)).code, 503);
});
test('returns a private unindexed shell for the home preview without fetching storefront content', async () => {
  const response = await render(
    'b.test',
    '/?designPreview=166b1253-c1a2-4a80-933a-537ca96d82c0&previewArea=home&previewLocale=ar',
    () => assert.fail('unexpected request'),
  );
  assert.equal(response.code, 200);
  assert.equal(response.headers['Cache-Control'], 'private, no-store');
  assert.equal(response.headers['X-Robots-Tag'], 'noindex, nofollow');
  assert.match(response.body, /lang="ar" dir="rtl">/);
  assert.match(response.body, /<app-root><\/app-root>/);
});
test('a configured channel uses its trusted upstream and hands private product URLs to the signed-in app', async () => {
  const handler = createRenderer({
    apiOrigin: 'https://api.test',
    sites: [{ origin: 'https://trade.test', tenantId: 41, apiOrigin: 'https://trade-api.test' }],
    shell: '<html><head><title>Trade</title></head><body><app-root></app-root></body></html>',
    fetcher: async (url, { headers }) => {
      assert.deepEqual(headers, { Accept: 'application/json', 'X-Tenant-ID': '41' });
      if (url.pathname === '/api/user/v1/seo/redirects/resolve') {
        assert.equal(url.searchParams.get('path'), '/product/restricted');
      }
      return new Response('Private product details', { status: 404 });
    },
  });
  const response = { writeHead(code) { this.code = code; }, end(body) { this.body = body; } };
  await handler({ url: '/product/restricted', method: 'GET', headers: { host: 'trade.test', authorization: 'private' } }, response);
  assert.equal(response.code, 404);
  assert.match(response.body, /noindex,follow/);
  assert.match(response.body, /data-storefront-redirect-checked="\/product\/restricted"/);
  assert.ok(!response.body.includes('Private product details'));
});
test('home uses the published design for the configured tenant and requested locale', async () => {
  const response = await render('b.test', '/?lang=ar', async (url, { headers }) => {
    assert.equal(url.pathname, '/api/user/v1/storefront/home');
    assert.equal(headers['X-Tenant-ID'], '2');
    return Response.json({
      data: {
        settings: {
          design: {
            site_name: 'متجر & سوق',
            hero: {
              en: { heading: 'English heading' },
              ar: { heading: 'أهلاً <وسهلاً>', description: 'تسوّق الآن' },
            },
          },
        },
      },
    });
  });
  assert.equal(response.code, 200);
  assert.match(response.body, /<title>متجر &amp; سوق<\/title>/);
  assert.match(response.body, /<h1>أهلاً &lt;وسهلاً&gt;<\/h1>/);
  assert.match(response.body, /<p>تسوّق الآن<\/p>/);
  assert.doesNotMatch(response.body, /English heading/);
});
test('shop metadata uses published tenant copy and share image', async () => {
  for (const [host, tenantId, heading] of [['a.test', '1', 'First collection'], ['b.test', '2', 'Second collection']]) {
    const response = await render(host, '/shop', async (url, { headers }) => {
      assert.equal(headers['X-Tenant-ID'], tenantId);
      if (url.pathname.endsWith('/products')) {
        return Response.json({ data: { data: [] } });
      }
      assert.equal(url.pathname, '/api/user/v1/storefront/design');
      return Response.json({ data: { design: {
        templates: { shop: { en: { heading, description: '<Shop the edit>' } } },
        chrome: { share_image_url: `https://${host}/share.jpg`, favicon_url: `https://${host}/icon.png` },
      } } });
    });
    assert.equal(response.code, 200);
    assert.ok(response.body.includes('<h1>'+heading+'</h1>'));
    assert.ok(response.body.includes('<p>&lt;Shop the edit&gt;</p>'));
    assert.ok(response.body.includes(`property="og:image" content="https://${host}/share.jpg"`));
    assert.ok(response.body.includes(`rel="icon" href="https://${host}/icon.png"`));
  }
});
test('guest home HTML includes the eligible banner destination and escapes translated copy', async () => {
  const response = await render('b.test', '/?lang=ar', async () =>
    Response.json({ data: { banners: {
      homepage_hero: [{ title: 'أهلاً <وسهلاً>', link_url: '/shop', link_target: '_blank' }],
      homepage_promo: [{ title: 'Seasonal promotion', link_url: '//outside.test/path' }],
    } } }),
  );

  assert.equal(response.code, 200);
  assert.ok(response.body.includes('<h1><a href="https://b.test/shop" target="_blank" rel="noopener noreferrer">أهلاً &lt;وسهلاً&gt;</a></h1>'));
  assert.ok(response.body.includes('<h2>Seasonal promotion</h2>'));
  assert.ok(!response.body.includes('outside.test'));
});

test('a published custom homepage renders its sections in order and ignores the legacy layout', async () => {
  const response = await render('b.test', '/', async () => Response.json({ data: {
    uses_custom_layout: true,
    sections: [
      { type: 'featured_category', label: 'Featured <section>', products: [{ name: 'Shoes & bags', slug: 'shoe' }] },
      { type: 'banner_placement', placement: 'homepage_promo', banners: [{ title: 'Summer sale', link_url: '/shop' }] },
    ],
    banners: { homepage_hero: [{ title: 'Legacy hero' }] },
  } }));

  assert.equal(response.code, 200);
  assert.match(response.body, /<h2>Featured &lt;section&gt;<\/h2>.*Shoes &amp; bags.*Summer sale/s);
  assert.doesNotMatch(response.body, /Legacy hero/);
});
test('distinguishes missing public products from backend outages',async()=>{
  for (const [upstream,expected] of [[404,404],[500,503]]) {
    assert.equal((await render('a.test','/product/item',()=>new Response(null,{status:upstream}))).code,expected);
  }
});

test('CMS renders the authored body, placed blocks and actual localized URLs in crawlable HTML', async () => {
  const response = await render('b.test', '/page/about?lang=ar', async (url, { headers }) => {
    assert.equal(headers['X-Tenant-ID'], '2');
    assert.equal(headers['Accept-Language'], 'ar');
    if (url.pathname.endsWith('/design')) {
      return Response.json({ data: { design: { chrome: { share_image_url: '/site.png' } } } });
    }
    assert.equal(url.pathname, '/api/user/v1/cms/pages/about');
    return Response.json({ data: {
      id: 2, slug: 'about', title: 'عن المتجر', content_locale: 'ar',
      content: '<h2>عن منتجاتنا</h2><p>Public page copy with <em>formatting</em></p>' +
        '<img src="/editorial.webp" alt="Shop" width="400" height="250"><script>discarded</script>',
      canonical_path: '/page/عن-المتجر?lang=ar',
      localized_paths: { en: '/page/about?lang=en', ar: '/page/عن-المتجر?lang=ar' },
      seo: { title: 'SEO title', description: 'SEO description', og_image: '/page.png', noindex: true },
      media: [{ id: 1, url: '/photo.jpg', alt_text: 'Shop photo', mime_type: 'image/jpeg', width: 1000, height: 600,
        variants: [{ width: 480, url: '/photo-480.jpg' }] }],
      blocks: [
        { id: 2, key: 'plain', format: 'text', body: '2 < 3' },
        { id: 3, key: 'rich', format: 'markdown', rendered_html: '<p><strong>Markdown</strong></p>' },
        { id: 4, key: 'action', format: 'image_cta', image_url: '/a.png', image_alt: 'A & B', link_url: '/shop', cta_label: 'Open shop',
          image_width: 1200, image_height: 675, image_variants: [{ width: 480, url: '/a-480.webp' }] },
        { id: 5, key: 'list', format: 'product_list', products: [
          { id: 1, title: 'Visible product', href: '/product/visible' },
          { id: 2, title: 'Featured product', href: '/product/featured', image_url: '/featured.jpg',
            image_variants: [{ width: 320, url: '/featured-320.webp' }, { width: 640, url: 'javascript:invalid' }] },
        ] },
      ],
    } });
  });
  assert.equal(response.code, 200);
  assert.match(response.body, /<article lang="ar" dir="rtl">/);
  assert.match(response.body, /<h1>عن المتجر<\/h1>/);
  assert.match(response.body, /<h2>عن منتجاتنا<\/h2>/);
  assert.match(response.body, /<em>formatting<\/em>/);
  assert.match(response.body, /<p>2 &lt; 3<\/p>/);
  assert.match(response.body, /<strong>Markdown<\/strong>/);
  assert.match(response.body, /loading="lazy"/);
  assert.doesNotMatch(response.body, /fetchpriority="high"/);
  assert.match(response.body, /<img src="\/editorial\.webp" alt="Shop" width="400" height="250" loading="lazy" decoding="async" class="cms-editorial-image"/);
  assert.match(response.body, /width="1000" height="600" srcset="https:\/\/b\.test\/photo-480\.jpg 480w"/);
  assert.match(response.body, /alt="A &amp; B" width="1200" height="675" srcset="https:\/\/b\.test\/a-480\.webp 480w"/);
  assert.match(response.body, /src="https:\/\/b\.test\/featured\.jpg" alt="" srcset="https:\/\/b\.test\/featured-320\.webp 320w"[^>]+aspect-ratio:1 \/ 1/);
  assert.match(response.body, /<a href="https:\/\/b\.test\/shop" rel="noopener noreferrer">Open shop<\/a>/);
  assert.match(response.body, /<a href="https:\/\/b\.test\/product\/visible\?lang=ar">Visible product<\/a>/);
  assert.doesNotMatch(response.body, /hreflang=/);
  assert.match(response.body, /property="og:image" content="https:\/\/b\.test\/page\.png"/);
  assert.match(response.body, /content="noindex,follow"/);
  assert.doesNotMatch(response.body, /discarded|<p>SEO description<\/p>/);
  const bootstrap = response.body.match(/id="storefront-cms-page"[^>]*>([^<]+)<\/script>/)?.[1];
  assert.ok(bootstrap);
  assert.match(JSON.parse(bootstrap).rendered_html, /<em>formatting<\/em>/);
});

test('CMS eagerly loads the first image CTA when it leads the article content', async () => {
  const response = await render('b.test', '/page/offers', (url) => {
    if (url.pathname.endsWith('/design')) return Response.json({ data: {} });
    return Response.json({ data: {
      id: 4, slug: 'offers', title: 'Offers', rendered_html: '',
      blocks: [
        { id: 1, key: 'hero', format: 'image_cta', image_url: '/hero.webp' },
        { id: 2, key: 'followup', format: 'image_cta', image_url: '/followup.webp' },
      ],
    } });
  });

  assert.equal(response.code, 200);
  assert.match(response.body, /src="https:\/\/b\.test\/hero\.webp"[^>]+loading="eager" decoding="async" fetchpriority="high"/);
  assert.match(response.body, /src="https:\/\/b\.test\/followup\.webp"[^>]+loading="lazy"/);
  assert.equal((response.body.match(/fetchpriority="high"/g) ?? []).length, 1);
});

test('CMS uses the public redirect resolver and preserves missing, retired and unavailable statuses', async () => {
  for (const [to, outcome, expected] of [
    ['/page/new?lang=ar', 200, 301],
    ['https://outside.test/page/new', 200, 301],
    ['//outside.test/page/new', 200, 404],
    [null, 404, 404],
    [null, 410, 410],
    [null, 500, 503],
  ]) {
    const response = await render('b.test', '/page/old', (url) => {
      if (url.pathname.endsWith('/seo/redirects/resolve')) {
        assert.equal(url.searchParams.get('path'), '/page/old');
        return outcome === 200
          ? Response.json({ data: { to, status: 301 } })
          : new Response(null, { status: outcome });
      }
      return new Response(null, { status: 404 });
    });
    assert.equal(response.code, expected);
    assert.equal(response.headers.Location, expected === 301 ? to : undefined);
  }
  const alias = await render('b.test', '/pages/old?lang=ar', (url) => {
    assert.equal(url.pathname, '/api/user/v1/seo/redirects/resolve');
    assert.equal(url.searchParams.get('path'), '/pages/old?lang=ar');
    return Response.json({ data: { to: '/page/new?lang=ar', status: 301 } });
  });
  assert.equal(alias.code, 301);
  assert.equal(alias.headers.Location, '/page/new?lang=ar');
});

test('signed CMS preview is private and missing preview never retries a public endpoint', async () => {
  for (const valid of [true, false]) {
    const response = await render('b.test', '/preview/cms/demo_token', (url, { headers }) => {
      assert.equal(headers.Authorization, undefined);
      assert.equal(headers.Cookie, undefined);
      if (url.pathname.endsWith('/design')) return new Response(null, { status: 404 });
      assert.equal(url.pathname, '/api/user/v1/cms/preview/demo_token');
      return valid
        ? Response.json({ data: { title: 'Preview only', content: '<p>Saved draft</p>' } })
        : new Response(null, { status: 404 });
    });
    assert.equal(response.code, valid ? 200 : 404);
    assert.equal(response.headers['Cache-Control'], 'private, no-store');
    assert.equal(response.headers['X-Robots-Tag'], 'noindex, nofollow');
    assert.equal(response.headers['Referrer-Policy'], 'no-referrer');
    if (valid) {
      assert.match(response.body, /<p>Saved draft<\/p>/);
      assert.doesNotMatch(response.body, /rel="canonical"|hreflang|property="og:title"/);
    }
  }
});
test('CMS editor serves the shell only to an exact trusted dashboard and never fetches content', async () => {
  const path = '/preview/cms-editor?previewNonce=1d87c6d6-89d9-4543-bbb6-6d22107cc294&lang=ar';
  const tenant = 'https://tenant-cart-join.mahmoud-khairy.com';
  const response = await render('b.test', path + '&previewOrigin=' + encodeURIComponent(tenant),
    () => assert.fail('editor shell must not fetch upstream content'));
  assert.equal(response.code, 200);
  assert.equal(response.headers['Content-Security-Policy'], 'frame-ancestors ' + tenant);
  assert.equal(response.headers['X-Robots-Tag'], 'noindex, nofollow');
  assert.equal(response.headers['Cache-Control'], 'private, no-store');
  assert.equal(response.headers['Referrer-Policy'], 'no-referrer');
  assert.match(response.body, /lang="ar" dir="rtl"/);

  for (const origin of [tenant + '/', 'https://dashboard.example', 'http://localhost:4400']) {
    const denied = await render('b.test', path + '&previewOrigin=' + encodeURIComponent(origin),
      () => assert.fail('untrusted preview must not fetch upstream content'));
    assert.equal(denied.code, 404);
    assert.equal(denied.headers['Content-Security-Policy'], "frame-ancestors 'none'");
  }
});
