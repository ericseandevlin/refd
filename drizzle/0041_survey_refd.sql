-- The new name in the survey questions people see (#30). Questions that don't name the product stay as they are.
UPDATE "survey_questions" SET "prompt" = replace("prompt", 'Lookout', 'Refd') WHERE "prompt" LIKE '%Lookout%';
