import "dotenv/config";

const isProduction = process.env.NODE_ENV === "production";
const jwtSecret = process.env.JWT_SECRET?.trim();

if (isProduction && (!jwtSecret || Buffer.byteLength(jwtSecret, "utf8") < 32)) {
  throw new Error("JWT_SECRET must be configured with at least 32 bytes in production");
}

if (!jwtSecret) {
  console.warn("JWT_SECRET is not configured; using a development-only secret");
}

export const env = {
  isProduction,
  jwtSecret: jwtSecret || "career-portal-development-secret-change-me",
  jwtIssuer: process.env.JWT_ISSUER?.trim() || "career-portal-api",
  jwtAccessTtl: process.env.JWT_ACCESS_TTL || "15m",
  jwtRefreshTtlDays: parsePositiveInteger(process.env.JWT_REFRESH_TTL_DAYS, 7),
  clientUrl: process.env.CLIENT_URL || "http://localhost:5173",
  hris: {
    /** OAuth client credentials of HRIS; the integration is off when either is empty. */
    clientId: process.env.HRIS_CLIENT_ID?.trim() || "",
    clientSecret: process.env.HRIS_CLIENT_SECRET?.trim() || "",
    tokenTtlSeconds: parseDurationSeconds(process.env.HRIS_TOKEN_TTL, 3600),
  },
} as const;

if (isProduction && env.hris.clientSecret && Buffer.byteLength(env.hris.clientSecret, "utf8") < 32) {
  console.warn("HRIS_CLIENT_SECRET should be at least 32 characters");
}

/** "3600", "90s", "15m", "1h" or "1d" as seconds; the fallback for anything else. */
function parseDurationSeconds(value: string | undefined, fallback: number): number {
  const match = value?.trim().match(/^(\d+)\s*([smhd]?)$/i);
  if (!match) return fallback;
  const unit = { "": 1, s: 1, m: 60, h: 3600, d: 86400 }[match[2]!.toLowerCase() as "" | "s" | "m" | "h" | "d"];
  const seconds = Number(match[1]) * unit;
  return seconds > 0 ? seconds : fallback;
}

function parsePositiveInteger(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}
