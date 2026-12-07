import type { Request, Response } from "express";
import { HrisPositionSyncSchema } from "@career-portal/types";
import { hrisPositionSyncService } from "../services/hris-position-sync.service";

export const hrisIntegrationController = {
  /** POST /api/integrations/hris/positions/sync — HRIS Chức danh into Danh mục > Vị trí. */
  async syncPositions(req: Request, res: Response) {
    const validation = HrisPositionSyncSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        code: "VALIDATION_ERROR",
        error: validation.error.issues[0]?.message ?? "Invalid request body",
      });
    }
    try {
      const summary = await hrisPositionSyncService.syncPositions(validation.data.items);
      console.info(
        `[integrations] position sync by ${req.integrationClient?.clientId ?? "unknown"} from ${req.ip}: ` +
          `total ${summary.total}, created ${summary.created}, existing ${summary.existing}, failed ${summary.failed}`,
      );
      return res.json({ success: true, data: summary });
    } catch (error) {
      console.error("POST /api/integrations/hris/positions/sync error:", error);
      return res.status(500).json({ success: false, code: "INTERNAL_ERROR", error: "Failed to sync positions" });
    }
  },
};
