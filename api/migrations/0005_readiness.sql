-- how a Writing / Speaking work was done (learn = no clock, with hints; timed; mock) — exam-like work weighs more in the readiness forecast
ALTER TABLE submissions ADD COLUMN mode TEXT;
-- a skipped question was graded as option A (Number(null) = 0), so it counted as correct whenever the key was A
UPDATE responses SET correct = 0 WHERE correct = 1 AND item_id != '' AND answer IN ('null', '""');
-- Listening bands of finished attempts, recomputed after that fix (Official Guide table, scaled to 35)
UPDATE attempts SET bands = json_set(COALESCE(bands, '{}'), '$.L', (
    SELECT CASE WHEN x.raw >= 34 THEN 6 WHEN x.raw >= 32 THEN 5.5 WHEN x.raw >= 29 THEN 5 WHEN x.raw >= 25 THEN 4.5 WHEN x.raw >= 23 THEN 4 WHEN x.raw >= 18 THEN 3.5
      WHEN x.raw >= 13 THEN 3 WHEN x.raw >= 11 THEN 2.5 WHEN x.raw >= 8 THEN 2 WHEN x.raw >= 6 THEN 1.5 ELSE 1 END
    FROM (SELECT ROUND(SUM(r.correct) * 35.0 / COUNT(*)) AS raw FROM responses r
      WHERE r.attempt_id = attempts.id AND r.section = 'L' AND r.scored = 1 AND r.correct IS NOT NULL) x))
  WHERE finished_at IS NOT NULL AND json_extract(bands, '$.L') IS NOT NULL
    AND EXISTS (SELECT 1 FROM responses r WHERE r.attempt_id = attempts.id AND r.section = 'L' AND r.scored = 1 AND r.correct IS NOT NULL);
