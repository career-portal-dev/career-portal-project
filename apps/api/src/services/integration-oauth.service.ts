import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { env } from "../config/env";

/** Scopes an integration client can be granted. */
export const INTEGRATION_SCOPES = [
  "positions:write",
  "requisitions:write",
  "candidates:read",
  "candidates:write",
] as const;
export type IntegrationScope = (typeof INTEGRATION_SCOPES)[number];

const INTEGRATION_TOKEN_PURPOSE = "integration";
const INTEGRATION_AUDIENCE = "career-portal-integrations";

export type IntegrationClient = { clientId: string; scopes: IntegrationScope[] };

/** OAuth 2.0 error (RFC 6749 §5.2 / RFC 6750 §3.1) with its HTTP status. */
export class OAuthError extends Error {
  constructor(
    readonly status: number,
    readonly error: string,
    description: string,
  ) {
    super(description);
  }
}

function sha256(value: string): Buffer {
  return crypto.createHash("sha256").update(value, "utf8").digest();
}

/** Constant-time string comparison (hashing first so different lengths do not leak). */
function safeEqual(a: string, b: string): boolean {
  return crypto.timingSafeEqual(sha256(a), sha256(b));
}

export class IntegrationOAuthService {
  /** True when HRIS client credentials are configured. */
  get enabled(): boolean {
    return Boolean(env.hris.clientId && env.hris.clientSecret);
  }

  /** Checks client credentials; throws invalid_client on any mismatch. */
  authenticateClient(clientId: string, clientSecret: string): IntegrationClient {
    const idMatches = safeEqual(clientId, env.hris.clientId);
    const secretMatches = safeEqual(clientSecret, env.hris.clientSecret);
    if (!this.enabled || !idMatches || !secretMatches) {
      throw new OAuthError(401, "invalid_client", "Client authentication failed");
    }
    return { clientId: env.hris.clientId, scopes: [...INTEGRATION_SCOPES] };
  }

  /** Requested scopes (space-separated); all of the client's scopes when none are requested. */
  resolveScopes(client: IntegrationClient, requested: string | undefined): IntegrationScope[] {
    const names = (requested ?? "").split(" ").filter(Boolean);
    if (names.length === 0) return client.scopes;
    const granted = names.filter((name): name is IntegrationScope => client.scopes.includes(name as IntegrationScope));
    if (granted.length !== names.length) {
      throw new OAuthError(400, "invalid_scope", "The requested scope is invalid or not allowed");
    }
    return [...new Set(granted)];
  }

  issueToken(client: IntegrationClient, scopes: IntegrationScope[]) {
    const accessToken = jwt.sign(
      { purpose: INTEGRATION_TOKEN_PURPOSE, scope: scopes.join(" ") },
      env.jwtSecret,
      {
        algorithm: "HS256",
        expiresIn: env.hris.tokenTtlSeconds,
        issuer: env.jwtIssuer,
        audience: INTEGRATION_AUDIENCE,
        subject: client.clientId,
      },
    );
    return {
      access_token: accessToken,
      token_type: "Bearer",
      expires_in: env.hris.tokenTtlSeconds,
      scope: scopes.join(" "),
    };
  }

  /** Verifies an integration access token and returns its client id and scopes. */
  verifyToken(token: string): { clientId: string; scopes: string[] } {
    let payload: jwt.JwtPayload | string;
    try {
      payload = jwt.verify(token, env.jwtSecret, {
        algorithms: ["HS256"],
        issuer: env.jwtIssuer,
        audience: INTEGRATION_AUDIENCE,
      });
    } catch (error) {
      const expired = error instanceof jwt.TokenExpiredError;
      throw new OAuthError(401, "invalid_token", expired ? "The access token expired" : "The access token is invalid");
    }
    if (
      typeof payload === "string" ||
      payload.purpose !== INTEGRATION_TOKEN_PURPOSE ||
      typeof payload.sub !== "string" ||
      // A token stops working once the configured client changes.
      !this.enabled ||
      payload.sub !== env.hris.clientId
    ) {
      throw new OAuthError(401, "invalid_token", "The access token is invalid");
    }
    const scopes = typeof payload.scope === "string" ? payload.scope.split(" ").filter(Boolean) : [];
    return { clientId: payload.sub, scopes };
  }
}

export const integrationOAuthService = new IntegrationOAuthService();
