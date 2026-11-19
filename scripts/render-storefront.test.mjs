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
test('a configured channel uses its trusted upstream and hands private product URLs to the signed-in app', async () => {
  const handler = createRenderer({
    apiOrigin: 'https://api.test',
    sites: [{ origin: 'https://trade.test', tenantId: 41, apiOrigin: 'https://trade-api.test' }],
    shell: '<html><head><title>Trade</title></head><body><app-root></app-root></body></html>',
    fetcher: async (url, { headers }) => {
      assert.equal(url.href, 'https://trade-api.test/api/user/v1/storefront/products/restricted');
      assert.deepEqual(headers, { Accept: 'application/json', 'Accept-Language': 'en', 'X-Tenant-ID': '41' });
      return new Response('Private product details', { status: 404 });
    },
  });
  const response = { writeHead(code) { this.code = code; }, end(body) { this.body = body; } };
  await handler({ url: '/product/restricted', method: 'GET', headers: { host: 'trade.test', authorization: 'private' } }, response);
  assert.equal(response.code, 200);
  assert.match(response.body, /noindex,follow/);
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
test('distinguishes missing public products from backend outages',async()=>{
  for (const [upstream,expected] of [[404,404],[500,503]]) {
    assert.equal((await render('a.test','/product/item',()=>new Response(null,{status:upstream}))).code,expected);
  }
});
