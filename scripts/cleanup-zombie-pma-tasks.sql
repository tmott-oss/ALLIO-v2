-- Cleanup script for zombie PMA Law tasks (Task #162)
-- Removes duplicate agent_tasks spawned by the JURIS/MUSE recreation loop

-- Mark any in_progress zombies as completed
UPDATE agent_tasks SET status = 'completed', progress = 100
WHERE (title ILIKE '%Review & Learn PMA Principles%' OR title ILIKE '%Bring PMA Law Training%') 
AND status = 'in_progress';

-- Delete all failed duplicates
DELETE FROM agent_tasks 
WHERE (title ILIKE '%Review & Learn PMA Principles%' OR title ILIKE '%Bring PMA Law Training%') 
AND status = 'failed';

-- Delete old completed duplicates, keeping only most recent per title
DELETE FROM agent_tasks WHERE id IN (
  SELECT id FROM (
    SELECT id, title, ROW_NUMBER() OVER (PARTITION BY title ORDER BY created_at DESC) as rn
    FROM agent_tasks
    WHERE (title ILIKE '%Review & Learn PMA Principles%' OR title ILIKE '%Bring PMA Law Training%')
  ) sub WHERE rn > 1
);

-- Verify result
SELECT count(*) as remaining_pma_tasks FROM agent_tasks 
WHERE (title ILIKE '%Review & Learn PMA Principles%' OR title ILIKE '%Bring PMA Law Training%');
