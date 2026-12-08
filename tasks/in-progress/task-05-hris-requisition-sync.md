# Task-05: API đồng bộ Yêu cầu tuyển dụng từ HRIS

## Status: in-progress

## Mô tả
HRIS chủ động gọi API của Website Tuyển dụng để đẩy **Yêu cầu tuyển dụng** sang bảng `requisitions`
(trang Tin tuyển dụng > Yêu cầu tuyển dụng), đối chiếu theo **Mã (Code)**. Cùng cấu trúc với API đồng bộ
Chức danh (task-04): OAuth 2.0 client credentials, `{ items: [...] }`, kết quả theo từng dòng.

## Quyết định đã chốt
| # | Nội dung | Quyết định |
|---|---|---|
| 1 | Mã phiếu đã có | **Cập nhật** theo HRIS: tên, Vị trí, hạn, trạng thái (ghi đè chỉnh sửa trên admin) |
| 2 | Mã Vị trí chưa có trong Danh mục > Vị trí | **Vẫn lưu** phiếu, để trống Vị trí, trả `warning: "POSITION_NOT_FOUND"` |

## Thiết kế API
```
POST /api/integrations/hris/requisitions/sync
Authorization: Bearer <access_token>      # token có scope requisitions:write
Content-Type: application/json

{ "items": [ { "code": "YC2026-001", "name": "...", "positionCode": "CD001",
               "deadline": "2026-12-31", "status": "Approved" } ] }
```
- `code` (bắt buộc, `TAXONOMY_CODE_PATTERN`), `status` (bắt buộc, tên enum `RequisitionStatus`, không phân biệt hoa thường).
- `name` (≤ 300 ký tự), `positionCode`, `deadline` (`YYYY-MM-DD`, chấp nhận kèm giờ, chỉ lấy ngày):
  trống/`null` thì xóa giá trị trên website (HRIS là nguồn dữ liệu chính).
- Tối đa 5000 dòng, body ≤ 2 MB.
- Kết quả: `created` | `updated` | `unchanged` | `failed`; `reason`: `INVALID_CODE`, `INVALID_NAME`,
  `INVALID_POSITION_CODE`, `INVALID_DEADLINE`, `INVALID_STATUS`, `DUPLICATE_IN_REQUEST`.
- Phiếu đã xóa mềm không tính là đang có: mã cũ được đổi thành `<code>~deleted-xxxx`, rồi tạo phiếu mới.
- Ghi `usercreate_at` / `userupdated_at = "hris_sync"`. API không xóa phiếu nào.

## Đã làm
- `packages/types/src/requisition.ts`: `REQUISITION_STATUSES` dùng chung cho API, web và đồng bộ (trước đó API và web mỗi bên một bản).
- `packages/types/src/hris-sync.ts`: `HrisRequisitionSyncSchema`, `parseHrisRequisition`.
- `apps/api/src/services/hris-requisition-sync.service.ts`, `syncRequisitions` trong `hris-integration.controller.ts`,
  route trong `integrations.routes.ts`, scope `requisitions:write` trong `integration-oauth.service.ts`.
- Mục "Tích hợp HRIS" trong `scripts/deploy/iis/README.md`.

## Kiểm thử thủ công
- [x] Token chỉ có `positions:write` gọi API phiếu → 403 `insufficient_scope`.
- [x] Mã mới → `created`; DB lưu đúng tên, Vị trí, hạn, trạng thái, `hris_sync`.
- [ ] Kiểm tra trên trang admin Yêu cầu tuyển dụng (chưa xem giao diện).
- [x] Gửi lại y nguyên → `unchanged`; đổi trạng thái/hạn → `updated`.
- [x] `positionCode` không có → lưu với Vị trí trống + `POSITION_NOT_FOUND`.
- [x] Trạng thái sai, ngày sai, mã sai, trùng trong lô → lỗi đúng dòng.
- [x] Xóa phiếu trên admin rồi sync lại → tạo phiếu mới.
- [x] 5001 dòng → 400.

## Definition of Done
- [x] Endpoint hoạt động theo đặc tả.
- [x] `bun run typecheck` và `bun run build` pass.
- [x] Đạt checklist kiểm thử thủ công.
- [ ] Tài liệu tích hợp đã gửi cho đội HRIS.

## Ưu tiên: High
