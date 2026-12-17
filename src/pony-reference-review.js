import { ponyCacheKey, readPonyCache } from './pony-cache.js';

export const referenceRequest = Object.freeze({
  label: 'Request references',
  message: 'Could you share an original post or reference sheet that names or clearly identifies this pony? If you have an image, include its source page, artist and uploader (if different), alt text, and what links it to this pony. For a screenshot, include the original page, capture date, and reuse permission.',
});

const isPublicHttps = value => {
  if (typeof value !== 'string' || value.length > 2000 || /\s/u.test(value)) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password;
  } catch { return false; }
};

export async function preparePonyReferenceReview({ pony, references }, options) {
  const [packId, slug] = ponyCacheKey(pony).split('/');
  if (!Array.isArray(references) || references.length < 1 || references.length > 12) {
    throw new Error('Submit between 1 and 12 candidate references.');
  }
  for (const item of references) {
    if (!item || !isPublicHttps(item.source) || (item.image !== undefined && !isPublicHttps(item.image))) {
      throw new Error('Each candidate needs its own HTTPS source page. Optional images also need HTTPS URLs.');
    }
    if (item.image && new URL(item.source).href === new URL(item.image).href) {
      throw new Error('Use a contextual source page distinct from the image URL.');
    }
    if (item.kind === 'screenshot' && (!item.captureDate || !item.permission?.trim())) {
      throw new Error('For a screenshot, supply the capture date and reuse permission.');
    }
  }
  const current = await readPonyCache(pony, options);
  return {
    pony: { packId, slug },
    status: 'awaiting-review',
    expectedRevision: current.revision ?? null,
    candidates: references,
    nextStep: 'Verify the identity, source page, artist versus uploader, and reuse permission before proposing changes. Do not download or save candidates automatically. If the user explicitly approves a verified proposal, use pony_curate_profile with this revision. Keep unverified profiles as drafts.',
  };
}
