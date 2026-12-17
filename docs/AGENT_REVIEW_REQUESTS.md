# Requesting a Codex Pony review

Research date: December 17, 2026. This records the platform check for [issue #16](https://github.com/pony-factor/kefania-PR/issues/16). It does not change the production App or its permissions.

## What GitHub currently documents

- [Agent Apps](https://docs.github.com/en/copilot/concepts/agent-capabilities/about-agents/agent-apps) are in public preview. Their documented entry points are issue assignment, an agent mention in a PR comment, and the Agents UI. A PR mention starts an agent task; it is not a request in the native Reviewers picker.
- The [developer announcement](https://github.blog/changelog/2026-06-02-extend-github-with-agent-apps/) describes a partner rollout and waitlist. The [current use guide](https://docs.github.com/en/copilot/how-tos/use-copilot-agents/cloud-agent/use-agent-apps) still describes partner-built apps enabled by an administrator. We found no documented self-service conversion of the existing Codex Pony App, nor a documented promise that a converted App is requestable in the reviewer picker. Treat both as unverified, not as conclusively impossible.
- [Requesting reviewers](https://docs.github.com/en/rest/pulls/review-requests) and [creating a formal review](https://docs.github.com/en/rest/pulls/reviews#create-a-review-for-a-pull-request) are separate APIs. The second accepts a GitHub App installation token with Pull requests: write; authentication as the submitting App is not evidence that it can appear in the first operation.

## Smallest fallback to build

Offer an explicit **Request Codex Pony review** action in the first-party PR client, not a fake native reviewer assignment and not unsolicited reviews. Reuse the current installed bot. The client selects the exact repository, PR number and head commit; the server verifies repository scope, the requester's authenticated access and authorization to request review, and the PR's current head. Record the request with a durable key (installation, repository, PR number, head) and return an acknowledged state. Concurrent and repeated requests for that head return the same request. A new head requires a new explicit request. Report queued, reviewing, published, stale, or failed without creating an ordinary PR comment for status.

Hand the verified scope to the existing review workflow; have the existing App submit one formal, non-approving review with a summary and optional inline comments on lines in the verified head's diff. Verify the head again before posting, store the returned review ID, and look for an existing marker in formal reviews before retrying an ambiguous write. Do not broaden installation access, make unattended review decisions, or expose installation credentials to the client. An App-authenticated formal review may be feasible independently of Agent Apps; proposed workflow, not shipped functionality.

## Authorized sandbox validation

1. Have an administrator verify current enrollment and organization policy, app permissions, plan eligibility and billing before installing or converting anything. Check [GitHub's use guide](https://docs.github.com/en/copilot/how-tos/use-copilot-agents/cloud-agent/use-agent-apps) and current account settings for plan and AI-credit terms; no Kafania-specific cost was verified.
2. In an isolated, non-production repository, check issue assignment and PR mentions independently. Check whether the same actor is selectable in **Reviewers** and accepted by the requested-reviewers API. Confirm pending state, submission identity, cleared state, and a second request after a new commit. Capture sanitized responses or screenshots, not secrets.
3. For the fallback, request twice concurrently for one head (one acknowledgment and one formal review); push a new commit before publish (stale, no review); request on the new head (one new review); reject an unauthorized requester. Verify the review belongs to the installed actor and no legacy publishing behavior changes.

No admin enrollment, sandbox installation, native assignment, or live review was executed during this documentation pass.
