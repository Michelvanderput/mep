import { createDb } from "@mep/db";
import { createApp } from "./app";
import { loadConfig } from "./config";
import { consoleMailer, resendMailer } from "./mailer";
import { blobStorage, diskStorage } from "./storage";

/** Bouwt de app uit omgevingsvariabelen. Gedeeld door de lokale server en Vercel. */
export function createRuntime(env: NodeJS.ProcessEnv = process.env) {
  // EU_DATABASE_URL (Neon Frankfurt, via Vercel-integratie met prefix EU) gaat voor op DATABASE_URL.
  const url = env.EU_DATABASE_URL ?? env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL ontbreekt (zie .env.example)");

  if (!env.RESEND_API_KEY && env.NODE_ENV === "production") {
    console.warn(
      "WAARSCHUWING: geen RESEND_API_KEY. Er gaan GEEN e-mails uit (inloglinks en meldingen staan alleen in de logs).",
    );
  }
  if (env.RESEND_API_KEY && !env.MAIL_FROM) {
    console.warn(
      "WAARSCHUWING: MAIL_FROM ontbreekt; mails gaan uit naam van een voorbeeldadres en worden geweigerd.",
    );
  }
  const mailer = env.RESEND_API_KEY
    ? resendMailer(env.RESEND_API_KEY, env.MAIL_FROM ?? "Mis en place <no-reply@example.nl>")
    : consoleMailer;

  const storage = env.BLOB_READ_WRITE_TOKEN
    ? blobStorage(env.BLOB_READ_WRITE_TOKEN)
    : diskStorage(env.MEDIA_DIR ?? ".media");

  return createApp({ db: createDb(url), mailer, config: loadConfig(env), storage });
}
