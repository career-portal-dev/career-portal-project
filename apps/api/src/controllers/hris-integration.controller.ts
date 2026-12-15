import type { Request, Response } from "express";
import {
  HrisCandidateQuerySchema,
  HrisCandidateStatusSyncSchema,
  HrisPositionSyncSchema,
  HrisRequisitionSyncSchema,
} from "@career-portal/types";
import { hrisCandidateStatusSyncService } from "../services/hris-candidate-status-sync.service";
import { hrisCandidateExportService } from "../services/hris-candidate-export.service";
import { hrisPositionSyncService } from "../services/hris-position-sync.service";
import { hrisRequisitionSyncService } from "../services/hris-requisition-sync.service";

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

  /** POST /api/integrations/hris/requisitions/sync — HRIS requisitions, created or updated by code. */
  async syncRequisitions(req: Request, res: Response) {
    const validation = HrisRequisitionSyncSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        code: "VALIDATION_ERROR",
        error: validation.error.issues[0]?.message ?? "Invalid request body",
      });
    }
    try {
      const summary = await hrisRequisitionSyncService.syncRequisitions(validation.data.items);
      console.info(
        `[integrations] requisition sync by ${req.integrationClient?.clientId ?? "unknown"} from ${req.ip}: ` +
          `total ${summary.total}, created ${summary.created}, updated ${summary.updated}, ` +
          `unchanged ${summary.unchanged}, failed ${summary.failed}`,
      );
      return res.json({ success: true, data: summary });
    } catch (error) {
      console.error("POST /api/integrations/hris/requisitions/sync error:", error);
      return res.status(500).json({ success: false, code: "INTERNAL_ERROR", error: "Failed to sync requisitions" });
    }
  },

  /**
   * POST /api/integrations/hris/candidates/connection-status/sync — candidate codes HRIS has
   * received; each one found gets Trạng thái kết nối API = Thành công.
   */
  async syncCandidateConnectionStatus(req: Request, res: Response) {
    const validation = HrisCandidateStatusSyncSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        code: "VALIDATION_ERROR",
        error: validation.error.issues[0]?.message ?? "Invalid request body",
      });
    }
    try {
      const summary = await hrisCandidateStatusSyncService.markConnected(validation.data.items);
      console.info(
        `[integrations] candidate connection status by ${req.integrationClient?.clientId ?? "unknown"} from ${req.ip}: ` +
          `total ${summary.total}, updated ${summary.updated}, unchanged ${summary.unchanged}, failed ${summary.failed}`,
      );
      return res.json({ success: true, data: summary });
    } catch (error) {
      console.error("POST /api/integrations/hris/candidates/connection-status/sync error:", error);
      return res
        .status(500)
        .json({ success: false, code: "INTERNAL_ERROR", error: "Failed to update candidate connection status" });
    }
  },

  /** GET /api/integrations/hris/candidates — candidates by Ngày nộp (fromDate..toDate), paged. */
  async listCandidates(req: Request, res: Response) {
    const validation = HrisCandidateQuerySchema.safeParse(req.query);
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        code: "VALIDATION_ERROR",
        error: validation.error.issues[0]?.message ?? "Invalid query",
      });
    }
    try {
      const siteOrigin = `${req.protocol}://${req.get("host")}`;
      const result = await hrisCandidateExportService.listByAppliedDate(validation.data, siteOrigin);
      console.info(
        `[integrations] candidate list by ${req.integrationClient?.clientId ?? "unknown"} from ${req.ip}: ` +
          `${result.fromDate}..${result.toDate} page ${result.page}, ${result.items.length} of ${result.total}`,
      );
      return res.json({ success: true, data: result });
    } catch (error) {
      console.error("GET /api/integrations/hris/candidates error:", error);
      return res.status(500).json({ success: false, code: "INTERNAL_ERROR", error: "Failed to list candidates" });
    }
  },
};
