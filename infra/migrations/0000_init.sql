CREATE TABLE "homes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"address_label" text,
	"currency" text NOT NULL,
	"locale" text NOT NULL,
	"deleted" boolean NOT NULL,
	"stamps" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "nodes" (
	"home_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"parent_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"photo" text,
	"sort_key" text,
	"deleted" boolean NOT NULL,
	"stamps" jsonb NOT NULL,
	CONSTRAINT "nodes_pk" PRIMARY KEY("home_id","id"),
	CONSTRAINT "nodes_home_fk" FOREIGN KEY ("home_id") REFERENCES "homes"("id")
);
--> statement-breakpoint
CREATE TABLE "consumables" (
	"home_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"interval" jsonb NOT NULL,
	"brand" text,
	"product_name" text,
	"part_number" text,
	"ean" text,
	"buy_link" text,
	"coefficient_ids" jsonb,
	"spare_stock" integer,
	CONSTRAINT "consumables_pk" PRIMARY KEY("home_id","id"),
	CONSTRAINT "consumables_node_fk" FOREIGN KEY ("home_id","id") REFERENCES "nodes"("home_id","id")
);
--> statement-breakpoint
CREATE TABLE "replacements" (
	"home_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"consumable_id" uuid NOT NULL,
	"date" date NOT NULL,
	"product" jsonb NOT NULL,
	"took_spare" boolean,
	"price" jsonb,
	"done_by" uuid,
	"note" text,
	"photo" text,
	"deleted" boolean NOT NULL,
	"stamps" jsonb NOT NULL,
	CONSTRAINT "replacements_pk" PRIMARY KEY("home_id","id"),
	CONSTRAINT "replacements_consumable_fk" FOREIGN KEY ("home_id","consumable_id") REFERENCES "consumables"("home_id","id")
);
--> statement-breakpoint
CREATE TABLE "coefficients" (
	"home_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"name" text NOT NULL,
	"factor" double precision NOT NULL,
	"scope" text NOT NULL,
	"deleted" boolean NOT NULL,
	"stamps" jsonb NOT NULL,
	CONSTRAINT "coefficients_pk" PRIMARY KEY("home_id","id"),
	CONSTRAINT "coefficients_home_fk" FOREIGN KEY ("home_id") REFERENCES "homes"("id")
);
--> statement-breakpoint
CREATE TABLE "labels" (
	"home_id" uuid NOT NULL,
	"token" text NOT NULL,
	"node_id" uuid NOT NULL,
	"printed_on" date NOT NULL,
	"deleted" boolean NOT NULL,
	"stamps" jsonb NOT NULL,
	CONSTRAINT "labels_pk" PRIMARY KEY("home_id","token"),
	CONSTRAINT "labels_node_fk" FOREIGN KEY ("home_id","node_id") REFERENCES "nodes"("home_id","id")
);
--> statement-breakpoint
CREATE TABLE "applied_ops" (
	"home_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"applied_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "applied_ops_pk" PRIMARY KEY("home_id","id"),
	CONSTRAINT "applied_ops_home_fk" FOREIGN KEY ("home_id") REFERENCES "homes"("id")
);
