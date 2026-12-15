import express, { Router, type NextFunction, type Request, type Response, type Router as RouterType } from "express";
import { integrationOAuthController } from "../controllers/integration-oauth.controller";
import { hrisIntegrationController } from "../controllers/hris-integration.controller";
import { requireIntegrationEnabled, requireIntegrationToken } from "../middleware/integration-auth";

/**
 * Server-to-server API for HRIS, mounted at /api/integrations. Business endpoints need an
 * OAuth 2.0 client-credentials access token.
 */
export const integrationsRoutes: RouterType = Router();
integrationsRoutes.use(requireIntegrationEnabled);

integrationsRoutes.post(
  "/oauth/token",
  express.urlencoded({ extended: false, limit: "10kb" }),
  express.json({ limit: "10kb" }),
  integrationOAuthController.token,
);

// HRIS sends its whole catalog (up to 5000 positions) in one call.
integrationsRoutes.post(
  "/hris/positions/sync",
  requireIntegrationToken("positions:write"),
  express.json({ limit: "2mb" }),
  hrisIntegrationController.syncPositions,
);

// HRIS sends requisitions (up to 5000) to create or update by code.
integrationsRoutes.post(
  "/hris/requisitions/sync",
  requireIntegrationToken("requisitions:write"),
  express.json({ limit: "2mb" }),
  hrisIntegrationController.syncRequisitions,
);

// HRIS reads candidates by Ngày nộp, page by page.
integrationsRoutes.get(
  "/hris/candidates",
  requireIntegrationToken("candidates:read"),
  hrisIntegrationController.listCandidates,
);

// HRIS sends the codes of candidates it has received (up to 5000): each found one gets
// Trạng thái kết nối API = Thành công.
integrationsRoutes.post(
  "/hris/candidates/connection-status/sync",
  requireIntegrationToken("candidates:write"),
  express.json({ limit: "2mb" }),
  hrisIntegrationController.syncCandidateConnectionStatus,
);

// Body parser errors as JSON instead of Express's HTML error page.
integrationsRoutes.use((error: unknown, _req: Request, res: Response, next: NextFunction) => {
  const type = typeof error === "object" && error !== null && "type" in error ? error.type : undefined;
  if (type === "entity.too.large") {
    return res.status(413).json({ success: false, code: "PAYLOAD_TOO_LARGE", error: "Request body is too large" });
  }
  if (type === "entity.parse.failed") {
    return res.status(400).json({ success: false, code: "VALIDATION_ERROR", error: "Request body is not valid JSON" });
  }
  return next(error);
});

export default integrationsRoutes;
