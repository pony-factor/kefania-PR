import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { githubRequest, githubCliRequest, retryablePublicationError } from './github.js';
import { loadPreferences, writingInstructions } from './preferences.js';
import { inspectPublishedMerge, formatRegressionReview } from './regression-review.js';
import { secretPath } from './safe-paths.js';
import { registerPublishedStack } from './stack-registration.js';

export const FOOTER = '';
export const rules = async () => (await readFile(new URL('../PULL_REQUEST.md', import.meta.url), 'utf8')) + '\n\n' + writingInstructions(await loadPreferences());
export const initialPromptBody = prompt => `## AI Prompt\n\n${prompt}`;

// Publication owns the optional banner, not the AI-generated draft. The
// hover text makes no claim about commits, changes, or later human edits.
export function withAuthorshipBanner(body, kind, bannerUrl = process.env.CODEX_BANNER_URL) {
  if (!bannerUrl) return body;
  const message = kind === 'issue'
    ? 'The issue above was written by AI.'
    : 'The pull request description above was written by AI.';
  let url;
  try { url = new URL(bannerUrl); }
  catch { throw new Error('CODEX_BANNER_URL must be a public HTTPS image URL.'); }
  if (url.protocol !== 'https:' || url.username || url.password
      || /[\s<>]/u.test(bannerUrl)) {
    throw new Error('CODEX_BANNER_URL must be a public HTTPS image URL.');
  }
  const image = '![AI authorship disclosure](<' + url.href + '> "' + message + '")';
  return [body.trimEnd(), image].filter(Boolean).join('\n\n');
}

function repository({ owner, repo }, allowedRepositories) {
  const name = `${owner}/${repo}`;
  if (allowedRepositories.length && !allowedRepositories.some(value => value.toLowerCase() === name.toLowerCase())) {
    throw new Error('This repository is not in KEFANIA_ALLOWED_REPOSITORIES.');
  }
  return `repos/${owner}/${repo}`;
}

export { secretPath } from './safe-paths.js';
export function descriptionBody(body) {
  const text = body.trim();
  if (!text) throw new Error('Write a substantive PR description before publishing.');
  return text;
}

function sourceComment(source) {
  const id = createHash('sha256').update(`${source.kind}:${source.uuid}`).digest('hex');
  const marker = `<!-- kefania-source:${id} -->`;
  const links = source.kind === 'codex'
    ? [
        `[Open in Codex app](codex://threads/${source.uuid})`,
        `[Open in VS Code](${source.url})`,
      ]
    : [`[Open in ChatGPT](${source.url})`];
  // A public snapshot requires a separately supplied, explicitly shared URL.
  if (source.sharedUrl) links.push(`[View shared conversation](${source.sharedUrl})`);
  return {
    marker,
    body: `${marker}\nSource conversation: ${source.kind}\n\nUUID: ${source.uuid}\n\n${links.map(link => '- ' + link).join('\n')}${source.intentSummary ? `\n\n${source.intentSummary}` : ''}`,
  };
}

