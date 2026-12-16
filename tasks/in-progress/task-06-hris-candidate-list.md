# Task-06: API lấy danh sách Ứng viên cho HRIS

## Status: in-progress

## Mô tả
HRIS gọi API của Website Tuyển dụng để lấy danh sách **Ứng viên** theo khoảng **Ngày nộp** (từ ngày – đến ngày).
Cùng cấu trúc với API đồng bộ Chức danh / Yêu cầu tuyển dụng (task-04, task-05): OAuth 2.0 client credentials,
route dưới `/api/integrations/hris`, kết quả `{ success, data }`. Các trường liên kết Danh mục trả về **mã trong danh mục**.

## Thiết kế API
```
GET /api/integrations/hris/candidates?fromDate=2026-12-01&toDate=2026-12-31&page=1&pageSize=100
Authorization: Bearer <access_token>      # token có scope candidates:read
```
- `fromDate`, `toDate` (bắt buộc, `YYYY-MM-DD`, lấy cả hai ngày, theo giờ Việt Nam UTC+7); `toDate` ≥ `fromDate`.
- `page` (mặc định 1), `pageSize` (mặc định 100, tối đa 1000). Sắp xếp theo `appliedAt`, rồi `code`.
- Trả `{ fromDate, toDate, page, pageSize, total, totalPages, items }`.
- Mỗi ứng viên: thông tin liên hệ, `gender`, `idNumber`, `dateOfBirth` (`YYYY-MM-DD`), `experienceYears`, `experienceCode` / `educationCode` (mã danh mục),
  `status`, `externalStatus`, `appliedAt`, `hiredAt`, `cvFile`, `coverLetter`, và `job` gồm `code`, `title`,
  `positionCode`, `departmentCode`, `workTypeCode`, `salaryCode`, `locationCodes`, `requisitionCode`.
- Bỏ qua ứng viên đã xóa mềm. Mục danh mục đã xóa mềm vẫn trả mã của nó.
- `cvFile`: tên file CV (bỏ đường dẫn `/uploads/`). `cvUrl`: link tải CV qua `/uploads/<tên file>` sẵn có của website (địa chỉ website = Host mà HRIS gọi), `null` khi không có CV.

## Đã làm
- `packages/types/src/hris-sync.ts`: `HrisCandidateQuerySchema`.
- `apps/api/src/services/hris-candidate-export.service.ts`, `listCandidates` trong `hris-integration.controller.ts`,
  route trong `integrations.routes.ts`, scope `candidates:read` trong `integration-oauth.service.ts`.
- Mục 4 "Lấy danh sách Ứng viên theo Ngày nộp" trong `scripts/deploy/iis/README.md`.

## Kiểm thử thủ công
- [x] Không token → 401; token chỉ có `positions:write` → 403 `insufficient_scope`.
- [x] Thiếu ngày, ngày không tồn tại (2026-02-30), `toDate` < `fromDate`, `pageSize` > 1000, `page` = 0 → 400.
- [x] Lọc đúng theo ngày Việt Nam (ứng viên nộp 2026-08-12 07:00 giờ VN có trong 12/08, không có trong 11/08).
- [x] Phân trang 2 dòng/trang trả đủ 11 ứng viên, không trùng, không sót.
- [x] Trường danh mục trả mã (`experienceCode`, `departmentCode`, `locationCodes`, `positionCode`, `requisitionCode`...).
- [x] `cvUrl` tải được file CV đã nộp (local).
- [ ] Gọi thử `cvUrl` trên server IIS thật (saerec.hris.vn).

## Definition of Done
- [x] Endpoint hoạt động theo đặc tả.
- [x] `bun run typecheck` và `bun run build` pass.
- [x] Đạt checklist kiểm thử thủ công.
- [ ] Tài liệu tích hợp đã gửi cho đội HRIS.

## Ưu tiên: High
