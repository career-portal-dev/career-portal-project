-- AlterTable: citizen ID / passport number and date of birth from the apply form; NULL when
-- not given.
ALTER TABLE "candidates" ADD COLUMN "idNumber" VARCHAR(20);
ALTER TABLE "candidates" ADD COLUMN "dateOfBirth" DATE;

-- A "CCCD" question an admin added before the field was fixed becomes the fixed field
-- `idNumber` (see adoptLabel in packages/types/src/application-form.ts). Copy its answers to
-- the fixed id, so they still show on the candidate.
WITH question AS (
    SELECT field.value->>'id' AS id
    FROM "form_configs" AS config
    CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN jsonb_typeof(config."sections") = 'array' THEN config."sections" ELSE '[]'::jsonb END
    ) WITH ORDINALITY AS section(value, position)
    CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN jsonb_typeof(section.value->'fields') = 'array' THEN section.value->'fields' ELSE '[]'::jsonb END
    ) WITH ORDINALITY AS field(value, position)
    WHERE config."isdelete" = false
      AND field.value->>'type' IN ('text', 'number')
      AND concat_ws(' ', field.value->'label'->>'vi', field.value->'label'->>'en')
          ~* '(cccd|cmnd|căn cước|hộ chiếu|passport|id ?number)'
    ORDER BY section.position, field.position
    LIMIT 1
)
UPDATE "candidates" AS c
SET "formData" = c."formData" || jsonb_build_object('idNumber', btrim(c."formData"->>question.id))
FROM question
WHERE jsonb_typeof(c."formData") = 'object'
  AND NOT c."formData" ? 'idNumber'
  AND btrim(coalesce(c."formData"->>question.id, '')) <> '';

-- Backfill the column with the valid ones: 12 digits (CCCD), or 6-9 letters and digits
-- (CMND, passport), ignoring spaces, dots and dashes.
UPDATE "candidates"
SET "idNumber" = upper(regexp_replace("formData"->>'idNumber', '[\s.-]', '', 'g'))
WHERE jsonb_typeof("formData") = 'object'
  AND upper(regexp_replace("formData"->>'idNumber', '[\s.-]', '', 'g')) ~ '^(\d{12}|[A-Z0-9]{6,9})$';
