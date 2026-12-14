ALTER TABLE "users" ALTER COLUMN "github_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "oidc_issuer" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "oidc_subject" text;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_oidc_identity_unique" UNIQUE("oidc_issuer","oidc_subject");--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_login_identity_check" CHECK (
      ("users"."oidc_issuer" IS NULL AND "users"."oidc_subject" IS NULL AND "users"."github_id" IS NOT NULL)
      OR ("users"."oidc_issuer" IS NOT NULL AND "users"."oidc_subject" IS NOT NULL AND "users"."github_id" IS NULL)
    );