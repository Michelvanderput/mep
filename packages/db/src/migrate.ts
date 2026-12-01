import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

const url = process.env.EU_DATABASE_URL ?? process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL ontbreekt");

const client = postgres(url, { max: 1 });
await migrate(drizzle(client), {
  migrationsFolder: new URL("../drizzle", import.meta.url).pathname,
});
await client.end();
console.log("Migraties uitgevoerd.");
