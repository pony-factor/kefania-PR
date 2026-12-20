import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const archivePath = new URL("../docs/artwork-audit-pr-44.json", import.meta.url);
const hex = (value, length) => typeof value === "string" && new RegExp(`^[a-f0-9]{${length}}$`).test(value);
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function checkedUrl(value, source) {
  const url = new URL(value);
  return url.protocol === "https:" && !url.username && !url.password &&
    (source ? [...url.searchParams.keys()].every(key => key === "q" || key === "variant") :
      !url.search && !url.hash);
}

export function validateArchive(archive) {
  if (archive.schemaVersion !== 1 || !hex(archive.commit, 40) ||
      !hex(archive.sourceParent, 40) || typeof archive.policy !== "string" ||
      !Array.isArray(archive.records) || archive.records.length !== 88) {
    throw new Error("Invalid PR #44 archive header or record count");
  }
  const paths = new Set();
  let overlaps = 0;
  for (const [index, record] of archive.records.entries()) {
    const meta = record?.metadata;
    const validMetadata = meta?.version === 1 && hex(meta.key, 64) &&
      typeof meta.packId === "string" && slugPattern.test(meta.packId) &&
      typeof meta.slug === "string" && slugPattern.test(meta.slug) &&
      typeof meta.alt === "string" && typeof meta.credit === "string";
    let validUrls = false;
    try {
      validUrls = typeof meta.url === "string" && checkedUrl(meta.url, false) &&
        typeof meta.source === "string" && checkedUrl(meta.source, true);
    } catch {
      // Report archive position only, without logging URL data.
    }
    if (!validMetadata || !validUrls || !hex(record.diffAnchor, 64) ||
        record.originalPath !== `artwork-cache/${meta.packId}/${meta.slug}/${meta.key}.json` ||
        paths.has(record.originalPath) || typeof record.existsAtBase !== "boolean" ||
        record.displayEligible !== false) {
      throw new Error(`Invalid or duplicate PR #44 artwork record at index ${index}`);
    }
    paths.add(record.originalPath);
    overlaps += Number(record.existsAtBase);
  }
  if (overlaps !== 4) throw new Error("Expected four pre-existing artwork paths");
  return archive;
}

export function readArchive() {
  return validateArchive(JSON.parse(readFileSync(archivePath, "utf8")));
}

export function findArtwork(archive, packId, slug) {
  return archive.records.filter(({ metadata }) => metadata.packId === packId && metadata.slug === slug);
}

function run(args) {
  const archive = readArchive();
  if (args.length === 0) {
    console.log("PR #44 archive: 88 records, 4 pre-existing paths, 0 eligible for display.");
  } else if (args.length === 2 && args.every(arg => slugPattern.test(arg))) {
    const records = findArtwork(archive, ...args);
    console.log(JSON.stringify(records.map(({ originalPath, diffAnchor, existsAtBase, displayEligible }) =>
      ({ originalPath, diffAnchor, existsAtBase, displayEligible })), null, 2));
  } else {
    throw new Error("Usage: node scripts/artwork-audit-pr-44.js [packId slug]");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    run(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
