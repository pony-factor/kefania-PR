# GitHub attribution for independent Kafania agents

Research date: December 17, 2026. Decision record for [issue #17](https://github.com/pony-factor/kefania-PR/issues/17); native review requests are a separate platform question.

| Option | Identity on GitHub | Recommendation |
| --- | --- | --- |
| Existing shared GitHub App | Installation writes use the App's one built-in bot. An internal label does not create a GitHub actor. | Remains the default; preserve existing credentials, history and behavior. |
| Separately registered GitHub Apps | Each App has its own bot identity, registration, installations, settings and key lifecycle. App-authenticated operations are attributable to that App; requester eligibility and commit email still need separate verification. | Closest supported candidate for distinct machine actors if the owner approves governance and onboarding costs. |
| Managed machine users | Separate accountable accounts rather than identities nested under an App. Extra account governance, credential lifecycle and possibly paid seats. | Do not provision as a shortcut to native reviewers or different avatars. |
| Native agent sub-identities | Current Agent Apps docs do not document multiple authenticated personas, profiles, avatars or verified emails for a single App. | Blocked on documented platform capability; do not synthesize profiles, handles or addresses. |

GitHub's [App and OAuth comparison](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/differences-between-github-apps-and-oauth-apps) distinguishes the App bot from user and machine-user identities. [User access tokens](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/authenticating-with-a-github-app-on-behalf-of-a-user) act as the authorizing user; this is not independent agent attribution. [Agent Apps](https://docs.github.com/en/copilot/concepts/agent-capabilities/about-agents/agent-apps) describes task surfaces but does not document per-persona actors. How a GitHub API action is attributed is separate from [commit address association](https://docs.github.com/en/account-and-profile/how-tos/email-preferences/setting-your-commit-email-address) and [co-author attribution](https://docs.github.com/en/pull-requests/committing-changes-to-your-project/creating-and-editing-commits/creating-a-commit-with-multiple-authors).

## Conditional rollout

Maintain a server-owned explicit mapping from agent key to registered actor, profile URL, App installation identity and allowed repositories/operations. Administrators configure avatar and display identity on the registered App. Store keys only in protected secret storage, scope installations and short-lived tokens narrowly, and audit agent key, App ID, installation ID, repository, operation, target and resulting actor. Revoke an agent by disabling its mapping and rotating or uninstalling only its own credentials. Do not accept an arbitrary App ID, handle or email from tool callers. If the explicitly selected actor is unavailable, fail clearly before a write; continue to offer the ordinary shared bot as a separate opt-in choice. Never retry failed or ambiguous writes under another identity.

Run a sandbox attribution matrix before enabling any per-agent actor: create a PR and a comment, submit a formal review, create a harmless commit and a separate co-authored commit. For each check the API's actor or resolved author and the visible GitHub name/avatar/profile; check the exact account-provided email rather than deriving one. Test routing, revocation, credential isolation, and an explicitly denied operation in a second repository. Test native review request eligibility independently from being able to submit a review.

No new App, account, credential, commit email, or native reviewer capability was provisioned or verified in a live sandbox. Retain the single shared actor until the preferred platform path or an independently registered alternative passes this matrix.
