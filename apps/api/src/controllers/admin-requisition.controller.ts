import type { Request, Response } from "express";
import { REQUISITION_NAME_MAX_LENGTH } from "@career-portal/types";
import { adminRequisitionService } from "../services/admin-requisition.service";
import {
  REQUISITION_STATUSES,
  type AdminRequisitionInput,
  type AdminRequisitionListQuery,
  type RequisitionStatus,
} from "../types/admin-requisition.types";

const MAX_NAME_LENGTH = REQUISITION_NAME_MAX_LENGTH;

function isStatus(value: unknown): value is RequisitionStatus {
  return typeof value === "string" && (REQUISITION_STATUSES as readonly string[]).includes(value);
}

function parsePositiveInteger(value: unknown, field: string): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) throw new Error(`${field} must be a positive integer`);
  return parsed;
}

/** Optional text: missing, null or blank → null. */
function optionalText(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") throw new Error("INVALID_INPUT");
  return value.trim() || null;
}

function parseInput(body: unknown): AdminRequisitionInput {
  const raw = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const requisitionname = optionalText(raw.requisitionname);
  if (requisitionname && requisitionname.length > MAX_NAME_LENGTH) throw new Error("NAME_TOO_LONG");
  const status = raw.status === undefined ? "Waiting" : raw.status;
  if (!isStatus(status)) throw new Error("INVALID_STATUS");
  return {
    requisitionname,
    positionId: optionalText(raw.positionId),
    deadline: optionalText(raw.deadline),
    status,
  };
}

const ERRORS: Record<string, { status: number; message: string }> = {
  REQUISITION_NOT_FOUND: { status: 404, message: "Requisition not found" },
  INVALID_STATUS: { status: 400, message: "Invalid requisition status" },
  INVALID_POSITION: { status: 400, message: "Invalid positionId: not a position taxonomy" },
  INVALID_DEADLINE: { status: 400, message: "Invalid deadline: expected YYYY-MM-DD" },
  NAME_TOO_LONG: { status: 400, message: `requisitionname must be at most ${MAX_NAME_LENGTH} characters` },
  INVALID_INPUT: { status: 400, message: "Invalid request body" },
};

function sendError(res: Response, route: string, error: unknown) {
  console.error(`${route} error:`, error);
  const message = error instanceof Error ? error.message : "";
  const known = ERRORS[message];
  if (known) return res.status(known.status).json({ success: false, error: known.message });
  if (message.includes("must be a positive integer")) {
    return res.status(400).json({ success: false, error: message });
  }
  return res.status(500).json({ success: false, error: message || "Request failed" });
}

export class AdminRequisitionController {
  constructor() {
    this.getPaginated = this.getPaginated.bind(this);
    this.getOne = this.getOne.bind(this);
    this.create = this.create.bind(this);
    this.update = this.update.bind(this);
    this.delete = this.delete.bind(this);
  }

  async getPaginated(req: Request, res: Response) {
    try {
      const status = req.query.status;
      if (status !== undefined && !isStatus(status)) throw new Error("INVALID_STATUS");
      const query: AdminRequisitionListQuery = {
        page: parsePositiveInteger(req.query.page, "page"),
        limit: parsePositiveInteger(req.query.limit, "limit"),
        search: typeof req.query.search === "string" ? req.query.search : undefined,
        status,
      };
      const result = await adminRequisitionService.findMany(query);
      return res.json({ success: true, data: result, meta: result });
    } catch (error) {
      return sendError(res, "GET /api/admin/requisitions", error);
    }
  }

  async getOne(req: Request, res: Response) {
    try {
      return res.json({ success: true, data: await adminRequisitionService.findOne(req.params.id) });
    } catch (error) {
      return sendError(res, "GET /api/admin/requisitions/:id", error);
    }
  }

  async create(req: Request, res: Response) {
    try {
      const result = await adminRequisitionService.createRequisition(parseInput(req.body), req.user?.id ?? "");
      return res.status(201).json({ success: true, data: result });
    } catch (error) {
      return sendError(res, "POST /api/admin/requisitions", error);
    }
  }

  async update(req: Request, res: Response) {
    try {
      const result = await adminRequisitionService.updateRequisition(
        req.params.id,
        parseInput(req.body),
        req.user?.id ?? "",
      );
      return res.json({ success: true, data: result });
    } catch (error) {
      return sendError(res, "PUT /api/admin/requisitions/:id", error);
    }
  }

  async delete(req: Request, res: Response) {
    try {
      await adminRequisitionService.remove(req.params.id, req.user?.id ?? undefined);
      return res.json({ success: true, data: { id: req.params.id, deleted: true } });
    } catch (error) {
      return sendError(res, "DELETE /api/admin/requisitions/:id", error);
    }
  }
}

export const adminRequisitionController = new AdminRequisitionController();
