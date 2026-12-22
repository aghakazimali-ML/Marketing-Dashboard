-- Shared passwords replace email accounts: one to view (ANALYST), one to make changes (ADMIN).
CREATE TABLE "AccessPassword" (
    "role" "TeamRole" NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "sessionVersion" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AccessPassword_pkey" PRIMARY KEY ("role")
);

-- Existing installations: the owner's current password becomes the admin password, so nobody is locked out.
INSERT INTO "AccessPassword" ("role", "passwordHash", "updatedAt")
SELECT 'ADMIN', "passwordHash", CURRENT_TIMESTAMP FROM "DashboardOwner" WHERE "id" = 1;

-- Scheduled reports used to go to every administrator account. Keep those people on the editable recipient list.
UPDATE "Workspace" w
SET "reportRecipients" = (
  SELECT string_agg(DISTINCT e, ',') FROM (
    SELECT lower(trim(x)) AS e FROM unnest(string_to_array(coalesce(w."reportRecipients", ''), ',')) AS x
    UNION SELECT lower("email") FROM "DashboardOwner"
    UNION SELECT lower("email") FROM "TeamMember" WHERE "role" = 'ADMIN' AND "isActive"
  ) s WHERE e <> ''
)
WHERE w."reportFrequency" <> 'NONE';
