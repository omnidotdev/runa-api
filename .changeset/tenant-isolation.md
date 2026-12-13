---
"@omnidotdev/runa-api": patch
---

Keep every write inside its own workspace: projects, columns, links, comments, reactions, labels, and status columns can no longer be moved to another workspace or project, node-id mutations and unused unchecked mutations are removed, and settings changes require an admin. API tokens act only in their own workspace and stop working when their creator leaves it or it is deleted. In production, a missing authorization service now denies every check, and the reconciler removes project grants that name the wrong workspace
