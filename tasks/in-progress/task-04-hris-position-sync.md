# Task-04: API đồng bộ danh mục Chức danh từ HRIS

## Status: in-progress

## Mô tả
HRIS **chủ động gọi** API của Website Tuyển dụng để đẩy **toàn bộ** danh mục **Chức danh** sang danh mục
**Vị trí** (`taxonomies` với `type = "position"`). Đối chiếu theo **Mã (Code)**:

- Mã chức danh **đã tồn tại** trong danh mục Vị trí → **không tạo mới, không cập nhật tên**.
- Mã chức danh **chưa tồn tại** → **tạo mới** Vị trí với mã, tên tiếng Việt và tên tiếng Anh từ HRIS.

API chỉ thêm mới. Không sửa, không xóa, không ẩn Vị trí nào trên website. Chức danh ngừng dùng trên HRIS
(không còn trong danh sách gửi sang) **không** ảnh hưởng tới website.

## Quyết định đã chốt
| # | Nội dung | Quyết định |
|---|---|---|
| 1 | Chiều gọi | HRIS gọi API của website (push) |
| 2 | Phạm vi mỗi lần gửi | Toàn bộ danh mục Chức danh |
| 3 | Tên tiếng Anh | HRIS có gửi → trường `nameEn` |
| 4 | Mã đã có / chức danh ngừng dùng | Không cập nhật tên; không ẩn trên website |
| 5 | Xác thực | OAuth 2.0 Client Credentials (đã bỏ giới hạn IP theo yêu cầu) |

## Hiện trạng (đã kiểm tra trong code)
- Vị trí lưu ở bảng `taxonomies` (`packages/database/prisma/schema.prisma`): `code` **unique toàn bảng**
  (không riêng theo type), `slug` unique = `${type}-${code}`, `name` là JSON `{ vi, en }`, xóa mềm bằng `isdelete`.
- Danh mục Vị trí mặc định rỗng (`admin-taxonomy.service.ts`, `DEFAULTS.position = []`).
- `AdminTaxonomyService` đã có kiểm tra định dạng mã (`CODE_PATTERN`: chữ/số/`.`/`_`/`-`, tối đa 100) và
  `claimCode` (lỗi nếu mã thuộc item đang hoạt động; giải phóng mã của item đã xóa mềm).
- API admin dùng JWT người dùng (`requireAuth` kiểm tra `purpose = "access"` + `sub` là user trong DB).
  **Chưa có xác thực cho hệ thống ngoài**.
- `express.json()` mặc định giới hạn 100 KB.

## Thiết kế xác thực (OAuth 2.0 Client Credentials, RFC 6749 §4.4)

### Cấu hình (api.env)
```
HRIS_CLIENT_ID="hris"
HRIS_CLIENT_SECRET="<chuỗi ngẫu nhiên ≥ 32 ký tự>"
HRIS_TOKEN_TTL="1h"                         # tùy chọn, mặc định 1h
```
- Thiếu `HRIS_CLIENT_ID`/`HRIS_CLIENT_SECRET` → tích hợp **tắt** (503).
- Một client duy nhất nên cấu hình qua env là đủ, chưa cần bảng `integration_clients`.

### Lấy token
```
POST /api/integrations/oauth/token
Content-Type: application/x-www-form-urlencoded
Authorization: Basic base64(client_id:client_secret)     # hoặc client_id/client_secret trong body

grant_type=client_credentials&scope=positions:write
```
Response `200` (header `Cache-Control: no-store`):
```json
{ "access_token": "<jwt>", "token_type": "Bearer", "expires_in": 3600, "scope": "positions:write" }
```
Lỗi theo chuẩn OAuth (`{ "error": "...", "error_description": "..." }`):
`400 unsupported_grant_type` · `400 invalid_scope` · `401 invalid_client` (kèm `WWW-Authenticate: Basic`).

- Token là JWT HS256 ký bằng `JWT_SECRET`, claim: `sub = client_id`, `purpose = "integration"`,
  `aud = "career-portal-integrations"`, `scope`, `iss = JWT_ISSUER`. Vì `purpose` khác `"access"`, token này
  **không** dùng được cho API admin (và token người dùng không dùng được cho API tích hợp).
