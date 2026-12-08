import { Router, type Router as RouterType } from "express";
import { adminRequisitionController } from "../controllers/admin-requisition.controller";
import { requireAuth, requireRole } from "../middleware/auth";

export const adminRequisitionRoutes: RouterType = Router();
// Same roles as job postings: the page sits under "Tin tuyển dụng".
adminRequisitionRoutes.use(requireAuth, requireRole("ADMIN", "RECRUITER"));

// GET /api/admin/requisitions — danh sách (phân trang, lọc status, tìm theo tên/mã)
adminRequisitionRoutes.get("/", adminRequisitionController.getPaginated);
adminRequisitionRoutes.get("/:id", adminRequisitionController.getOne);
adminRequisitionRoutes.post("/", adminRequisitionController.create);
adminRequisitionRoutes.put("/:id", adminRequisitionController.update);
// DELETE — xoá mềm (isdelete = true)
adminRequisitionRoutes.delete("/:id", adminRequisitionController.delete);

export default adminRequisitionRoutes;
