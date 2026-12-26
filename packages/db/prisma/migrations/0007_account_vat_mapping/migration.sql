ALTER TABLE "accounts" ADD COLUMN "vat_box" TEXT;

ALTER TABLE "accounts" ADD CONSTRAINT "accounts_vat_box_check"
  CHECK ("vat_box" IS NULL OR "vat_box" IN ('10', '11', '12', '30', '31', '32', '33', '48', '50', 'EXCLUDED'));

-- Preserve the report's existing account mappings for existing organizations.
UPDATE "accounts"
SET "vat_box" = CASE "number"
  WHEN '2610' THEN '10'
  WHEN '2620' THEN '11'
  WHEN '2630' THEN '12'
  WHEN '2640' THEN '48'
  WHEN '2641' THEN '48'
END
WHERE "number" IN ('2610', '2620', '2630', '2640', '2641');

UPDATE "accounts" SET "vat_box" = 'EXCLUDED'
WHERE "is_vat_account" = true AND "number" IN ('1650', '2650');

INSERT INTO "accounts" ("id", "organization_id", "number", "name", "type", "is_vat_account", "vat_box", "is_active", "created_at", "updated_at")
SELECT gen_random_uuid()::text, o."id", a.number, a.name, 'LIABILITY'::"AccountType", true, a.vat_box, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "organizations" o
CROSS JOIN (VALUES
  ('2611', 'Utgående moms 25 %', '10'),
  ('2614', 'Beräknad utgående moms, omvänd skattskyldighet', NULL),
  ('2621', 'Utgående moms 12 %', '11'),
  ('2631', 'Utgående moms 6 %', '12'),
  ('2641', 'Debiterad ingående moms', '48'),
  ('2645', 'Beräknad ingående moms, utländska förvärv', NULL),
  ('2647', 'Ingående moms, omvänd skattskyldighet Sverige', NULL)
) AS a(number, name, vat_box)
ON CONFLICT ("organization_id", "number") DO NOTHING;
