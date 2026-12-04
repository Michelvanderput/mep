ALTER TABLE "submissions" ADD COLUMN "ip_hash" text;--> statement-breakpoint
CREATE INDEX "submissions_ip_idx" ON "submissions" USING btree ("ip_hash","created_at");