- So sánh secret bằng `crypto.timingSafeEqual` trên hash SHA-256. Không cấp refresh token (chuẩn client credentials).
- Giới hạn tần suất endpoint token: 10 lần sai/phút/IP → `429 slow_down` kèm `Retry-After` (bộ đếm trong bộ nhớ).

### Gọi API nghiệp vụ
Header `Authorization: Bearer <access_token>`. Middleware kiểm tra lần lượt: token hợp lệ
(`purpose`, `aud`, `iss`, hạn) → `scope` có `positions:write`. Lỗi:
`401 invalid_token` (kèm `WWW-Authenticate: Bearer error="invalid_token"`), `403 insufficient_scope`.

## Thiết kế API đồng bộ

```
POST /api/integrations/hris/positions/sync
Authorization: Bearer <access_token>
Content-Type: application/json
```

### Request
```json
{
  "items": [
    { "code": "CD001", "name": "Chuyên viên Tuyển dụng", "nameEn": "Recruitment Specialist" },
    { "code": "CD002", "name": "Trưởng phòng Nhân sự", "nameEn": "HR Manager" }
  ]
}
```
- `items`: 1–5000 phần tử (cả danh mục mỗi lần). Body giới hạn 2 MB.
- `code`: bắt buộc, trim, theo `CODE_PATTERN`.
- `name` (vi): bắt buộc, không rỗng. `nameEn` (en): chuỗi; rỗng hoặc không gửi thì lưu `en = ""`
  (web tự lấy tên tiếng Việt thay thế); gửi sai kiểu (số, object…) thì dòng đó lỗi `INVALID_NAME_EN`.
- Mã trùng nhau trong cùng request → giữ phần tử đầu, các phần tử sau báo `DUPLICATE_IN_REQUEST`.

### Response `200`
```json
{
  "success": true,
  "data": {
    "total": 3, "created": 1, "existing": 1, "failed": 1,
    "results": [
      { "code": "CD001", "status": "created", "id": "uuid" },
      { "code": "CD002", "status": "exists", "id": "uuid" },
      { "code": "ED1", "status": "failed", "reason": "CODE_USED_BY_OTHER_CATALOG" }
    ]
  }
}
```
`status`: `created` | `exists` | `failed`. `reason`: `INVALID_CODE`, `NAME_REQUIRED`, `INVALID_NAME_EN`,
`DUPLICATE_IN_REQUEST`, `CODE_USED_BY_OTHER_CATALOG`. Lỗi từng dòng không làm hỏng cả lô. Gửi lại cùng danh mục nhiều lần cho kết quả
như nhau (idempotent).

Lỗi cấp request: `400 VALIDATION_ERROR` (sai schema, JSON hỏng, > 5000 dòng), `413 PAYLOAD_TOO_LARGE` (body > 2 MB),
`503 temporarily_unavailable` (chưa cấu hình client), `500 INTERNAL_ERROR`, cùng các lỗi xác thực ở trên.

## Quy tắc đối chiếu mã
1. Đọc một lần toàn bộ `taxonomies` có `code` nằm trong lô (kể cả dòng xóa mềm), đưa vào map theo `code`.
2. Dòng **đang hoạt động, type = position** → `exists` (không sửa gì).
3. Dòng **đang hoạt động, type khác** (vd `ED1` của Trình độ học vấn) → `failed / CODE_USED_BY_OTHER_CATALOG`
   (`code` unique toàn bảng nên không thể tạo trùng).
4. Dòng **đã xóa mềm** → coi như chưa tồn tại: `claimCode` giải phóng mã cũ rồi tạo mới.
5. Không có → tạo mới với `usercreate_at = "hris_sync"`.
6. Tạo đồng thời trùng mã (Prisma P2002) → đọc lại; là position thì trả `exists`.

Thứ tự hiển thị: các Vị trí mới được tạo theo đúng thứ tự trong lô (`created_at` tăng dần).

## Các bước thực hiện
1. **Env** — `apps/api/src/config/env.ts`: đọc `HRIS_CLIENT_ID`, `HRIS_CLIENT_SECRET`,
   `HRIS_TOKEN_TTL`; production cảnh báo nếu secret < 32 ký tự. Thêm vào `scripts/deploy/iis/api.env.example`,
   `README.md` và `scripts/deploy/iis/README.md`.
