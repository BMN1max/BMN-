# BMN Social Features API (proposed)

This branch adds backend foundations for four member-facing capabilities:

- Community Polls — create polls attached to a member's own post or standalone, support single/multiple choice, change a vote, and read aggregate results.
- Close Friends — manage a private list and use it as a story audience. The proposed database migration adds the close_friends story audience and enforces membership in the story SELECT policy.
- Creator Collaboration Invitations — invite another member to a post and accept or decline. This is the invitation workflow foundation; shared-author publishing still requires a later posts-schema and frontend integration.
- Remote Feature Registry — server-managed feature switches and percentage rollouts. New feature rows are inserted disabled by default.

## API

Mounted at /api/social on the Render Community API:

- GET /features (enabled features for the signed-in member)
- GET /features/manage (owner only)
- PATCH /features/:key (owner only; remote enable/disable and rollout controls)
- POST /polls
- GET /polls/:id
- POST /polls/:id/vote
- GET /close-friends
- PUT /close-friends/:userId
- DELETE /close-friends/:userId
- GET /collaborations
- POST /collaborations
- POST /collaborations/:id/respond

All routes require a valid BMN session. Writes are behind the existing two-factor guard and API rate limits. Database access uses the server-only Supabase service client; the service-role key is never sent to the browser.

## Database migration

supabase/migrations/proposed/SOCIAL_FEATURES_V1.sql is a proposal only. It has not been applied to Supabase. It creates the feature registry, poll tables, Close Friends membership, collaboration invitations, RLS policies, and a server-only atomic vote RPC.

Polls and options are publicly readable only while active; poll votes, collaboration invitations, and feature configuration are not directly readable or writable by browser roles. Close Friends membership is visible only to the list owner and the included member. The API caps lists at 500 members and blocks adding accounts involved in a block relationship. Story audience enforcement is performed by RLS.

## Important frontend limitation

The main index has not been changed. The API and schema make these features available to the app, but members will not see new buttons, poll composers, Close Friends selectors, or collaboration screens until the frontend is connected. The feature registry can remotely enable compatible UI once the app has a feature loader.

## Activation checklist

1. Review and approve the proposed SQL migration.
2. Apply it to the BMN Supabase project and verify RLS/advisors.
3. Merge this branch and deploy the Render API.
4. Integrate the existing BMN interfaces with these endpoints; do not claim the features are live before this step.

Feature config is returned to signed-in members, so store only public, non-secret presentation settings in config. Never store API keys, credentials, private moderation rules, or personal data in the remote feature registry.
