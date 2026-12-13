---
"@omnidotdev/runa-api": patch
---

Check what a new row points at: a task must go in a column of its own project, a new project must use one of its workspace's status columns, a task label must come from the task's project or workspace, a preference must name a project you can see, a comment attachment must belong to the same task, and an assignee must be a member of the task's workspace. Tasks, comments, and reactions are always created as the caller (a task or comment with no author is credited to you), and updates can no longer change a row's id, author, owner, or sign-in link