2. **OAuth** — `apps/api/src/services/integration-oauth.service.ts` (xác thực client, ký/kiểm tra token),
   `controllers/integration-oauth.controller.ts`, middleware `requireIntegrationToken(scope)` trong
   `apps/api/src/middleware/integration-auth.ts`. Endpoint token cần `express.urlencoded()`.
3. **Schema dùng chung** — `packages/types/src/hris-sync.ts` (zod): `HrisPositionSyncSchema`; export ở `index.ts`.
4. **Service đồng bộ** — `apps/api/src/services/hris-position-sync.service.ts`, hàm `syncPositions(items)` theo quy tắc
   trên. Dùng lại `normalizeCode`/`claimCode` bằng cách export chúng hoặc thêm `createIfMissing(...)` vào
   `AdminTaxonomyService`, để không viết lại logic. Với 5000 dòng: đọc theo lô, chỉ ghi các dòng mới.
5. **Routes** — `routes/integrations.routes.ts`, mount trong `apps/api/src/index.ts` **trước** `app.use(express.json())`:
   `app.use("/api/integrations", integrationsRoutes)` với `express.json({ limit: "2mb" })` riêng cho sync.
6. **Log** — mỗi lần cấp token và mỗi lần sync ghi `console.info` (client_id, IP, total/created/existing/failed);
   không ghi secret/token.
7. **IIS** — xác nhận
   `maxAllowedContentLength` trong `scripts/deploy/iis/api/web.config` ≥ 2 MB.
8. **Tài liệu cho HRIS** — mục "Tích hợp HRIS" trong `scripts/deploy/iis/README.md`: URL token và sync, cách lấy token,
   request/response mẫu, mã lỗi, ví dụ `curl`.

## Kiểm thử thủ công (repo không có test runner)
Chạy API dev (`bun --filter @career-portal/api dev`), cấu hình biến HRIS trong `apps/api/.env`:
- [x] Token: đúng client → 200; sai secret → 401 `invalid_client`; sai grant → 400; sai 10 lần/phút → 429.
- [x] Sync không token / token hết hạn / token người dùng → 401; token tích hợp gọi API admin → 401.
- [x] Thiếu cấu hình client → 503.
- [x] Gửi 2 mã mới → `created: 2`; xuất hiện trong Admin > Danh mục > Vị trí, đúng tên vi/en.
- [x] Gửi lại lô đó với tên khác → `exists: 2`, tên trên website **không đổi**.
- [x] Bỏ một mã khỏi lô và gửi lại → Vị trí đó vẫn còn trên website (API không bao giờ xóa).
- [x] Mã `ED1` → `failed / CODE_USED_BY_OTHER_CATALOG`.
- [x] Xóa một Vị trí trên admin rồi sync lại mã đó → tạo lại được.
- [x] Mã sai định dạng, thiếu tên, trùng trong lô → lỗi đúng dòng, các dòng khác vẫn xử lý.
- [x] Lô 5000 dòng chạy xong trong thời gian chấp nhận được; 5001 dòng → 400.
  (Đo trên dev: 5000 mã mới ~11,6 s; gửi lại ~0,07 s; body > 2 MB → 413.)
- [x] Vị trí mới có trong `/api/taxonomies` (nguồn dropdown Vị trí khi tạo tin tuyển dụng).

## Definition of Done
- [x] Endpoint token và sync hoạt động theo đặc tả, có OAuth client credentials.
- [x] Biến HRIS có trong `api.env.example` và tài liệu triển khai.
- [x] `bun run typecheck` và `bun run build` pass.
- [ ] Gọi thử từ server HRIS qua IIS (token + sync) thành công.
- [ ] Tài liệu tích hợp đã gửi cho đội HRIS.

## Thông tin cần đội HRIS cung cấp
- Mẫu dữ liệu Chức danh thật để kiểm tra định dạng mã và độ dài tên.
- Lịch gửi (theo thay đổi hay định kỳ) và số lượng chức danh hiện có.

## Ưu tiên: High
## Ước tính: 2–2.5 ngày
