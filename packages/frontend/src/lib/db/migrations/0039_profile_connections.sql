ALTER TABLE "users" ADD COLUMN "linked_github_id" bigint;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "linked_github_login" varchar(39);--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "provider_avatar_url" text;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_linked_github_id_unique" UNIQUE("linked_github_id");--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_linked_github_identity_check" CHECK (
      ("users"."linked_github_id" IS NULL AND "users"."linked_github_login" IS NULL)
      OR ("users"."oidc_subject" IS NOT NULL AND "users"."linked_github_id" IS NOT NULL AND "users"."linked_github_login" IS NOT NULL)
    );