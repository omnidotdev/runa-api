---
"@omnidotdev/runa-api": patch
---

Tasks now move to another project only through `moveTask`; `updateTask` no longer accepts `projectId` or `number`. A move is refused if someone else moved the task first.
