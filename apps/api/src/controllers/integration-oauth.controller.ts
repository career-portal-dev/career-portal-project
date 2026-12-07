import type { Request, Response } from "express";
import { integrationOAuthService, OAuthError } from "../services/integration-oauth.service";
import { sendOAuthError } from "../middleware/integration-auth";

const MAX_FAILURES = 10;
const FAILURE_WINDOW_MS = 60_000;
/** Failed client authentications per IP in the current window. */
const failures = new Map<string, { count: number; resetAt: number }>();

function failureEntry(ip: string) {
  const now = Date.now();
  const entry = failures.get(ip);
  if (entry && entry.resetAt > now) return entry;
  // Drop expired entries now and then so the map does not grow without bound.
  if (failures.size > 1000) {
    for (const [key, value] of failures) if (value.resetAt <= now) failures.delete(key);
  }
  const fresh = { count: 0, resetAt: now + FAILURE_WINDOW_MS };
  failures.set(ip, fresh);
  return fresh;
}

function bodyString(body: unknown, key: string): string | undefined {
  if (!body || typeof body !== "object") return undefined;
  const value = (body as Record<string, unknown>)[key];
  return typeof value === "string" ? value : undefined;
}

/** Client credentials from HTTP Basic (RFC 6749 §2.3.1, form-encoded parts) or the request body. */
function readClientCredentials(req: Request): { clientId: string; clientSecret: string } {
  const header = req.headers.authorization ?? "";
  if (/^Basic\s+/i.test(header)) {
    const decoded = Buffer.from(header.replace(/^Basic\s+/i, "").trim(), "base64").toString("utf8");
    const separator = decoded.indexOf(":");
    if (separator < 0) throw new OAuthError(401, "invalid_client", "Malformed Basic authorization header");
    try {
      const decode = (part: string) => decodeURIComponent(part.replace(/\+/g, " "));
      return { clientId: decode(decoded.slice(0, separator)), clientSecret: decode(decoded.slice(separator + 1)) };
    } catch {
      throw new OAuthError(401, "invalid_client", "Malformed Basic authorization header");
    }
  }
  const clientId = bodyString(req.body, "client_id");
  const clientSecret = bodyString(req.body, "client_secret");
  if (!clientId || !clientSecret) throw new OAuthError(401, "invalid_client", "Client credentials are required");
  return { clientId, clientSecret };
}

export const integrationOAuthController = {
  /** POST /api/integrations/oauth/token — OAuth 2.0 client credentials grant. */
  token(req: Request, res: Response) {
    const ip = req.ip ?? "unknown";
    const entry = failureEntry(ip);
    if (entry.count >= MAX_FAILURES) {
      res.setHeader("Retry-After", String(Math.ceil((entry.resetAt - Date.now()) / 1000)));
      return res.status(429).json({ error: "slow_down", error_description: "Too many failed attempts, try again later" });
    }
    try {
      const grantType = bodyString(req.body, "grant_type");
      if (grantType !== "client_credentials") {
        throw new OAuthError(400, "unsupported_grant_type", "grant_type must be client_credentials");
      }
      let client;
      try {
        const { clientId, clientSecret } = readClientCredentials(req);
        client = integrationOAuthService.authenticateClient(clientId, clientSecret);
      } catch (error) {
        entry.count++;
        console.warn(`[integrations] client authentication failed from ${ip}`);
        if (error instanceof OAuthError) res.setHeader("WWW-Authenticate", 'Basic realm="career-portal"');
        throw error;
      }
      const scopes = integrationOAuthService.resolveScopes(client, bodyString(req.body, "scope"));
      const token = integrationOAuthService.issueToken(client, scopes);
      console.info(`[integrations] issued token to ${client.clientId} from ${ip} (scope: ${token.scope})`);
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Pragma", "no-cache");
      return res.json(token);
    } catch (error) {
      if (error instanceof OAuthError) return sendOAuthError(res, error);
      console.error("POST /api/integrations/oauth/token error:", error);
      return res.status(500).json({ error: "server_error", error_description: "Failed to issue a token" });
    }
  },
};
