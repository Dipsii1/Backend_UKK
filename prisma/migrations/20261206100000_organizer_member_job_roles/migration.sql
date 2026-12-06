-- Peran tim jadi jabatan kru; admin/editor/viewer lama dipetakan ke jabatan setara.
ALTER TYPE "OrganizerMemberRole" RENAME TO "OrganizerMemberRole_old";
CREATE TYPE "OrganizerMemberRole" AS ENUM ('project_manager', 'show_director', 'finance_admin', 'stage_manager', 'technical_crew', 'production_crew', 'creative', 'liaison_officer', 'front_of_house', 'logistics', 'security', 'marketing', 'documentation');
ALTER TABLE "organizer_members" ALTER COLUMN "role" DROP DEFAULT;
ALTER TABLE "organizer_members" ALTER COLUMN "role" TYPE "OrganizerMemberRole" USING (
  CASE "role"::text WHEN 'admin' THEN 'project_manager' WHEN 'editor' THEN 'show_director' ELSE 'documentation' END
)::"OrganizerMemberRole";
ALTER TABLE "organizer_members" ALTER COLUMN "role" SET DEFAULT 'documentation';
DROP TYPE "OrganizerMemberRole_old";
