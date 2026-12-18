ALTER TABLE "consumables" DROP COLUMN "spare_stock";
--> statement-breakpoint
ALTER TABLE "consumables" ADD COLUMN "spare_stock" bigint;
