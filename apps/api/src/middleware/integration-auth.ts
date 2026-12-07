import type { NextFunction, Request, Response } from "express";
import {
  integrationOAuthService,
  OAuthError,
  type IntegrationScope,
} from "../services/integration-oauth.service";

declare global {
  namespace Express {
    interface Request {
      /** Set by requireIntegrationToken for calls from an integration client (HRIS). */
      integrationClient?: { clientId: string; scopes: string[] };
    }
  }
}

/** Sends an OAuth error body; Bearer errors also get the RFC 6750 WWW-Authenticate header. */
export function sendOAuthError(res: Response, error: OAuthError, bearer = false) {
  if (bearer && error.status === 401) {
    res.setHeader("WWW-Authenticate", `Bearer realm="career-portal", error="${error.error}"`);
  }
  res.setHeader("Cache-Control", "no-store");
  return res.status(error.status).json({ error: error.error, error_description: error.message });
}

/** 503 until HRIS_CLIENT_ID and HRIS_CLIENT_SECRET are configured. */
export function requireIntegrationEnabled(_req: Request, res: Response, next: NextFunction) {
  if (integrationOAuthService.enabled) return next();
  return res.status(503).json({
    error: "temporarily_unavailable",
    error_description: "The HRIS integration is not configured on this server",
  });
}

/** Requires a valid integration Bearer token that carries `scope`. */
export function requireIntegrationToken(scope: IntegrationScope) {
  return (req: Request, res: Response, next: NextFunction) => {
    const header = req.headers.authorization ?? "";
    const token = /^Bearer\s+/i.test(header) ? header.replace(/^Bearer\s+/i, "").trim() : "";
    if (!token) {
      res.setHeader("WWW-Authenticate", 'Bearer realm="career-portal"');
      return res.status(401).json({ error: "invalid_request", error_description: "A Bearer access token is required" });
    }
    try {
      const client = integrationOAuthService.verifyToken(token);
      if (!client.scopes.includes(scope)) {
        return sendOAuthError(res, new OAuthError(403, "insufficient_scope", `The access token lacks the "${scope}" scope`), true);
      }
      req.integrationClient = client;
      return next();
    } catch (error) {
      if (error instanceof OAuthError) return sendOAuthError(res, error, true);
      return next(error);
    }
  };
}
