-- Tasks whose column belongs to a different project than the task itself.
-- createTask did not check the column, so a task could be filed into another
-- project's column, including a project in another workspace (cross_org).
-- Read only: the transaction is opened READ ONLY and rolled back, so running
-- it changes nothing. Cleanup is a separate, reviewed decision.
--
--   psql "$DATABASE_URL" -f src/scripts/forensics/crossProjectTaskColumns.sql

BEGIN READ ONLY;

SELECT
  t.id AS task_id,
  t.number AS task_number,
  t.created_at AS task_created_at,
  t.project_id AS task_project_id,
  tp.organization_id AS task_org_id,
  t.column_id,
  c.project_id AS column_project_id,
  cp.organization_id AS column_org_id,
  tp.organization_id IS DISTINCT FROM cp.organization_id AS cross_org
FROM task t
JOIN "column" c ON c.id = t.column_id
JOIN project tp ON tp.id = t.project_id
JOIN project cp ON cp.id = c.project_id
WHERE c.project_id <> t.project_id
ORDER BY t.created_at;

ROLLBACK;
