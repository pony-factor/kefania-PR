import assert from 'node:assert/strict';
import test from 'node:test';
import { readPonyCache } from '../src/pony-cache.js';
import { preparePonyReferenceReview } from '../src/pony-reference-review.js';

const pony = { packId: 'princewhateverer', slug: 'bad-taste' };
const candidate = {
  kind: 'reference-sheet',
  source: 'https://example.com/posts/1',
  image: 'https://example.com/images/1.png',
  evidence: 'Submitted caption; not independently verified.',
  artist: 'Artist',
  uploader: 'Uploader',
};

test('user references produce a review packet without modifying or verifying Bad Taste', async () => {
  const before = await readPonyCache(pony);
  assert.equal(before.record.status, 'draft');
  assert.deepEqual(before.record.artwork, []);
  assert.match(before.profile, /Request references/);
  const review = await preparePonyReferenceReview({ pony, references: [candidate] });
  assert.equal(review.expectedRevision, before.revision);
  assert.equal(review.status, 'awaiting-review');
  assert.deepEqual(review.candidates, [candidate]);
  assert.deepEqual(await readPonyCache(pony), before);
});

test('requires provenance and contextual pages for candidate images and screenshots', async () => {
  for (const item of [
    { ...candidate, source: 'http://example.com/1' },
    { ...candidate, source: 'https://user:password@example.com/1' },
    { ...candidate, source: candidate.image },
    { ...candidate, kind: 'screenshot' },
  ]) await assert.rejects(preparePonyReferenceReview({ pony, references: [item] }));
  const screenshot = { ...candidate, kind: 'screenshot', captureDate: '2026-12-17', permission: 'Artist permitted use.' };
  assert.deepEqual((await preparePonyReferenceReview({ pony, references: [screenshot] })).candidates, [screenshot]);
});

test('the actual MCP tools request references and prepare an unverified packet', async () => {
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
  const { StdioClientTransport } = await import('@modelcontextprotocol/sdk/client/stdio.js');
  const client = new Client({ name: 'reference-test', version: '1.0.0' });
  try {
    await client.connect(new StdioClientTransport({ command: process.execPath, args: ['src/index.js'], stderr: 'pipe' }));
    const get = await client.callTool({ name: 'pony_get_profile', arguments: { pony } });
    assert.equal(get.isError, undefined);
    const record = JSON.parse(get.content[0].text);
    assert.equal(record.referenceRequest.label, 'Request references');
    const proposal = await client.callTool({ name: 'pony_prepare_reference_review',
      arguments: { pony, references: [candidate] } });
    assert.equal(proposal.isError, undefined);
    const review = JSON.parse(proposal.content[0].text);
    assert.equal(review.expectedRevision, record.revision);
    assert.equal(review.status, 'awaiting-review');
    assert.deepEqual(review.candidates, [candidate]);
  } finally {
    await client.close();
  }
});
