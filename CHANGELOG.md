# @omnidotdev/runa-api

## 0.3.0

### Minor Changes

- [#126](https://github.com/omnidotdev/runa-api/pull/126) [`40fc6e2`](https://github.com/omnidotdev/runa-api/commit/40fc6e2e4f2d433232807eeaa7c416bc5c7e5929) Thanks [@coopbri](https://github.com/coopbri)! - Text and images that don't pass Omni's content check now say so plainly, with a next step and a support contact.

- [#115](https://github.com/omnidotdev/runa-api/pull/115) [`c039f6b`](https://github.com/omnidotdev/runa-api/commit/c039f6ba07fe9c24746a16f7000ff5a944df9e68) Thanks [@coopbri](https://github.com/coopbri)! - Projects can now be connected to a first-party Omni product, starting with Halcyon (coming soon), which files tasks for fixes that need a person and comments on them. Project admins can disconnect a product, and deleting a workspace removes its connections.

### Patch Changes

- [#133](https://github.com/omnidotdev/runa-api/pull/133) [`8e00c5f`](https://github.com/omnidotdev/runa-api/commit/8e00c5f9847fd15630340871d83942601410d9af) Thanks [@coopbri](https://github.com/coopbri)! - Assignment entries in a task's activity now carry the assignee's account id, so the audit log can remove the assignee's name when that account is deleted.

- [#110](https://github.com/omnidotdev/runa-api/pull/110) [`d6e35c2`](https://github.com/omnidotdev/runa-api/commit/d6e35c2ef199eadbcccea6b8b516e36f911c5d87) Thanks [@coopbri](https://github.com/coopbri)! - The authorization tuple export now requires the service key, like the drift and reconcile routes, so it no longer lists which projects belong to which workspaces to anyone who asks

- [#108](https://github.com/omnidotdev/runa-api/pull/108) [`505ae10`](https://github.com/omnidotdev/runa-api/commit/505ae1048f5a47d39e84cc80a94ec2e86e8e7b10) Thanks [@coopbri](https://github.com/coopbri)! - Only a comment's author can edit or delete it, and only the person who reacted can change or remove a reaction. Workspace admins and owners can still edit or delete anyone's comments and reactions. Before, any member of a project could edit or delete other members' comments and reactions

- [#107](https://github.com/omnidotdev/runa-api/pull/107) [`41ea33d`](https://github.com/omnidotdev/runa-api/commit/41ea33d07aa94445b7ef92999659b6272a5dbb5c) Thanks [@coopbri](https://github.com/coopbri)! - Check what a new row points at: a task must go in a column of its own project, a new project must use one of its workspace's status columns, a task label must come from the task's project or workspace, a preference must name a project you can see, a comment attachment must belong to the same task, and an assignee must be a member of the task's workspace. Tasks, comments, and reactions are always created as the caller (a task or comment with no author is credited to you), and updates can no longer change a row's id, author, owner, or sign-in link

- [#135](https://github.com/omnidotdev/runa-api/pull/135) [`38fdd73`](https://github.com/omnidotdev/runa-api/commit/38fdd73623fcb62c47a8aa4ab49e13db4e16200d) Thanks [@coopbri](https://github.com/coopbri)! - When an Omni account is deleted, Runa now remembers the deletion, so the account's user is not created again afterwards.

- [#136](https://github.com/omnidotdev/runa-api/pull/136) [`8751985`](https://github.com/omnidotdev/runa-api/commit/8751985262699e49c4ba689af29aaa8b52d37bde) Thanks [@coopbri](https://github.com/coopbri)! - When something unexpected goes wrong, Runa now answers with a short generic message. Messages that say what to fix are unchanged.

- [#112](https://github.com/omnidotdev/runa-api/pull/112) [`57d08a7`](https://github.com/omnidotdev/runa-api/commit/57d08a7e6bc2a2b5ce146a2344c3fdcc90c0b394) Thanks [@coopbri](https://github.com/coopbri)! - Security: dependency update. The GraphQL server now runs GraphQL Yoga 5, the version the API is built and tested against, instead of an older copy with an unpatched dependency advisory. Errors for malformed or invalid GraphQL requests now include an error code (`extensions.code`)

- [#137](https://github.com/omnidotdev/runa-api/pull/137) [`5b4c020`](https://github.com/omnidotdev/runa-api/commit/5b4c02050c32d932ce0977348fc29b2d5670e8ed) Thanks [@coopbri](https://github.com/coopbri)! - A brief sign-in service outage no longer reads as being signed out.

- [#117](https://github.com/omnidotdev/runa-api/pull/117) [`7d03139`](https://github.com/omnidotdev/runa-api/commit/7d031391c27ecc91f13050d124cfe8bffe4f37e2) Thanks [@coopbri](https://github.com/coopbri)! - Refused text now uses the same message as the rest of Omni.

- [#116](https://github.com/omnidotdev/runa-api/pull/116) [`dcaf40f`](https://github.com/omnidotdev/runa-api/commit/dcaf40fd50d7070bfde3d00a7fbf711725663de4) Thanks [@coopbri](https://github.com/coopbri)! - A connected product that retries filing a task no longer creates a duplicate task in your project.

- [#124](https://github.com/omnidotdev/runa-api/pull/124) [`b6e7a24`](https://github.com/omnidotdev/runa-api/commit/b6e7a247c5938930b0deaddfbfa160abd752dad5) Thanks [@coopbri](https://github.com/coopbri)! - GraphQL requests that repeat the same fragments many times are now priced quickly, so they can no longer slow the API down.

- [#120](https://github.com/omnidotdev/runa-api/pull/120) [`e2f6516`](https://github.com/omnidotdev/runa-api/commit/e2f6516ed2d1884bfebc8850545476c3674dee47) Thanks [@coopbri](https://github.com/coopbri)! - Runa now accepts only EdDSA-signed sign-in tokens, matching Omni's identity service.

- [#132](https://github.com/omnidotdev/runa-api/pull/132) [`828ede3`](https://github.com/omnidotdev/runa-api/commit/828ede36f703d99bf604617b0bc7ba15e56d568d) Thanks [@coopbri](https://github.com/coopbri)! - Deleting a workspace now deletes its projects, tasks, comments, attachments and the rest of its Runa data, and its public projects are no longer readable once it is deleted.

- [#121](https://github.com/omnidotdev/runa-api/pull/121) [`f613680`](https://github.com/omnidotdev/runa-api/commit/f6136802458f5727191f5029ed3e75f5413a699e) Thanks [@coopbri](https://github.com/coopbri)! - Rate limits now apply per client instead of being shared by everyone behind the proxy.

- [#122](https://github.com/omnidotdev/runa-api/pull/122) [`23caa85`](https://github.com/omnidotdev/runa-api/commit/23caa851d4bd211915f929a43a37c599b9613fb2) Thanks [@coopbri](https://github.com/coopbri)! - GraphQL queries can no longer filter or sort on tasks, comments or files you cannot see.

- [#113](https://github.com/omnidotdev/runa-api/pull/113) [`2efab28`](https://github.com/omnidotdev/runa-api/commit/2efab288b586a42e945c58e64115ea655ad1aa95) Thanks [@coopbri](https://github.com/coopbri)! - Server logs and traces no longer include error messages from failed requests or lost database connections.

- [#111](https://github.com/omnidotdev/runa-api/pull/111) [`a4f5978`](https://github.com/omnidotdev/runa-api/commit/a4f5978cbaad47bf9b96e73c0ce22d5f68f26cd1) Thanks [@coopbri](https://github.com/coopbri)! - Content moderation sends `SAY_LESS_API_KEY` to Say Less in the `x-api-key` header, so moderation keeps working once Say Less requires API keys. A warning is logged on boot when `SAY_LESS_URL` is set without a key

- [#114](https://github.com/omnidotdev/runa-api/pull/114) [`f646493`](https://github.com/omnidotdev/runa-api/commit/f646493e0093446e280601130118e9f62de41146) Thanks [@coopbri](https://github.com/coopbri)! - Webhook endpoints that redirect are no longer followed, so register the final URL. Link previews and webhooks now connect only to the address that passed the safety check, and an oversized favicon is skipped instead of shown cut off.

- [#109](https://github.com/omnidotdev/runa-api/pull/109) [`f0dfb1f`](https://github.com/omnidotdev/runa-api/commit/f0dfb1f6ecde2705eefdeb4597ba059af8362802) Thanks [@coopbri](https://github.com/coopbri)! - Workspace members can now create tasks, and edit, move, and delete the tasks they wrote, including adding or removing labels and attaching or removing files. Before, only workspace admins and owners could create or change any task, so members could only read the board. Members still cannot change other people's tasks, or the labels on them; workspace admins and owners can change any task. A member can also attach a file to a comment they wrote and remove a file they uploaded

- [#123](https://github.com/omnidotdev/runa-api/pull/123) [`d669fca`](https://github.com/omnidotdev/runa-api/commit/d669fcad1a195dbf542897568fd07110aa583208) Thanks [@coopbri](https://github.com/coopbri)! - Tasks now move to another project only through `moveTask`, and task numbers are always assigned by the project; `createTask` and `updateTask` no longer accept `projectId` or `number`. A move or column change is refused if someone else moved the task first.

- [#105](https://github.com/omnidotdev/runa-api/pull/105) [`1cac043`](https://github.com/omnidotdev/runa-api/commit/1cac043a0a03aa366aa0d7b1b81703e483597646) Thanks [@coopbri](https://github.com/coopbri)! - Keep every write inside its own workspace: projects, columns, links, comments, reactions, labels, and status columns can no longer be moved to another workspace or project, node-id mutations and unused unchecked mutations are removed, and settings changes require an admin. API tokens act only in their own workspace and stop working when their creator leaves it or it is deleted. In production, a missing authorization service now denies every check, and the reconciler removes project grants that name the wrong workspace

- [#119](https://github.com/omnidotdev/runa-api/pull/119) [`411ad51`](https://github.com/omnidotdev/runa-api/commit/411ad515e9b62e3eab1310a69a75908273809490) Thanks [@coopbri](https://github.com/coopbri)! - Runa now records requests made with sign-in tokens issued for other apps, including tokens meant for the Runa MCP server that reach Runa directly. Nothing new is refused yet.

- [#125](https://github.com/omnidotdev/runa-api/pull/125) [`a5786db`](https://github.com/omnidotdev/runa-api/commit/a5786db75a43f1051a73ddff58b142a0cadd99e5) Thanks [@coopbri](https://github.com/coopbri)! - API token scope checks now cover every operation and fragment.

## 0.2.0

### Minor Changes

- [#102](https://github.com/omnidotdev/runa-api/pull/102) [`b834b1b`](https://github.com/omnidotdev/runa-api/commit/b834b1bbebfeed3f1edb790a6dd1b4da510c5848) Thanks [@coopbri](https://github.com/coopbri)! - "Download your data" now includes your Runa data: your profile, notification and board preferences, the tasks assigned to you, and the tasks, comments, reactions, and files you added in any workspace, plus everything in your personal workspace (projects, boards, columns, tasks, comments, labels, and statuses). Attached files are listed by name and size and can be downloaded from Runa; API tokens, calendar feed links, and webhook secrets are never included

- [#101](https://github.com/omnidotdev/runa-api/pull/101) [`bcade76`](https://github.com/omnidotdev/runa-api/commit/bcade76e3132a3dddfd608605b91e3f646ab28df) Thanks [@coopbri](https://github.com/coopbri)! - GraphQL lists are now capped at 100 rows per request: a `first` or `last` over 100 is refused (fetch more with `after: pageInfo.endCursor`), and a list queried with neither returns its first 100 rows instead of the whole table. The query cost limit now prices every list at the rows it reads, including a `first` passed as a variable, which it used to count as one row; the default limit moves from 800 to 1,700,000 to match.

- [#85](https://github.com/omnidotdev/runa-api/pull/85) [`8bd1c66`](https://github.com/omnidotdev/runa-api/commit/8bd1c6691db9743e50ecadad9f1b05aba1779234) Thanks [@coopbri](https://github.com/coopbri)! - Images show a soft blurred preview while they load. Project avatar and board background uploads now return a blur-up placeholder (`lqip`), stored as the new `project.imageLqip` field and inside the image `background`. Both places only accept a small base64 image data URI (at most 4096 characters)

### Patch Changes

- [#87](https://github.com/omnidotdev/runa-api/pull/87) [`59fcd03`](https://github.com/omnidotdev/runa-api/commit/59fcd03fbbcd95bb5f9d75c4a987c4412a183036) Thanks [@coopbri](https://github.com/coopbri)! - The production build now runs in production mode, so API errors no longer include internal details and GraphQL runs without development overhead

- [#78](https://github.com/omnidotdev/runa-api/pull/78) [`00da3a5`](https://github.com/omnidotdev/runa-api/commit/00da3a5593f6af6b40616c02f7066d321584a294) Thanks [@coopbri](https://github.com/coopbri)! - Read a task's activity feed with a dedicated service credential (`CHRONICLE_SERVICE_KEY`). Without it the feed shows only the task's creation entry

- [#96](https://github.com/omnidotdev/runa-api/pull/96) [`7a01bc8`](https://github.com/omnidotdev/runa-api/commit/7a01bc8506de61fee73018438062280b162ce94d) Thanks [@coopbri](https://github.com/coopbri)! - Plan changes keep clearing a workspace's cached Runa limits: the limit check and the plan change handler now derive the cached entry from one shared key, with a test that fails if either side changes it alone.

- [#94](https://github.com/omnidotdev/runa-api/pull/94) [`057576b`](https://github.com/omnidotdev/runa-api/commit/057576b68a496eed14e3687c9ecd23ca3a3f5306) Thanks [@coopbri](https://github.com/coopbri)! - Entitlement updates from Aether are no longer throttled. A delivery to `/webhooks/entitlements` that carries its signature and a body of at most 64KB is exempt from the per-IP rate limit, so a burst of deliveries from the event worker no longer fails with 429 and leaves plan changes waiting on retries. A request without a signature is refused before its body is read, and every other request, including any to that route with no signature or a larger body, keeps its limit.

- [#100](https://github.com/omnidotdev/runa-api/pull/100) [`f3cc1df`](https://github.com/omnidotdev/runa-api/commit/f3cc1dffa19d8416a52ad68ec29ebe4ba7d8e9af) Thanks [@coopbri](https://github.com/coopbri)! - GraphQL queries refused for being too expensive or too deep now really get the readable limit error in production (the previous fix only covered the unbundled dev server).

- [#98](https://github.com/omnidotdev/runa-api/pull/98) [`488d2f6`](https://github.com/omnidotdev/runa-api/commit/488d2f6d67696beb652aec75d70ee6c54811c788) Thanks [@coopbri](https://github.com/coopbri)! - GraphQL queries are no longer rejected as too expensive or too deep just for being written with fragments: a fragment now counts the same as the fields it selects

- [#99](https://github.com/omnidotdev/runa-api/pull/99) [`bcfe80b`](https://github.com/omnidotdev/runa-api/commit/bcfe80bcabc6d3ee67a2180ed68da7fc69af3154) Thanks [@coopbri](https://github.com/coopbri)! - GraphQL queries refused for being too expensive or too deep now get a readable error naming the limit instead of a generic 500 "Unexpected error".

- [#95](https://github.com/omnidotdev/runa-api/pull/95) [`25c868e`](https://github.com/omnidotdev/runa-api/commit/25c868e5b589bb014150f7a5818d88ec22fc1652) Thanks [@coopbri](https://github.com/coopbri)! - A workspace's plan change now applies to its Runa limits as soon as the billing service reports it, instead of after up to five minutes. Other workspaces keep their cached limits.

- [#91](https://github.com/omnidotdev/runa-api/pull/91) [`06412eb`](https://github.com/omnidotdev/runa-api/commit/06412eb7800ae2fae018657bc1415b3c23049394) Thanks [@coopbri](https://github.com/coopbri)! - Project avatars and board backgrounds now count toward the workspace storage limit, alongside task attachments. Uploading a new avatar or background replaces any earlier upload for the same project that was never saved onto it (that file is deleted and no longer counted), so repeated uploads can no longer grow storage without limit or leave files behind. Replacing or removing a saved image frees its storage, and deleting a project removes every image stored for it. Images uploaded before this change are not counted until they are replaced

- [#92](https://github.com/omnidotdev/runa-api/pull/92) [`526b0b1`](https://github.com/omnidotdev/runa-api/commit/526b0b14d7897b811162f9a46f31e4e822663042) Thanks [@coopbri](https://github.com/coopbri)! - Plan limits and features are read correctly whatever form the billing service sends them in.

- [#93](https://github.com/omnidotdev/runa-api/pull/93) [`d46f833`](https://github.com/omnidotdev/runa-api/commit/d46f833ce7e984dae28b48d765e8f10d18ed2a10) Thanks [@coopbri](https://github.com/coopbri)! - A plan limit the billing service sends in a form that is not a limit no longer counts as unlimited; the plan default applies instead.

- [#80](https://github.com/omnidotdev/runa-api/pull/80) [`ebe3479`](https://github.com/omnidotdev/runa-api/commit/ebe3479746dad1c6ac60c733fffce1ad70963164) Thanks [@coopbri](https://github.com/coopbri)! - Stop writing email addresses to the logs. Notification email sends now log only the recipient count and message id, by moving to `@omnidotdev/providers` v0.2.0.

- [#97](https://github.com/omnidotdev/runa-api/pull/97) [`7826910`](https://github.com/omnidotdev/runa-api/commit/7826910039acfe2ca7e6fe7b26506da562472852) Thanks [@coopbri](https://github.com/coopbri)! - Signed-out or expired sign-ins now stop working within 30 seconds instead of staying accepted until the next restart. A sign-in verified in the last 5 minutes keeps working while Omni sign-in is briefly unavailable.

- [#103](https://github.com/omnidotdev/runa-api/pull/103) [`e7817ef`](https://github.com/omnidotdev/runa-api/commit/e7817efad78845e3035279b45c1d4e26fe353424) Thanks [@coopbri](https://github.com/coopbri)! - Stop recording GraphQL inputs and results in traces and logs

- [#89](https://github.com/omnidotdev/runa-api/pull/89) [`ead8edd`](https://github.com/omnidotdev/runa-api/commit/ead8edd1a56e02a375a1864207f12e5b944a203f) Thanks [@coopbri](https://github.com/coopbri)! - Every plan now includes unlimited members and admins. Workspaces without a provisioned plan are no longer limited to 5 members and 1 admin

- [#88](https://github.com/omnidotdev/runa-api/pull/88) [`abd8e1d`](https://github.com/omnidotdev/runa-api/commit/abd8e1d44bc37e76a33c9a34392883fa0eded7cf) Thanks [@coopbri](https://github.com/coopbri)! - Uploads no longer fail once a workspace stores more than about 2 GB of attachments. Attachments can now use the full per-file size of the workspace plan (25 MB Free, 100 MB Pro, 250 MB Team) instead of being cut off at 20 MB for images, 50 MB for videos, and 25 MB for other files. Project avatars and backgrounds stay limited to 20 MB

## 0.1.0

### Minor Changes

- [#71](https://github.com/omnidotdev/runa-api/pull/71) [`e1f6f3c`](https://github.com/omnidotdev/runa-api/commit/e1f6f3c30c75475740563dcfc35074a3bc057eaa) Thanks [@coopbri](https://github.com/coopbri)! - Add an MCP server at `/mcp` so AI assistants can list, create, update, move, and comment on tasks using a workspace API token.

- [#73](https://github.com/omnidotdev/runa-api/pull/73) [`7c0be6e`](https://github.com/omnidotdev/runa-api/commit/7c0be6e8b777411974ca778328e50461d64122db) Thanks [@coopbri](https://github.com/coopbri)! - The MCP server moves to its own service at `https://mcp.runa.omni.dev/mcp`, with browser sign-in alongside API tokens. The API adds `viewer` and `viewerWorkspaces` queries, and refuses sign-in tokens issued for other Omni services.

- [#63](https://github.com/omnidotdev/runa-api/pull/63) [`245ebe5`](https://github.com/omnidotdev/runa-api/commit/245ebe5475c4a8fcafe28a8e395fc1d9d9e7625d) Thanks [@coopbri](https://github.com/coopbri)! - Email the people involved in a task when someone comments on it or moves it to another project, and email anyone @mentioned in a comment or task description. Each email type has its own on/off setting.

### Patch Changes

- [#74](https://github.com/omnidotdev/runa-api/pull/74) [`bdcfc38`](https://github.com/omnidotdev/runa-api/commit/bdcfc38fbcc4b5bdeb035c048d15b01d941435ef) Thanks [@coopbri](https://github.com/coopbri)! - Fix calendar feeds and due date labels. All-day due dates now land on the right day in subscribed calendars for every time zone, event titles show plain text instead of formatting markup, and a feed stops working once its owner loses access, or its project or workspace is deleted. Activity entries for due dates show the correct day, and the time for due dates that have one.

- [#69](https://github.com/omnidotdev/runa-api/pull/69) [`bd93eda`](https://github.com/omnidotdev/runa-api/commit/bd93eda5473a12338265defb160d5a20723f6cc4) Thanks [@coopbri](https://github.com/coopbri)! - Record task, project, label, column, and comment creations and deletions in the activity feed with their names and workspace.

- [#65](https://github.com/omnidotdev/runa-api/pull/65) [`3a7f21c`](https://github.com/omnidotdev/runa-api/commit/3a7f21c0b66064bb91b0a3f2b37d525aa6223658) Thanks [@coopbri](https://github.com/coopbri)! - Update OpenTelemetry, Biome, and changelog tooling; pin CI actions and Docker base images to digests.

- [#68](https://github.com/omnidotdev/runa-api/pull/68) [`86a310a`](https://github.com/omnidotdev/runa-api/commit/86a310a27d6f91638dd17a940cb84295eb9cbb18) Thanks [@coopbri](https://github.com/coopbri)! - Update Postgraphile to 5.2, TypeScript to 7, and other tooling to their latest major versions.

- [#72](https://github.com/omnidotdev/runa-api/pull/72) [`56c79e3`](https://github.com/omnidotdev/runa-api/commit/56c79e38fe9232326a25d7bea47ffb2d0d59547a) Thanks [@coopbri](https://github.com/coopbri)! - The MCP `list_projects` tool now lists only the token's own workspace projects.

- [#70](https://github.com/omnidotdev/runa-api/pull/70) [`9e6b747`](https://github.com/omnidotdev/runa-api/commit/9e6b7472bb59f1f558ae985dfe090dd107f7e4f2) Thanks [@coopbri](https://github.com/coopbri)! - Security: limit what each request can read to the workspaces it belongs to (plus public projects), and stop exposing user email addresses and internal queues through the API.

- [#66](https://github.com/omnidotdev/runa-api/pull/66) [`6e4d2b8`](https://github.com/omnidotdev/runa-api/commit/6e4d2b8c98a8fe4446c16c99b31c82fd18e7b6cf) Thanks [@coopbri](https://github.com/coopbri)! - Remove the unused maintenance-mode check and its feature-flag client.

- [#64](https://github.com/omnidotdev/runa-api/pull/64) [`cb62a03`](https://github.com/omnidotdev/runa-api/commit/cb62a03af964049eeb2a6025bf56984dd1937a10) Thanks [@coopbri](https://github.com/coopbri)! - Stop the task activity feed from showing "renamed this task" (and other edits) when a field is saved without actually changing, such as after moving a task to another project.
