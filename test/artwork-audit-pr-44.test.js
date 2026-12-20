import assert from "node:assert/strict";
import test from "node:test";
import { findArtwork, readArchive, validateArchive } from "../scripts/artwork-audit-pr-44.js";

test("validates the complete historical artwork inventory", () => {
  const archive = readArchive();
  assert.equal(archive.records.length, 88);
  assert.equal(archive.records.filter(record => record.existsAtBase).length, 4);
  assert(archive.records.every(record => !record.displayEligible));
});

test("looks up original records only for the selected pack and slug", () => {
  const archive = readArchive();
  const matches = findArtwork(archive, "g4-mares", "lily-lace");
  assert(matches.some(record => record.existsAtBase));
  assert(matches.every(record => record.originalPath.startsWith("artwork-cache/g4-mares/lily-lace/")));
  assert.deepEqual(findArtwork(archive, "g4-stallions", "lily-lace"), []);
});

test("rejects duplicate paths, unverified promotion, and invalid metadata without exposing URLs", () => {
  const corruptions = [
    records => { records[1] = records[0]; },
    records => { records[0].displayEligible = true; },
    records => { records[0].metadata.url += "?token=synthetic"; },
    records => { records[0].metadata.source = "http://example.com/post"; },
    records => { records[0].metadata.credit = null; },
    records => { records[0].metadata.alt = 1; },
  ];
  for (const corrupt of corruptions) {
    const archive = readArchive();
    corrupt(archive.records);
    assert.throws(() => validateArchive(archive), /^Error: Invalid or duplicate PR #44 artwork record at index [01]$/);
  }
});
