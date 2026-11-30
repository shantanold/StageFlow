-- Per-job referral, discount and cost fields from the Project Tracking Sheet.
ALTER TABLE "jobs" ADD COLUMN     "referred_by" TEXT,
ADD COLUMN     "discount" DECIMAL(10,2),
ADD COLUMN     "special_purchases" DECIMAL(10,2),
ADD COLUMN     "stage_mover_cost" DECIMAL(10,2),
ADD COLUMN     "stage_labor_cost" DECIMAL(10,2),
ADD COLUMN     "stage_other_cost" DECIMAL(10,2),
ADD COLUMN     "destage_mover_cost" DECIMAL(10,2),
ADD COLUMN     "destage_labor_cost" DECIMAL(10,2),
ADD COLUMN     "destage_other_cost" DECIMAL(10,2);
