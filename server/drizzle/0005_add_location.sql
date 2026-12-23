CREATE TABLE "location" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "location_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"place_key" varchar(32) NOT NULL,
	"country_code" varchar(2) NOT NULL,
	"country" varchar(100) NOT NULL,
	"state_code" varchar(10),
	"state" varchar(100),
	"city_id" integer,
	"city" varchar(80),
	"latitude" double precision NOT NULL,
	"longitude" double precision NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "location_place_key_unique" UNIQUE("place_key")
);
--> statement-breakpoint
ALTER TABLE "restaurant" ALTER COLUMN "city" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "app_user" ADD COLUMN "location_id" bigint;--> statement-breakpoint
ALTER TABLE "restaurant" ADD COLUMN "location_id" bigint;--> statement-breakpoint
CREATE INDEX "location_country_state_idx" ON "location" USING btree ("country_code","state_code");--> statement-breakpoint
CREATE INDEX "location_city_id_idx" ON "location" USING btree ("city_id");--> statement-breakpoint
ALTER TABLE "app_user" ADD CONSTRAINT "app_user_location_id_location_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."location"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "restaurant" ADD CONSTRAINT "restaurant_location_id_location_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."location"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "app_user_location_id_idx" ON "app_user" USING btree ("location_id");--> statement-breakpoint
CREATE INDEX "restaurant_location_id_idx" ON "restaurant" USING btree ("location_id");