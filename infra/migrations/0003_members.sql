CREATE TABLE "members" (
	"user_id" uuid NOT NULL,
	"home_id" uuid NOT NULL,
	"role" text NOT NULL,
	CONSTRAINT "members_pk" PRIMARY KEY("user_id","home_id"),
	CONSTRAINT "members_home_fk" FOREIGN KEY ("home_id") REFERENCES "homes"("id")
);
