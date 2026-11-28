import assert from 'node:assert/strict';
import dns from 'node:dns';
import http from 'node:http';
import { createRequire } from 'node:module';
import test from 'node:test';

const { guardFetch } = createRequire(import.meta.url)('./helpers/externalNetworkGuard.cjs') as {
  guardFetch: (originalFetch: typeof fetch) => typeof fetch;
};
const guardedFetch = globalThis.fetch as typeof fetch & { __qingshiExternalNetworkGuard?: boolean };
const externalAddress = 'https://s10-external.invalid/';

test('Node test entry rejects fetch and http requests before DNS or transport', async () => {
  assert.equal(guardedFetch.__qingshiExternalNetworkGuard, true, 'test entry must install the guard before this probe');
  const originalLookup = dns.lookup;
  let lookups = 0;
  dns.lookup = ((...args: Parameters<typeof dns.lookup>) => {
    lookups++;
    return originalLookup(...args);
  }) as typeof dns.lookup;
  try {
    await assert.rejects(guardedFetch(externalAddress), { code: 'ERR_TEST_EXTERNAL_NETWORK' });
    assert.throws(() => http.get(externalAddress), { code: 'ERR_TEST_EXTERNAL_NETWORK' });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(lookups, 0);
  } finally {
    dns.lookup = originalLookup;
  }
});

test('Node checks the merged URL/options target before invoking the transport', () => {
  let connections = 0;
  const createConnection = () => { connections++; throw new Error('original transport must not be reached'); };
  assert.throws(() => http.get('http://127.0.0.1/', {
    hostname: 's10-external.invalid', createConnection,
  }), { code: 'ERR_TEST_EXTERNAL_NETWORK' });
  assert.throws(() => http.get({ host: '127.0.0.1', hostname: 's10-external.invalid', createConnection }),
    { code: 'ERR_TEST_EXTERNAL_NETWORK' });
  assert.equal(connections, 0);
});

test('fetch redirect checks every target and never sends an external redirect to the original transport', async () => {
  const calls: string[] = [];
  const transport = guardFetch(async input => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    calls.push(url);
    if (url.endsWith('/redirect-chain')) return new Response(null, { status: 302, headers: { location: '/external-redirect' } });
    if (url.endsWith('/external-redirect')) return new Response(null, { status: 302, headers: { location: externalAddress } });
    if (url.endsWith('/loopback-redirect')) return new Response(null, { status: 302, headers: { location: '/final' } });
    return new Response(null, { status: 204 });
  });
  const externalStart = 'http://127.0.0.1/external-redirect';
  await assert.rejects(transport(externalStart), { code: 'ERR_TEST_EXTERNAL_NETWORK' });
  assert.deepEqual(calls, [externalStart]);

  calls.length = 0;
  const chainStart = 'http://127.0.0.1/redirect-chain';
  await assert.rejects(transport(chainStart), { code: 'ERR_TEST_EXTERNAL_NETWORK' });
  assert.deepEqual(calls, [chainStart, externalStart]);

  calls.length = 0;
  const response = await transport('http://127.0.0.1/loopback-redirect');
  assert.equal(response.status, 204);
  assert.deepEqual(calls, ['http://127.0.0.1/loopback-redirect', 'http://127.0.0.1/final']);
});

test('fetch forwards an injected dispatcher and rewrites POST to GET after 303', async () => {
  type DispatcherInit = RequestInit & { dispatcher?: unknown };
  const dispatcher = { name: 'injected-dispatcher' };
  const calls: { method: string; url: string; dispatcher?: unknown; contentType: string | null }[] = [];
  const transport = guardFetch(async (input, init) => {
    const request = input as Request;
    calls.push({
      method: request.method, url: request.url, contentType: request.headers.get('content-type'),
      dispatcher: (init as DispatcherInit | undefined)?.dispatcher,
    });
    if (calls.length === 1) return new Response(null, { status: 303, headers: { location: '/after-post' } });
    return new Response(null, { status: 204 });
  });
  const init: DispatcherInit = {
    method: 'POST', body: 'fixture', headers: { 'content-type': 'text/plain' }, dispatcher,
  };
  const response = await transport('http://127.0.0.1/post', init);
  assert.equal(response.status, 204);
  assert.deepEqual(calls, [
    { method: 'POST', url: 'http://127.0.0.1/post', dispatcher, contentType: 'text/plain' },
    { method: 'GET', url: 'http://127.0.0.1/after-post', dispatcher, contentType: null },
  ]);
});

test('the guard preserves real loopback fetch and http get', async () => {
  const postMethods: string[] = [];
  const server = http.createServer((request, response) => {
    if (request.url === '/post-redirect') {
      postMethods.push(`${request.method} ${request.url}`);
      request.resume();
      request.on('end', () => {
        response.writeHead(303, { location: '/post-final' });
        response.end();
      });
      return;
    }
    if (request.url === '/post-final') postMethods.push(`${request.method} ${request.url}`);
    if (request.url === '/external-redirect') {
      response.writeHead(302, { location: externalAddress });
    } else if (request.url === '/loopback-redirect') {
      response.writeHead(302, { location: '/guard-smoke' });
    } else {
      response.writeHead(204);
    }
    response.end();
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const base = `http://127.0.0.1:${address.port}`;
    const response = await guardedFetch(`${base}/guard-smoke`);
    assert.equal(response.status, 204);
    assert.equal((await guardedFetch(`${base}/loopback-redirect`)).status, 204);
    await assert.rejects(guardedFetch(`${base}/external-redirect`), { code: 'ERR_TEST_EXTERNAL_NETWORK' });
    const postResponse = await guardedFetch(`${base}/post-redirect`, { method: 'POST', body: 'fixture' });
    assert.equal(postResponse.status, 204);
    assert.deepEqual(postMethods, ['POST /post-redirect', 'GET /post-final']);
    const status = await new Promise<number | undefined>((resolve, reject) => {
      http.get(`${base}/guard-smoke`, incoming => { incoming.resume(); resolve(incoming.statusCode); }).on('error', reject);
    });
    assert.equal(status, 204);
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
