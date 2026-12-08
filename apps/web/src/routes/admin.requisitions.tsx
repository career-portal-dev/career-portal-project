import { createFileRoute } from "@tanstack/react-router";
import { Check, Loader2, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { AdminDataTable, type AdminColumn } from "@/components/admin/AdminDataTable";
import { AdminLayout } from "@/components/admin/AdminLayout";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { requireAdminSession } from "@/lib/admin-route-guard";
import { fetchJobTaxonomies } from "@/lib/api/jobs";
import { useI18n, type Localized } from "@/lib/i18n";
import { createRouteMeta } from "@/lib/route-meta";
import {
  REQUISITION_STATUSES,
  createAdminRequisition,
  deleteAdminRequisition,
  fetchAdminRequisitions,
  updateAdminRequisition,
  type AdminRequisition,
  type RequisitionStatus,
} from "@/services/admin-requisitions.api";

export const Route = createFileRoute("/admin/requisitions")({
  beforeLoad: ({ location }) => requireAdminSession(location.pathname),
  head: createRouteMeta({
    titleKey: "admin.requisitions.meta.title",
    descriptionKey: "admin.requisitions.meta.description",
    ogDescriptionKey: "admin.requisitions.meta.description",
    noIndex: true,
  }),
  component: AdminRequisitionsPage,
});

const statusLabels: Record<RequisitionStatus, Localized> = {
  Waiting: { vi: "Chờ duyệt", en: "Waiting" },
  Approved: { vi: "Đã duyệt", en: "Approved" },
  Submited: { vi: "Đã gửi", en: "Submitted" },
  Rejected: { vi: "Từ chối", en: "Rejected" },
  Complete: { vi: "Hoàn thành", en: "Complete" },
  NonComplete: { vi: "Chưa hoàn thành", en: "Not complete" },
  Cancelled: { vi: "Đã hủy", en: "Cancelled" },
};

const statusVariant: Record<RequisitionStatus, "default" | "secondary" | "outline" | "destructive"> = {
  Waiting: "secondary",
  Approved: "default",
  Submited: "secondary",
  Rejected: "destructive",
  Complete: "default",
  NonComplete: "outline",
  Cancelled: "outline",
};

const ALL = "__all__";
/** Sentinel for "no position" in the Select (Radix forbids an empty item value). */
const NO_POSITION = "__none__";
/** Rows per page — matches the API default limit. */
const PAGE_SIZE = 10;

type PositionOption = { id: string; label: Localized };

/** Form state: one requisition being created (id null) or edited. */
type Draft = {
  id: string | null;
  requisitionname: string;
  positionId: string | null;
  deadline: string;
  status: RequisitionStatus;
};

const emptyDraft = (): Draft => ({
  id: null,
  requisitionname: "",
  positionId: null,
  deadline: "",
  status: "Waiting",
});

const toDraft = (row: AdminRequisition): Draft => ({
  id: row.id,
  requisitionname: row.requisitionname ?? "",
  positionId: row.positionId,
  deadline: row.deadline ?? "",
  status: row.status,
});

function AdminRequisitionsPage() {
  const { t, tr } = useI18n();

  const [keyword, setKeyword] = useState("");
  const [status, setStatus] = useState<string>(ALL);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);
  const [rows, setRows] = useState<AdminRequisition[]>([]);
  const [positions, setPositions] = useState<PositionOption[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<AdminRequisition | null>(null);

  const loadError = tr({ vi: "Không tải được dữ liệu", en: "Could not load data" });

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    fetchAdminRequisitions({
      page,
      limit: PAGE_SIZE,
      status: status === ALL ? undefined : (status as RequisitionStatus),
      search: keyword.trim() || undefined,
    })
      .then((result) => {
        if (cancelled) return;
        setRows(result.requisitions);
        setTotalCount(result.total);
        setTotalPages(result.totalPages);
      })
      .catch(() => toast.error(loadError))
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [page, keyword, status, reloadToken, loadError]);

  // Changing the search or status filter goes back to page 1.
  useEffect(() => {
    setPage(1);
  }, [keyword, status]);

  useEffect(() => {
    let cancelled = false;
    fetchJobTaxonomies()
      .then((result) => {
        if (!cancelled) {
          setPositions((result.positions ?? []).map((p) => ({ id: p.id, label: { vi: p.label.vi, en: p.label.en } })));
        }
      })
      .catch(() => toast.error(loadError));
    return () => {
      cancelled = true;
    };
  }, [loadError]);

  const patch = (partial: Partial<Draft>) =>
    setDraft((current) => (current ? { ...current, ...partial } : current));

  const submit = async () => {
    if (!draft || isSaving) return;
    setIsSaving(true);
    try {
      const input = {
        requisitionname: draft.requisitionname.trim() || null,
        positionId: draft.positionId,
        deadline: draft.deadline || null,
        status: draft.status,
      };
      if (draft.id) {
        const saved = await updateAdminRequisition(draft.id, input);
        setRows((prev) => prev.map((row) => (row.id === saved.id ? saved : row)));
      } else {
        await createAdminRequisition(input);
        // A new row changes counts and ordering: reload the first page.
        setPage(1);
        setReloadToken((n) => n + 1);
      }
      toast.success(tr({ vi: "Đã lưu đề xuất tuyển dụng", en: "Requisition saved" }));
      setDraft(null);
    } catch (error) {
      console.error("submit requisition:", error);
      toast.error(error instanceof Error ? error.message : loadError);
    } finally {
      setIsSaving(false);
    }
  };

  const remove = async (row: AdminRequisition) => {
    try {
      await deleteAdminRequisition(row.id);
      toast.success(tr({ vi: "Đã xóa đề xuất tuyển dụng", en: "Requisition deleted" }));
      setReloadToken((n) => n + 1);
    } catch (error) {
      console.error("delete requisition:", error);
      toast.error(error instanceof Error ? error.message : loadError);
    }
  };

  const positionName = (row: AdminRequisition) => (row.position ? tr(row.position.label) : "—");

  const columns: AdminColumn<AdminRequisition>[] = [
    {
      header: tr({ vi: "Mã", en: "Code" }),
      className: "text-muted-foreground tabular-nums",
      cell: (row) => row.code ?? "—",
    },
    {
      header: tr({ vi: "Tên đề xuất", en: "Requisition name" }),
      cell: (row) => <span className="font-medium">{row.requisitionname || "—"}</span>,
    },
    { header: tr({ vi: "Vị trí", en: "Position" }), className: "text-muted-foreground", cell: positionName },
    {
      header: tr({ vi: "Hạn", en: "Deadline" }),
      className: "text-muted-foreground tabular-nums",
      cell: (row) => row.deadline ?? "—",
    },
    {
      header: tr({ vi: "Trạng thái", en: "Status" }),
      cell: (row) => <Badge variant={statusVariant[row.status]}>{tr(statusLabels[row.status])}</Badge>,
    },
    {
      header: tr({ vi: "Hành động", en: "Actions" }),
      className: "w-[100px] text-center",
      cell: (row) => (
        <>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label={tr({ vi: "Chỉnh sửa", en: "Edit" })}
            onClick={() => setDraft(toDraft(row))}
          >
            <Pencil className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 rounded-md text-muted-foreground hover:bg-muted hover:text-destructive"
            aria-label={tr({ vi: "Xóa", en: "Delete" })}
            onClick={() => setPendingDelete(row)}
          >
            <Trash2 className="h-4 w-4 text-destructive" />
          </Button>
        </>
      ),
    },
  ];

  return (
    <AdminLayout
      title={t("admin.requisitions.meta.title")}
      description={t("admin.requisitions.meta.description")}
      action={
        <Button
          className="h-9 gap-2 rounded-lg px-3.5 text-xs font-medium select-none shadow-xs transition-all duration-150 hover:shadow-sm active:scale-[0.98]"
          onClick={() => setDraft(emptyDraft())}
        >
          <Plus className="h-4 w-4 stroke-[2.2]" />
          {tr({ vi: "Tạo mới", en: "Create" })}
        </Button>
      }
    >
      <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-hidden">
        <div className="grid shrink-0 gap-3 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)]">
          <div className="flex min-w-0 items-center gap-2 rounded-md border border-input bg-card px-3">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
            <Input
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder={tr({ vi: "Tìm theo tên hoặc mã đề xuất", en: "Search by name or code" })}
              className="border-0 bg-transparent px-0 shadow-none focus-visible:ring-0"
            />
          </div>
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="bg-card" aria-label={tr({ vi: "Trạng thái", en: "Status" })}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>
                {t("jobs.filter.all")} — {tr({ vi: "Trạng thái", en: "Status" })}
              </SelectItem>
              {REQUISITION_STATUSES.map((key) => (
                <SelectItem key={key} value={key}>
                  {tr(statusLabels[key])}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <AdminDataTable
          columns={columns}
          rows={rows}
          loading={isLoading}
          emptyMessage={tr({ vi: "Chưa có đề xuất tuyển dụng nào", en: "No requisitions yet" })}
          rowClassName="h-[52px]"
          rowKey={(row) => row.id}
          page={page}
          totalPages={totalPages}
          totalCount={totalCount}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
          onRefresh={() => setReloadToken((n) => n + 1)}
          renderCard={(row) => (
            <div key={row.id} className="rounded-lg border border-border bg-card p-4">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                <div className="min-w-0">
                  <p className="truncate font-medium">{row.requisitionname || "—"}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {row.code ?? "—"} · {positionName(row)}
                  </p>
                </div>
                <Badge variant={statusVariant[row.status]} className="shrink-0">
                  {tr(statusLabels[row.status])}
                </Badge>
              </div>
              <div className="mt-3 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>
                  {tr({ vi: "Hạn", en: "Deadline" })}: {row.deadline ?? "—"}
                </span>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" onClick={() => setDraft(toDraft(row))}>
                    <Pencil className="mr-1.5 h-3.5 w-3.5" /> {tr({ vi: "Chỉnh sửa", en: "Edit" })}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setPendingDelete(row)}>
                    <Trash2 className="h-3.5 w-3.5 text-destructive" />
                  </Button>
                </div>
              </div>
            </div>
          )}
        />
      </div>

      <Dialog open={draft !== null} onOpenChange={(open) => !open && setDraft(null)}>
        <DialogContent
          className="max-h-[90vh] max-w-xl flex flex-col p-0 overflow-hidden rounded-lg border border-border/80 shadow-2xl bg-background"
          onPointerDownOutside={(e) => e.preventDefault()}
          onInteractOutside={(e) => e.preventDefault()}
        >
          <DialogHeader className="px-6 py-4 border-b shrink-0 bg-background">
            <DialogTitle>
              {draft?.id
                ? tr({ vi: "Chỉnh sửa đề xuất tuyển dụng", en: "Edit requisition" })
                : tr({ vi: "Tạo đề xuất tuyển dụng", en: "New requisition" })}
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground mt-1">
              {tr({
                vi: "Tên đề xuất, vị trí cần tuyển, hạn và trạng thái phê duyệt.",
                en: "Requisition name, position to hire, deadline and approval status.",
              })}
            </DialogDescription>
          </DialogHeader>

          {draft && (
            <form
              className="flex flex-col flex-1 overflow-hidden min-h-0"
              onSubmit={(e) => {
                e.preventDefault();
                void submit();
              }}
            >
              <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="requisition-name">{tr({ vi: "Tên đề xuất", en: "Requisition name" })}</Label>
                  <Input
                    id="requisition-name"
                    maxLength={300}
                    value={draft.requisitionname}
                    onChange={(e) => patch({ requisitionname: e.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="requisition-position">{tr({ vi: "Vị trí", en: "Position" })}</Label>
                  <Select
                    value={draft.positionId ?? NO_POSITION}
                    onValueChange={(value) => patch({ positionId: value === NO_POSITION ? null : value })}
                  >
                    <SelectTrigger id="requisition-position">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NO_POSITION}>{tr({ vi: "— Không chọn —", en: "— None —" })}</SelectItem>
                      {positions.map((entry) => (
                        <SelectItem key={entry.id} value={entry.id}>
                          {entry.label.vi || entry.label.en}
                          {entry.label.vi && entry.label.en ? ` · ${entry.label.en}` : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    {tr({ vi: "Lấy từ Danh mục > Vị trí.", en: "From Catalog > Position." })}
                  </p>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="requisition-deadline">{tr({ vi: "Hạn", en: "Deadline" })}</Label>
                    <Input
                      id="requisition-deadline"
                      type="date"
                      value={draft.deadline}
                      onChange={(e) => patch({ deadline: e.target.value })}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="requisition-status">{tr({ vi: "Trạng thái", en: "Status" })}</Label>
                    <Select
                      value={draft.status}
                      onValueChange={(value) => patch({ status: value as RequisitionStatus })}
                    >
                      <SelectTrigger id="requisition-status">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {REQUISITION_STATUSES.map((key) => (
                          <SelectItem key={key} value={key}>
                            {tr(statusLabels[key])}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>

              <DialogFooter className="px-6 py-4 border-t shrink-0 bg-background flex items-center justify-between gap-3">
                <Button
                  type="button"
                  variant="ghost"
                  className="rounded-md gap-2 h-9 px-4 text-xs font-medium text-muted-foreground hover:text-foreground"
                  onClick={() => setDraft(null)}
                >
                  <X className="h-4 w-4" />
                  {tr({ vi: "Hủy", en: "Cancel" })}
                </Button>
                <Button
                  type="submit"
                  className="rounded-md gap-2 h-9 px-4 min-w-[120px] text-xs font-medium"
                  disabled={isSaving}
                >
                  {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                  {isSaving
                    ? tr({ vi: "Đang lưu...", en: "Saving..." })
                    : draft.id
                      ? tr({ vi: "Lưu thay đổi", en: "Save changes" })
                      : tr({ vi: "Tạo mới", en: "Create" })}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={pendingDelete !== null} onOpenChange={(open) => !open && setPendingDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {tr({ vi: "Bạn có chắc muốn xóa đề xuất này?", en: "Delete this requisition?" })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              <span className="font-medium text-foreground">
                {pendingDelete ? pendingDelete.requisitionname || pendingDelete.code : ""}
              </span>{" "}
              — {tr({ vi: "Đề xuất sẽ bị gỡ khỏi danh sách.", en: "The requisition is removed from the list." })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr({ vi: "Hủy", en: "Cancel" })}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                if (pendingDelete) void remove(pendingDelete);
                setPendingDelete(null);
              }}
            >
              {tr({ vi: "Xóa", en: "Delete" })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AdminLayout>
  );
}
