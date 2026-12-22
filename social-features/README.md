# BMN Social Features — development package

Development-only backend work. Do not merge or apply migrations until reviewed and approved.

## V1 foundations
- Community polls and aggregate voting.
- Close Friends list and story-audience policy.
- Creator collaboration invitations (not shared-author publishing).
- Owner-controlled remote feature flags and percentage rollouts.

## V2 foundations
- Anonymous Questions: sender ID is stored for abuse controls but omitted from recipient-facing API responses.
- Profile Visitors: tracking requires both profile owner and visitor to opt in; opting out deletes the visitor's stored visit records.
- Scheduled Posts: API creates, lists and cancels scheduled records. A Render worker is still required to publish them.
- Community Challenges: create, list and join challenge records. Submission review and challenge ranking are not yet implemented.
- Post Translation: storage and read API only; translation generation/provider integration is not implemented.
- Creator Milestones: storage only; trusted metric collection and awarding rules are not implemented.
- Mutual Friends: derived from existing follows data; no duplicate social graph is created.
- Creator Subscriptions: tier and entitlement records only; payment checkout, provider webhooks, refunds and entitlement enforcement are not implemented.
- BMN Achievements: catalog and awarded-achievement records/read API; automatic award rules are not implemented.
- Profile Highlights: add, list and remove a member's own posts from six profile slots.

## API base
All endpoints are mounted under /api/social and use the existing authenticated API plus two-factor guard.

## Feature registry
Feature rows are disabled by default. The main website currently does not contain a generic remote-feature loader, so adding a registry row does not automatically render a button or screen. A frontend script must load and render the feature UI. This branch intentionally has not changed index.html.

## Database
- SOCIAL_FEATURES_V1.sql and SOCIAL_FEATURES_V2.sql are proposed migrations only; neither has been applied to Supabase.
- Matching .down.sql files are rollback proposals.
- Browser roles receive no direct grants on the new V2 tables; the authenticated Render API uses its server-only service role.

## Activation checklist
1. Review the SQL migrations and rollback scripts.
2. Apply approved migrations to Supabase.
3. Merge the API branch and deploy the Render API.
4. Add/enable the frontend loader and feature-specific UI.
5. Add the scheduled publishing worker, payment-provider integration, translation provider, and trusted achievement/milestone jobs before enabling those features.
6. Test with separate member accounts, including privacy and block cases.