export interface Config {
  adminUrl: string;
  production: boolean;
  loginTokenTtlMs: number;
  sessionTtlMs: number;
  /** Geheim voor de dagelijkse opruim-cron; zonder dit is /cron/cleanup uitgeschakeld. */
  cronSecret?: string;
  /** Regio van de Vercel-functie (bv. "iad1", "fra1"), alleen informatief. */
  functionRegion: string | null;
  /** Zout voor het hashen van IP-adressen (misbruikbeperking). Zet IP_HASH_SALT in productie. */
  ipHashSalt: string;
  /** Superadmin moet 2FA hebben om iets te mogen. Zet REQUIRE_2FA_SUPERADMIN=1 in productie. */
  require2faSuperadmin: boolean;
  /** Sleutel waarmee TOTP-geheimen versleuteld worden (MFA_ENCRYPTION_KEY). */
  mfaKey: string;
  /** Regio van de database, afgeleid van de host van DATABASE_URL (bv. "eu-central-1"). */
  databaseRegion: string | null;
}

/** Haalt de regio uit een Neon-host zoals `ep-xxx-pooler.eu-central-1.aws.neon.tech`. */
export function databaseRegionFromUrl(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const host = new URL(url).hostname;
    return /\.([a-z]{2}-[a-z]+-\d)\.(?:aws|azure)\.neon\.tech$/.exec(host)?.[1] ?? null;
  } catch {
    return null;
  }
}

const EU_FUNCTION_REGIONS = ["fra", "arn", "cdg", "lhr", "dub"];

/** Staat dit in de EU? null = onbekend. */
export function isEuFunctionRegion(region: string | null): boolean | null {
  if (!region) return null;
  return EU_FUNCTION_REGIONS.some((p) => region.startsWith(p));
}
export function isEuDatabaseRegion(region: string | null): boolean | null {
  if (!region) return null;
  return region.startsWith("eu-");
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    adminUrl: (env.ADMIN_URL ?? "http://localhost:3000").replace(/\/$/, ""),
    production: env.NODE_ENV === "production",
    loginTokenTtlMs: 15 * 60 * 1000,
    sessionTtlMs: 30 * 24 * 60 * 60 * 1000,
    cronSecret: env.CRON_SECRET,
    functionRegion: env.VERCEL_REGION ?? null,
    ipHashSalt: env.IP_HASH_SALT ?? env.CRON_SECRET ?? "mep-lokaal",
    require2faSuperadmin: ["1", "true"].includes(env.REQUIRE_2FA_SUPERADMIN ?? ""),
    mfaKey: env.MFA_ENCRYPTION_KEY ?? env.CRON_SECRET ?? "mep-lokaal",
    databaseRegion: databaseRegionFromUrl(env.EU_DATABASE_URL ?? env.DATABASE_URL),
  };
}