export function createActions({ request = githubRequest,
  upstreamRequest = request === githubRequest ? githubCliRequest : request, allowedRepositories = [] } = {}) {
  // A fork's GitHub user may publish to an upstream without installing codex-pony.
  // The default local transport uses gh only for explicitly selected fork PRs.
  // Hosted deployments use the explicitly injected App transport throughout.
  const selection = args => {
    const root = repository(args, allowedRepositories);
    const target = args.owner + '/' + args.repo;
    const source = args.headRepository || target;
    if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(source)) {
      throw new Error('headRepository must be an owner/repo name.');
    }
    const cross = source.toLowerCase() !== target.toLowerCase();
    return { root, target, source, cross,
      qualifiedHead: source.split('/')[0] + ':' + args.head,
      api: cross ? upstreamRequest : request };
  };
  const verifyFork = async scope => {
    if (!scope.cross) return;
    const fork = await scope.api('repos/' + scope.source);
    if (!fork.fork || fork.full_name?.toLowerCase() !== scope.source.toLowerCase()
        || (fork.parent?.full_name?.toLowerCase() !== scope.target.toLowerCase()
            && fork.source?.full_name?.toLowerCase() !== scope.target.toLowerCase())) {
      throw new Error('headRepository must be a fork of the selected upstream repository.');
    }
  };
  const comparisonPath = (scope, args, forkHeadSha) => scope.root + '/compare/'
    + encodeURIComponent(scope.cross ? args.owner + ':' + args.base : args.base)
    + '...' + encodeURIComponent(scope.cross ? scope.source.split('/')[0] + ':' + (forkHeadSha ?? args.head) : args.head);
  const readHead = (scope, args) => scope.api('repos/' + scope.source + '/commits/' + encodeURIComponent(args.head));
  // Serializing writes for a head/base avoids duplicates when local clients race.
  const locks = new Map();
  const serial = async (key, operation) => {
    const previous = locks.get(key) || Promise.resolve();
    const current = previous.catch(() => {}).then(operation);
    locks.set(key, current);
    try { return await current; }
    finally { if (locks.get(key) === current) locks.delete(key); }
  };
  // New PR is a branch-level action: do not produce a second open PR for a
  // different base (including when the head belongs to a fork).
  const matchesHead = (scope, pr) => pr.head?.label?.toLowerCase() === scope.qualifiedHead.toLowerCase()
    && (!scope.cross || pr.head.repo?.full_name?.toLowerCase() === scope.source.toLowerCase());
  const openPr = async scope => {
    const query = new URLSearchParams({ state: 'open', head: scope.qualifiedHead, per_page: '100' });
    const pulls = await scope.api(scope.root + '/pulls?' + query);
    return pulls.find(pr => matchesHead(scope, pr));
  };
  // A squash merge leaves the old PR commits outside the base history. A
  // reused branch name or fork point is therefore evidence to investigate,
  // not by itself a reason to reject newly published work.
  const closedStartingBasePrs = async (scope, startingBaseSha) => {
    const historical = [];
    for (let page = 1; ; page++) {
      const query = new URLSearchParams({ state: 'closed', head: scope.qualifiedHead,
        per_page: '100', page: String(page) });
      const pulls = await scope.api(scope.root + '/pulls?' + query);
      for (const pr of pulls.filter(item => matchesHead(scope, item))) {
        const commits = [];
        for (let commitPage = 1; ; commitPage++) {
          if (commitPage > 100) throw new Error('Cannot verify the complete commit history for PR #' + pr.number + '.');
          const pageCommits = await scope.api(scope.root + '/pulls/' + pr.number
            + '/commits?per_page=100&page=' + commitPage);
          if (!Array.isArray(pageCommits) || (!pageCommits.length && commitPage === 1)) {
            throw new Error('Cannot verify the commit history for PR #' + pr.number + '.');
          }
          commits.push(...pageCommits);
          if (pageCommits.length < 100) break;
        }
        const originalParent = commits[0]?.parents?.[0]?.sha;
        if (!originalParent) throw new Error('Cannot verify the starting base for PR #' + pr.number + '.');
        if (originalParent === startingBaseSha) historical.push({ pr, commits });
      }
      if (pulls.length < 100) return historical;
    }
  };
  const allComparedCommits = async (scope, comparison, path) => {
    const total = comparison.total_commits;
    const commits = comparison.commits;
    if (!Number.isSafeInteger(total) || total < 1 || !Array.isArray(commits) || !commits.length
        || commits.length > total) throw new Error('Cannot verify the published branch commits.');
    const full = [...commits];
    // Context and creation both request 100 commits on the first comparison
    // page. Do not accept a partial comparison as evidence of new work.
    for (let page = 2; full.length < total; page++) {
      if (page > 100) throw new Error('Cannot verify all published branch commits.');
      const next = await scope.api(path + '?per_page=100&page=' + page);
      if (!Array.isArray(next.commits) || !next.commits.length) {
        throw new Error('Cannot verify all published branch commits.');
      }
      full.push(...next.commits);
      if (full.length > total) throw new Error('Inconsistent published branch commit count.');
    }
    if (new Set(full.map(commit => commit.sha)).size !== total
        || full.some(commit => !/^[a-f0-9]{40}$/i.test(commit.sha || ''))) {
      throw new Error('Cannot verify all published branch commits.');
    }
    return full;
  };
  const newPrEligibility = async (scope, comparison, existing, path) => {
    const startingBaseSha = comparison.merge_base_commit?.sha;
    if (!startingBaseSha) throw new Error('GitHub did not return the branch starting base; PR eligibility cannot be verified.');
    if (existing) return { allowed: false, reason: 'open-pr', startingBaseSha,
      pullRequest: summary(existing, scope) };
    if (!comparison.ahead_by || !comparison.files?.length) {
      return { allowed: false, reason: 'no-commits', startingBaseSha };
    }
    const historical = await closedStartingBasePrs(scope, startingBaseSha);
    if (!historical.length) return { allowed: true, reason: 'new-starting-base', startingBaseSha };
    const published = await allComparedCommits(scope, comparison, path);
    const previouslySubmitted = new Set(historical.flatMap(({ commits }) => commits.map(commit => commit.sha)));
    if (published.some(commit => !previouslySubmitted.has(commit.sha))) {
      return { allowed: true, reason: 'new-commits', startingBaseSha };
    }
    return { allowed: false, reason: 'same-starting-base', startingBaseSha,
      pullRequest: summary(historical[0].pr, scope) };
  };
  const recordSource = async (root, pr, source, api = request) => {
    const comment = sourceComment(source);
    for (let page = 1; ; page++) {
      const comments = await api(`${root}/issues/${pr.number}/comments?per_page=100&page=${page}`);
      const existing = comments.find(item => item.body?.startsWith(comment.marker));
      if (existing) {
        if (existing.body === comment.body || !Number.isSafeInteger(existing.id)) {
          return { recorded: true, url: existing.html_url, existing: true };
        }
        // Upgrade an earlier plain-text comment or attach a newly shared URL;
        // keep the same provenance marker and never post a duplicate.
        const updated = await api(`${root}/issues/comments/${existing.id}`, {
          method: 'PATCH', body: { body: comment.body }
        });
        return { recorded: true, url: updated.html_url, existing: true, updated: true };
      }
      if (comments.length < 100) break;
    }
    const created = await api(`${root}/issues/${pr.number}/comments`, { method: 'POST', body: { body: comment.body } });
    return { recorded: true, url: created.html_url, existing: false };
  };
  const regressionReview = async (scope, pr, comparison, headSha = comparison.head_commit?.sha) => {
    const baseSha = comparison.base_commit?.sha;
    const mergeBaseSha = comparison.merge_base_commit?.sha;
    if (!headSha || !baseSha || !mergeBaseSha) return { status: 'unavailable', reason: 'Missing comparison SHAs.' };
    if (baseSha === mergeBaseSha) return { status: 'clear' };
    const marker = '<!-- kefania-regression-review:' + headSha + ':' + baseSha + ' -->';
    const review = await inspectPublishedMerge({ request: scope.api, root: scope.root,
      pr, headSha, baseSha, mergeBaseSha });
    if (review.status === 'clear') return { status: 'clear' };
    try {
      for (let page = 1; ; page++) {
        const comments = await scope.api(scope.root + '/issues/' + pr.number + '/comments?per_page=100&page=' + page);
        const existing = comments.find(item => item.body?.startsWith(marker));
        if (existing) return { status: review.status, existing: true, url: existing.html_url };
        if (comments.length < 100) break;
      }
      const body = formatRegressionReview(review, { headSha, baseSha, mergeBaseSha, root: scope.root, marker });
      const comment = await scope.api(scope.root + '/issues/' + pr.number + '/comments',
        { method: 'POST', body: { body } });
      return { status: review.status, existing: false, url: comment.html_url };
    } catch {
      return { status: review.status, commented: false,
        reason: 'PR exists, but the regression-review comment could not be published.' };
    }
  };

  const provenance = async (root, pr, source, api = request) => {
    if (!source) return { recorded: false, reason: 'No originating conversation supplied.' };
    try { return await recordSource(root, pr, source, api); }
    catch { return { recorded: false, reason: 'PR exists, but source recording failed. Retry github_comment_pull_request_source, not PR creation.' }; }
  };
  const summary = (pr, scope) => ({ number: pr.number, url: pr.html_url, head: pr.head.ref,
    base: pr.base.ref, ...(scope.cross ? { repository: scope.target, headRepository: scope.source } : {}) });
  const stackResult = async (scope, pr) => {
    try {
      return await registerPublishedStack({ api: scope.api, root: scope.root,
        repository: scope.target, published: pr });
    } catch (error) {
      // The PR exists even if its optional native-stack link failed. Never
      // repeat PR creation or silently claim a successful registration.
      return { status: 'failed', reason: 'PR published; stack registration needs a separate retry: ' + error.message };
    }
  };
  const finalize = async (root, pr, body, api = request) => {
    try {
      await api(`${root}/pulls/${pr.number}`, { method: 'PATCH', body: { body } });
      return { finalized: true };
    } catch {
      return { finalized: false, reason: 'PR exists, but final-description update failed. Edit this PR; do not create another.' };
    }
  };
  return {
    async context(args) {
      const scope = selection(args);
      if (!scope.cross && args.head === args.base) throw new Error('Choose a head branch other than the base.');
      await verifyFork(scope);
      const head = await readHead(scope, args);
      // GitHub Compare omits head_commit. Compare the published fork SHA so
      // the diff and every page of commits refer to the same head.
      const path = comparisonPath(scope, args, scope.cross ? head.sha : undefined);
      const comparison = await scope.api(path + '?per_page=100');
      const existing = await openPr(scope);
      const newPullRequest = await newPrEligibility(scope, comparison, existing, path);
      if (scope.cross && (await readHead(scope, args)).sha !== head.sha) {
        throw new Error('The fork head changed during comparison. Read the comparison again.');
      }
      const files = (comparison.files || []).map(file => secretPath(file.filename) || secretPath(file.previous_filename || '')
        ? { filename: file.filename, omitted: 'Secret-bearing path; contents withheld.' }
        : { filename: file.filename, status: file.status, additions: file.additions, deletions: file.deletions,
            patch: file.patch?.slice(0, 30000), patchTruncated: (file.patch?.length || 0) > 30000,
            patchUnavailable: !file.patch });
      return {
        repository: scope.target, ...(scope.cross ? { headRepository: scope.source } : {}),
        head: args.head, base: args.base, headSha: head.sha,
        ...(existing ? { existingPullRequest: summary(existing, scope) } : {}),
        newPullRequest,
        baseSha: comparison.base_commit?.sha, aheadBy: comparison.ahead_by, behindBy: comparison.behind_by,
        files, incomplete: (comparison.files?.length || 0) >= 300 || files.some(file => file.omitted || file.patchTruncated || file.patchUnavailable),
        commitsTruncated: comparison.total_commits > (comparison.commits?.length || 0),
        instructions: await rules(),
      };
    },
    async create(args) {
      const scope = selection(args);
      if (!scope.cross && args.head === args.base) throw new Error('Choose a head branch other than the base.');
      return serial(scope.root + ':' + scope.source + ':' + args.head, async () => {
        await verifyFork(scope);
        let pr = await openPr(scope);
        if (pr) {
          const existingBase = pr.base?.ref || args.base;
          let review;
          try {
            const forkHeadSha = scope.cross ? pr.head?.sha : undefined;
            const current = await scope.api(comparisonPath(scope, { ...args, base: existingBase }, forkHeadSha));
            review = await regressionReview(scope, pr, current, forkHeadSha);
          } catch {
            // A supplementary review must never break source recording for an
            // already-open PR, even when GitHub comparison data is unavailable.
            review = { status: 'unavailable', reason: 'The current comparison could not be reviewed.' };
          }
          return { ...summary(pr, scope), existing: true,
            review, source: await provenance(scope.root, pr, args.source, scope.api),
            stack: await stackResult(scope, pr) };
        }
        const forkHeadSha = scope.cross ? args.expectedHeadSha : undefined;
        const path = comparisonPath(scope, args, forkHeadSha);
        const comparison = await scope.api(path + '?per_page=100');
        const eligibility = await newPrEligibility(scope, comparison, undefined, path);
        if (!eligibility.allowed) {
          if (eligibility.reason === 'same-starting-base') {
            throw new Error('PR #' + eligibility.pullRequest.number
              + ' already contains all commits on this branch. Push new changes before opening another PR.');
          }
          throw new Error('The published head has no committed changes ahead of the base.');
        }
        const currentSha = (await readHead(scope, args)).sha;
        if (currentSha !== args.expectedHeadSha) {
          throw new Error('The head changed since drafting. Read the comparison again before publishing.');
        }
        const finalBody = withAuthorshipBanner(descriptionBody(args.body), 'pull-request');
        const payload = { title: args.title, body: args.prompt === undefined ? finalBody : initialPromptBody(args.prompt),
          head: scope.cross ? scope.qualifiedHead : args.head, base: args.base,
          draft: args.draft ?? false, maintainer_can_modify: args.maintainerCanModify ?? true,
          ...(scope.cross ? { head_repo: scope.source.split('/')[1] } : {}) };
        const recoverExisting = async existing => ({ ...summary(existing, scope), existing: true,
          source: await provenance(scope.root, existing, args.source, scope.api),
          stack: await stackResult(scope, existing) });
        const confirmAbsent = async failure => {
          try { return await openPr(scope); }
          catch {
            // A failed lookup is not evidence of absence. Preserve the
            // original diagnostic and leave the saved draft available.
            throw new Error(failure.message + ' Could not verify whether a PR already exists; automatic retry stopped.', { cause: failure });
          }
        };
        const publish = retry => scope.api(scope.root + '/pulls',
          { method: 'POST', body: payload, ...(retry ? { retry: true } : {}) });
        try { pr = await publish(false); }
        catch (error) {
          const existing = await confirmAbsent(error);
          if (existing) return recoverExisting(existing);
          if (!retryablePublicationError(error)) throw error;
          // Revalidate the reviewed branch and its eligibility before the
          // single retry. A changed head or base requires a new review.
          let unchanged;
          try {
            await verifyFork(scope);
            const current = await scope.api(path + '?per_page=100');
            const eligible = await newPrEligibility(scope, current, undefined, path);
            unchanged = eligible.allowed && current.base_commit?.sha === comparison.base_commit?.sha &&
              (await readHead(scope, args)).sha === args.expectedHeadSha;
          } catch (verificationError) {
            throw new Error(error.message + ' Could not revalidate the reviewed comparison: ' + verificationError.message,
              { cause: error });
          }
          if (!unchanged) {
            throw new Error(error.message + ' The reviewed branch comparison changed; automatic retry stopped.');
          }
          const raced = await confirmAbsent(error);
          if (raced) return recoverExisting(raced);
          try { pr = await publish(true); }
          catch (retryError) {
            const recovered = await confirmAbsent(retryError);
            if (recovered) return recoverExisting(recovered);
            // Do not allow an outer access-fallback handler to start a third
            // publication attempt under a different identity.
            throw new Error(error.message + ' Automatic retry failed: ' + retryError.message, { cause: retryError });
          }
        }
        const description = args.prompt === undefined ? { finalized: true }
          : await finalize(scope.root, pr, finalBody, scope.api);
        return { ...summary(pr, scope), existing: false, description,
          review: await regressionReview(scope, pr, comparison, forkHeadSha),
          source: await provenance(scope.root, pr, args.source, scope.api),
          stack: await stackResult(scope, pr) };
      });
    },
    async stack(args) {
      const scope = selection(args);
      if (scope.cross) throw new Error('GitHub-native stacks do not support cross-fork pull requests.');
      if (!Number.isSafeInteger(args.number) || args.number < 1) {
        throw new Error('Specify the published PR number to register.');
      }
      return serial(scope.root + ':stack:' + args.number, async () => {
        const published = await scope.api(scope.root + '/pulls/' + args.number);
        if (published?.number !== args.number) throw new Error('GitHub returned a different PR.');
        return { number: args.number, ...await stackResult(scope, published) };
      });
    },
    async comment(args) {
      const scope = selection(args);
      return serial(scope.root + ':' + scope.source + ':' + args.head, async () => {
        await verifyFork(scope);
        const pr = await openPr(scope);
        if (!pr) throw new Error('No open pull request found for this head and base.');
        return { ...summary(pr, scope), source: await recordSource(scope.root, pr, args.source, scope.api) };
      });
    },
    async status() {
      const identity = request.status ? await request.status() : { githubLogin: (await request('user')).login };
      return { ready: true, ...identity, allowedRepositories, writes: ['create pull request', 'register native pull request stack', 'create upstream pull request from fork', 'add source comment', 'create issue'] };
    },
    async issue(args) {
      const root = repository(args, allowedRepositories);
      const finalBody = withAuthorshipBanner(args.body, 'issue');
      const issue = await request(`${root}/issues`, { method: 'POST', body: {
        title: args.title, body: initialPromptBody(args.prompt), labels: args.labels || [], assignees: args.assignees || [],
      } });
      try {
        await request(`${root}/issues/${issue.number}`, { method: 'PATCH', body: { body: finalBody } });
        return { number: issue.number, url: issue.html_url, finalized: true };
      } catch {
        return { number: issue.number, url: issue.html_url, finalized: false,
          reason: 'Issue exists, but final-description update failed. Edit this issue; do not create another.' };
      }
    },
  };
}
