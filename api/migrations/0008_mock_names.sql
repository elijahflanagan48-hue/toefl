-- All mocks are called «Mock test N» now: rename the ones assigned before 31.12.2026.
UPDATE assignments SET title = 'Mock test ' || substr(json_extract(spec, '$.task'), 2)
WHERE json_extract(spec, '$.section') = 'M' AND json_extract(spec, '$.task') GLOB 'T[1-9]'
  AND (title LIKE 'Полный пробник%' OR title LIKE 'Пробник%');
