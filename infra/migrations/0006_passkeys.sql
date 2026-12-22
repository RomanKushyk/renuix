CREATE TABLE "passkeys" (
	"user_id" uuid NOT NULL,
	"id_hash" text NOT NULL,
	"credential_id" text NOT NULL,
	"aaguid" uuid,
	"device" text,
	"added_at" timestamp with time zone NOT NULL,
	CONSTRAINT "passkeys_pk" PRIMARY KEY("user_id","id_hash")
);
