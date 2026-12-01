'use strict';

const http = require('node:http');
const https = require('node:https');

const MARKER = '__qingshiExternalNetworkGuard';
let installed = false;

function blockedError(protocol, hostname) {
  const error = new Error(`External test network blocked: ${protocol}//${hostname}`);
  error.code = 'ERR_TEST_EXTERNAL_NETWORK';
  return error;
}

function loopback(hostname) {
  const normalized = hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  return normalized === 'localhost' || normalized.endsWith('.localhost') || normalized === '::1'
    || /^127(?:\.\d{1,3}){3}$/.test(normalized);
}

function external(protocol, hostname) {
  return (protocol === 'http:' || protocol === 'https:') && !loopback(hostname);
}

function fetchTarget(input) {
  try {
    const value = input && typeof input === 'object' && 'url' in input ? input.url : input;
    const url = value instanceof URL ? value : new URL(String(value));
    return { protocol: url.protocol, hostname: url.hostname };
  } catch {
    return undefined;
  }
}

async function followLoopbackRedirects(originalFetch, thisArg, args) {
  let request;
  try {
    request = new Request(...args);
  } catch {
    return Reflect.apply(originalFetch, thisArg, [args[0], { ...args[1], redirect: 'error' }]);
  }
  const transportInit = { dispatcher: args[1]?.dispatcher, redirect: 'manual' };
  for (let count = 0; count <= 20; count++) {
    const target = fetchTarget(request);
    if (target && external(target.protocol, target.hostname)) throw blockedError(target.protocol, target.hostname);
    const response = await Reflect.apply(originalFetch, thisArg, [new Request(request, { redirect: 'manual' }), transportInit]);
    const location = response.headers.get('location');
    if (![301, 302, 303, 307, 308].includes(response.status) || !location) return response;
    const next = new URL(location, response.url || request.url);
    if (external(next.protocol, next.hostname)) throw blockedError(next.protocol, next.hostname);
    const rewriteToGet = (response.status === 303 && request.method !== 'HEAD')
      || ((response.status === 301 || response.status === 302) && request.method === 'POST');
    if (rewriteToGet) {
      const headers = new Headers(request.headers);
      for (const name of ['content-encoding', 'content-language', 'content-length', 'content-location', 'content-type']) {
        headers.delete(name);
      }
      request = new Request(next, {
        method: 'GET', headers, signal: request.signal, credentials: request.credentials,
        cache: request.cache, mode: request.mode, redirect: request.redirect,
        referrer: request.referrer, referrerPolicy: request.referrerPolicy,
        integrity: request.integrity, keepalive: request.keepalive,
      });
    } else {
      if (request.method !== 'GET' && request.method !== 'HEAD') return response;
      request = new Request(next, request);
    }
  }
  throw new Error('Test fetch redirect limit exceeded');
}

function guardFetch(originalFetch) {
  if (typeof originalFetch !== 'function' || originalFetch[MARKER]) return originalFetch;
  function guardedFetch(...args) {
    const target = fetchTarget(args[0]);
    if (target && external(target.protocol, target.hostname)) {
      return Promise.reject(blockedError(target.protocol, target.hostname));
    }
    const redirect = args[1]?.redirect || args[0]?.redirect || 'follow';
    if (target && (target.protocol === 'http:' || target.protocol === 'https:') && redirect === 'follow') {
      return followLoopbackRedirects(originalFetch, this, args);
    }
    return Reflect.apply(originalFetch, this, args);
  }
  Object.defineProperty(guardedFetch, MARKER, { value: true });
  return guardedFetch;
}

function requestTarget(args, fallbackProtocol) {
  const [first, second] = args;
  let urlOptions = {};
  let options = second && typeof second === 'object' ? second : {};
  if (typeof first === 'string' || first instanceof URL) {
    const target = fetchTarget(first);
    if (!target) return undefined;
    urlOptions = { protocol: target.protocol, hostname: target.hostname };
  } else {
    options = first && typeof first === 'object' ? first : options;
  }
  const merged = { ...urlOptions, ...options };
  if (merged.socketPath) return undefined;
  const protocol = merged.protocol || fallbackProtocol;
  let hostname = String(merged.hostname || merged.host || 'localhost');
  if (hostname.startsWith('[')) hostname = hostname.slice(1, hostname.indexOf(']') + 1 || undefined);
  else if (!merged.hostname && /^[^:]+:\d+$/.test(hostname)) hostname = hostname.slice(0, hostname.lastIndexOf(':'));
  return { protocol, hostname };
}

function guardHttpModule(module, protocol) {
  for (const method of ['request', 'get']) {
    const original = module[method];
    module[method] = function guardedRequest(...args) {
      const target = requestTarget(args, protocol);
      if (target && external(target.protocol, target.hostname)) throw blockedError(target.protocol, target.hostname);
      return Reflect.apply(original, this, args);
    };
  }
}

function installExternalNetworkGuard() {
  if (installed) return;
  installed = true;
  if (typeof globalThis.fetch === 'function') globalThis.fetch = guardFetch(globalThis.fetch);
  guardHttpModule(http, 'http:');
  guardHttpModule(https, 'https:');
}

installExternalNetworkGuard();

// 在 TypeScript 测试模块加载前关闭 Node 专用能力，确保走 App 回退分支。
if (process.env.QINGSHI_DISABLE_NODE_ASYNC_CONTEXT === '1') process.getBuiltinModule = undefined;

module.exports = { MARKER, guardFetch, installExternalNetworkGuard };
