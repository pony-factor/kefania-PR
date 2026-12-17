import test from 'node:test';
import assert from 'node:assert/strict';
import { githubCliRequest, retryablePublicationError } from '../src/github.js';

test('classify transient failures without retrying validation, access, or rate limits', () => {
  for (const status of [408, 500, 502, 503]) assert(retryablePublicationError({ status }));
  for (const status of [400, 401, 403, 404, 422, 429]) assert(!retryablePublicationError({ status, retryable: true }));
  assert(retryablePublicationError({ retryable: true }));
  assert(!retryablePublicationError(new Error('unknown')));
});

test('REST fallback preserves the exact request and CLI token precedence', async () => {
  const oldFetch = globalThis.fetch;
  const saved = Object.fromEntries(['GH_TOKEN', 'GITHUB_TOKEN', 'KEFANIA_GH_COMMAND'].map(key => [key, process.env[key]]));
  const calls = [];
  try {
    process.env.GH_TOKEN = 'fixture-primary';
    process.env.GITHUB_TOKEN = 'fixture-secondary';
    process.env.KEFANIA_GH_COMMAND = 'kefania-missing-cli-fixture';
    globalThis.fetch = async (url, options) => {
      calls.push({ url, options });
      return { ok: true, json: async () => ({ number: 42 }) };
    };
    const endpoint = 'repos/example/project/pulls';
    const body = { title: 'Title', body: 'Reviewed body', head: 'feature', base: 'main' };
    await assert.rejects(githubCliRequest(endpoint, { method: 'POST', body }), /CLI is unavailable/);
    assert.equal(calls.length, 0, 'The transport must never replay a write itself');
    assert.equal((await githubCliRequest(endpoint, { method: 'POST', body, retry: true })).number, 42);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://api.github.com/' + endpoint);
    assert.equal(calls[0].options.headers.Authorization, 'Bearer fixture-primary');
    assert.deepEqual(JSON.parse(calls[0].options.body), body);
    assert.equal(calls[0].options.redirect, 'error');
    await githubCliRequest(endpoint);
    assert.equal(calls.length, 2, 'Safe read can recover using the same token');
    assert.equal(calls[1].options.method, 'GET');
  } finally {
    globalThis.fetch = oldFetch;
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
