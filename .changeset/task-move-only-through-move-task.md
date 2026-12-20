---
"@omnidotdev/runa-api": patch
---

Tasks now move to another project only through `moveTask`, and task numbers are always assigned by the project; `createTask` and `updateTask` no longer accept `projectId` or `number`. A move or column change is refused if someone else moved the task first.
