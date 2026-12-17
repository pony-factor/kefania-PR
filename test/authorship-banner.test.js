import assert from 'node:assert/strict';
import test from 'node:test';
import { createActions, withAuthorshipBanner } from '../src/pull-requests.js';

const url = 'https://example.com/assets/banner(pony).png';

test('the hover text identifies the kind of AI-authored text, not the code', () => {
  const pr = withAuthorshipBanner('Summary', 'pull-request', url);
  const issue = withAuthorshipBanner('Details', 'issue', url);
  assert.equal(pr, 'Summary\n\n![AI authorship disclosure](<https://example.com/assets/banner(pony).png> "The pull request description above was written by AI.")');
  assert.equal(issue, 'Details\n\n![AI authorship disclosure](<https://example.com/assets/banner(pony).png> "The issue above was written by AI.")');
  assert.equal(withAuthorshipBanner('  unchanged \n', 'issue', ''), '  unchanged \n');
  for (const bad of ['javascript:alert(1)', 'http://example.com/a.png',
    'https://user:pass@example.com/a.png', 'https://example.com/<bad>']) {
    assert.throws(() => withAuthorshipBanner('Details', 'issue', bad), /public HTTPS image/);
  }
});

test('only the final issue body contains the optional image and invalid config makes no write', async () => {
  const prior = process.env.CODEX_BANNER_URL;
  const calls = [];
  const actions = createActions({ request: async (endpoint, opts) => {
    calls.push({ endpoint, opts });
    return { number: 8, html_url: 'https://example.com/issues/8' };
  } });
  const input = { owner: 'pony', repo: 'catalog', title: 'Issue', prompt: 'Original prompt', body: 'Final issue' };
  try {
    process.env.CODEX_BANNER_URL = url;
    assert.equal((await actions.issue(input)).finalized, true);
    assert.equal(calls[0].opts.body.body, '## AI Prompt\n\nOriginal prompt');
    assert.equal(calls[1].opts.body.body, withAuthorshipBanner('Final issue', 'issue', url));
    process.env.CODEX_BANNER_URL = 'http://example.com/';
    await assert.rejects(actions.issue(input), /public HTTPS image/);
    assert.equal(calls.length, 2);
  } finally {
    if (prior === undefined) delete process.env.CODEX_BANNER_URL;
    else process.env.CODEX_BANNER_URL = prior;
  }
});
