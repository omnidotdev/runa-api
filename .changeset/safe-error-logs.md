---
"@omnidotdev/runa-api": patch
---

Server logs and traces no longer record a webhook signing secret, a token's hash, a user's email and name, or task details when a database query fails. Failures are recorded by the database's own error, without the query's parameters.
