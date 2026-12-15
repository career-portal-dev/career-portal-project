# Task-07: API cập nhật Trạng thái kết nối API của Ứng viên từ HRIS

## Status: in-progress

## Mô tả
HRIS gọi API của Website Tuyển dụng, gửi danh sách **mã ứng viên** đã nhận. Ứng viên có mã đó được cập nhật
**Trạng thái kết nối API** (`Candidate.externalStatus`) thành **Thành công** (`SUCCESS`).
Cùng cấu trúc với API đồng bộ Yêu cầu tuyển dụng (task-05): OAuth 2.0 client credentials, `{ items: [...] }`, kết quả theo từng dòng.

## Thiết kế API
```
POST /api/integrations/hris/candidates/connection-status/sync
Authorization: Bearer <access_token>      # token có scope candidates:write
Content-Type: application/json

{ "items": [ { "code": "CAND-1796633373633" } ] }
```
- `code` (bắt buộc, 1–100 ký tự sau khi bỏ khoảng trắng hai đầu, phân biệt hoa thường). Tối đa 5000 dòng, body ≤ 2 MB.
- Kết quả: `updated` (chuyển thành Thành công), `unchanged` (đã là Thành công), `failed` với `reason`:
  `INVALID_CODE`, `DUPLICATE_IN_REQUEST`, `CANDIDATE_NOT_FOUND` (không có mã, hoặc ứng viên đã xóa mềm).
- Ghi `userupdated_at = "hris_sync"`. Không đổi trường nào khác, không chuyển trạng thái về Thất bại.

## Đã làm
- `packages/types/src/hris-sync.ts`: `HrisCandidateStatusSyncSchema`, `parseHrisCandidateCode`.
- `apps/api/src/services/hris-candidate-status-sync.service.ts`, `syncCandidateConnectionStatus` trong
  `hris-integration.controller.ts`, route trong `integrations.routes.ts`, scope `candidates:write`.
- Mục 5 trong `scripts/deploy/iis/README.md`.

## Kiểm thử thủ công
- [x] Token chỉ có `candidates:read` → 403 `insufficient_scope`.
- [x] Không có `items`, `items` rỗng, JSON hỏng, 5001 dòng → 400.
- [x] Lô hỗn hợp: mã có (trạng thái trống) → `updated`; mã đã Thành công → `unchanged`; mã không có → `CANDIDATE_NOT_FOUND`;
  mã lặp → `DUPLICATE_IN_REQUEST`; mã rỗng / không phải chuỗi → `INVALID_CODE`.
- [x] Gửi lại → `unchanged`; DB lưu `externalStatus = SUCCESS`.
- [ ] Kiểm tra cột Trạng thái kết nối API trên trang admin Ứng viên.

## Definition of Done
- [x] Endpoint hoạt động theo đặc tả.
- [x] `bun run typecheck` và `bun run build` pass.
- [x] Đạt checklist kiểm thử API.
- [ ] Tài liệu tích hợp đã gửi cho đội HRIS.

## Ưu tiên: High
