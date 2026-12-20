---
"@omnidotdev/runa-api": patch
---

Moving a task to another project with `updateTask` now works like `moveTask`: the task gets a new number in that project and loses the old project's labels. A patch that moves a task can't edit it in the same request.
