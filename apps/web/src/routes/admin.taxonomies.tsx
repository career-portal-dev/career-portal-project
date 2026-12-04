import { createFileRoute } from "@tanstack/react-router";
import { ArrowDown, ArrowUp, Loader2, Plus, Save, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { AdminLayout } from "@/components/admin/AdminLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ApiError } from "@/lib/api/request";
import { useI18n, type Localized, type TranslationKey } from "@/lib/i18n";
import { type TaxonomyItem } from "@/lib/taxonomy-store";
import {
  type AdminTaxonomies,
  type AdminTaxonomyKey,
  createTaxonomyItem,
  deleteTaxonomyItem,
  fetchAdminTaxonomies,
  moveTaxonomyItem,
  updateTaxonomyItem,
} from "@/services/admin-taxonomies.api";
import { requireAdminSession } from "@/lib/admin-route-guard";
import { createRouteMeta } from "@/lib/route-meta";

export const Route = createFileRoute("/admin/taxonomies")({
  beforeLoad: ({ location }) => requireAdminSession(location.pathname),
  head: createRouteMeta({
    titleKey: "admin.taxonomies.meta.title",
    descriptionKey: "admin.taxonomies.meta.description",
    ogDescriptionKey: "admin.taxonomies.meta.ogDescription",
    noIndex: true,
  }),
  component: AdminTaxonomiesPage,
});

/** `usedByJobs`: job postings reference the group, so each item shows its usage count. */
const builtInGroups: { key: AdminTaxonomyKey; label: TranslationKey; usedByJobs: boolean }[] = [
  { key: "departments", label: "taxonomy.departments", usedByJobs: true },
  { key: "workTypes", label: "taxonomy.workTypes", usedByJobs: true },
  { key: "salaries", label: "taxonomy.salaries", usedByJobs: true },
  { key: "experiences", label: "taxonomy.experiences", usedByJobs: true },
  { key: "locations", label: "taxonomy.locations", usedByJobs: true },
  { key: "educations", label: "taxonomy.educations", usedByJobs: false },
  { key: "positions", label: "taxonomy.positions", usedByJobs: false },
];

type Taxonomies = AdminTaxonomies;
type TaxonomyKey = AdminTaxonomyKey;

/** Same rule as the API: letters, digits, ".", "_" and "-", starting with a letter or digit. */
const CODE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

const codeCopy = {
  label: { vi: "Mã", en: "Code" },
  placeholderNew: { vi: "Để trống để tự sinh mã", en: "Leave empty to generate one" },
  invalid: {
    vi: "Mã chỉ gồm chữ không dấu, số, dấu chấm, gạch dưới hoặc gạch ngang (tối đa 100 ký tự).",
    en: "The code may only contain letters, digits, '.', '_' or '-' (max 100 characters).",
  },
  required: { vi: "Vui lòng nhập mã.", en: "Please enter a code." },
  taken: { vi: "Mã này đã được dùng cho mục khác.", en: "This code is already used by another item." },
} satisfies Record<string, Localized>;

function AdminTaxonomiesPage() {
  const { t, tr } = useI18n();
  const [taxonomies, setTaxonomies] = useState<Taxonomies>({
    departments: [],
    workTypes: [],
    salaries: [],
    experiences: [],
    locations: [],
    educations: [],
    positions: [],
  });
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [activeGroup, setActiveGroup] = useState(builtInGroups[0]!.key);
  const [draftIds, setDraftIds] = useState<Set<string>>(() => new Set());
  const [nextDraftId, setNextDraftId] = useState(0);

  const loadTaxonomies = useCallback(async () => {
    setIsLoading(true);
    try {
      const result = await fetchAdminTaxonomies();
      setTaxonomies(result.taxonomies);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : tr({ vi: "Không tải được danh mục.", en: "Failed to load taxonomies." }),
      );
    } finally {
      setIsLoading(false);
    }
  }, [tr]);

  useEffect(() => {
    void loadTaxonomies();
  }, [loadTaxonomies]);

  const addItem = (key: string) => {
    const id = `draft-${nextDraftId}`;
    const item = { id, label: { vi: "", en: "" } };
    setNextDraftId((current) => current + 1);
    setDraftIds((current) => new Set(current).add(id));
    setTaxonomies((current) => ({ ...current, [key]: [...current[key as TaxonomyKey], item] }));
  };

  const updateItem = (key: string, id: string, patch: Partial<Pick<TaxonomyItem, "label" | "code">>) => {
    const update = (item: Taxonomies[TaxonomyKey]) => item.map((entry) =>
      entry.id === id ? { ...entry, ...patch } : entry,
    );
    setTaxonomies((current) => ({ ...current, [key]: update(current[key as TaxonomyKey]) }));
  };

  const saveItem = async (key: string, id: string, label: Localized, code: string) => {
    if (isSaving) return;
    const isDraft = draftIds.has(id);
    const trimmedCode = code.trim();
    // A new item may leave the code empty (the API generates one); a saved item needs one.
    if (!trimmedCode && !isDraft) {
      toast.error(tr(codeCopy.required));
      return;
    }
    if (trimmedCode && !CODE_PATTERN.test(trimmedCode)) {
      toast.error(tr(codeCopy.invalid));
      return;
    }
    setIsSaving(true);
    try {
      const saved = isDraft
        ? await createTaxonomyItem(key, label, trimmedCode)
        : await updateTaxonomyItem(id, label, trimmedCode);
      const replace = (items: Taxonomies[TaxonomyKey]) => items.map((item) => item.id === id ? saved : item);
      setTaxonomies((current) => ({ ...current, [key]: replace(current[key as TaxonomyKey]) }));
      setDraftIds((current) => {
        const next = new Set(current);
        next.delete(id);
        return next;
      });
    } catch (error) {
      toast.error(
        error instanceof ApiError && error.code === "CODE_TAKEN"
          ? tr(codeCopy.taken)
          : error instanceof ApiError && error.code === "INVALID_CODE"
            ? tr(codeCopy.invalid)
            : error instanceof Error
              ? error.message
              : tr({ vi: "Không lưu được mục.", en: "Failed to save item." }),
      );
    } finally {
      setIsSaving(false);
    }
  };

  const moveItem = async (key: string, id: string, direction: -1 | 1) => {
    if (isSaving) return;
    setIsSaving(true);
    try {
      await moveTaxonomyItem(id, direction);
      await loadTaxonomies();
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : tr({ vi: "Không di chuyển được mục.", en: "Failed to move item." }),
      );
    } finally {
      setIsSaving(false);
    }
  };

  const removeItem = async (key: string, id: string) => {
    if (draftIds.has(id)) {
      setTaxonomies((current) => ({
        ...current,
        [key]: current[key as TaxonomyKey].filter((item) => item.id !== id),
      }));
      setDraftIds((current) => {
        const next = new Set(current);
        next.delete(id);
        return next;
      });
      return;
    }
    if (isSaving) return;
    setIsSaving(true);
    try {
      await deleteTaxonomyItem(id);
      await loadTaxonomies();
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : tr({ vi: "Không xoá được mục.", en: "Failed to delete item." }),
      );
    } finally {
      setIsSaving(false);
    }
  };

  const groups = builtInGroups.map((group) => ({
    key: group.key,
    title: t(group.label),
    usedByJobs: group.usedByJobs,
    items: taxonomies[group.key],
  }));

  return (
    <AdminLayout
      title={t("taxonomy.title")}
      description={t("taxonomy.note")}
    >
      {isLoading && (
        <div className="flex items-center justify-center rounded-xl border border-dashed border-border p-8 text-sm text-muted-foreground">
          <Loader2 className="mr-2 h-5 w-5 animate-spin" />
          {tr({ vi: "Đang tải danh mục...", en: "Loading taxonomies..." })}
        </div>
      )}
      {!isLoading && groups.length > 0 && <Tabs value={activeGroup} onValueChange={(value) => setActiveGroup(value as typeof activeGroup)}>
        <TabsList className="grid h-auto w-full grid-cols-2 gap-1 sm:grid-cols-4 xl:grid-cols-7">
          {groups.map((group) => (
            <TabsTrigger key={group.key} value={group.key} className="min-w-0 truncate">
              {group.title}
              <span className="ml-1.5 shrink-0 text-xs text-muted-foreground">{group.items.length}</span>
            </TabsTrigger>
          ))}
        </TabsList>

        {groups.map((group) => {
          const list = group.items;
          return (
            <TabsContent
              key={group.key}
              value={group.key}
              className="mt-5 rounded-xl border border-border bg-card p-5 shadow-soft"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-display text-base font-semibold">{group.title}</h2>
                <div className="flex items-center gap-2">
                  <Button size="sm" variant="outline" onClick={() => addItem(group.key)} disabled={isSaving}>
                    {isSaving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Plus className="mr-1.5 h-4 w-4" />}{" "}
                    {t("taxonomy.add")}
                  </Button>
                </div>
              </div>

              {list.length === 0 ? (
                <p className="mt-4 rounded-md border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
                  {t("taxonomy.empty")}
                </p>
              ) : (
                <ul className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {list.map((entry, index) => {
                    const used = entry.usageCount ?? 0;
                    return (
                      <li key={entry.id} className="rounded-lg border border-border p-3">
                        <div className="mb-3 space-y-2">
                          <Label htmlFor={`taxonomy-code-${entry.id}`}>{tr(codeCopy.label)}</Label>
                          <Input
                            id={`taxonomy-code-${entry.id}`}
                            value={entry.code ?? ""}
                            maxLength={100}
                            spellCheck={false}
                            autoComplete="off"
                            className="font-mono text-sm"
                            placeholder={draftIds.has(entry.id) ? tr(codeCopy.placeholderNew) : undefined}
                            onChange={(event) =>
                              updateItem(group.key, entry.id, { code: event.target.value })
                            }
                          />
                        </div>
                        <div className="space-y-2">
                          <Label>{group.title}</Label>
                          <div className="space-y-3">
                            {(["vi", "en"] as const).map((language) => (
                              <Input
                                key={language}
                                value={entry.label[language] ?? ""}
                                placeholder={language === "vi" ? "Tiếng Việt" : "English"}
                                aria-label={`${group.title} — ${language === "vi" ? "Tiếng Việt" : "English"}`}
                                onChange={(event) =>
                                  updateItem(group.key, entry.id, {
                                    label: { ...entry.label, [language]: event.target.value },
                                  })
                                }
                              />
                            ))}
                          </div>
                        </div>
                        <div className="mt-2 flex items-center justify-between gap-2">
                          <span className="text-xs text-muted-foreground">
                            {group.usedByJobs ? `${used} ${t("taxonomy.usage")}` : ""}
                          </span>
                          <div className="flex gap-1">
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={t("taxonomy.moveUp")}
                              disabled={isSaving || draftIds.has(entry.id) || index === 0}
                              onClick={() => void moveItem(group.key, entry.id, -1)}
                            >
                              <ArrowUp className="h-4 w-4" />
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={t("taxonomy.moveDown")}
                              disabled={isSaving || draftIds.has(entry.id) || index === list.length - 1}
                              onClick={() => void moveItem(group.key, entry.id, 1)}
                            >
                              <ArrowDown className="h-4 w-4" />
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={tr({ vi: "Lưu mục", en: "Save item" })}
                              disabled={isSaving || (!draftIds.has(entry.id) && !entry.label.vi.trim() && !entry.label.en.trim())}
                              onClick={() => void saveItem(group.key, entry.id, entry.label, entry.code ?? "")}
                            >
                              {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={t("taxonomy.remove")}
                              disabled={isSaving}
                              onClick={() => void removeItem(group.key, entry.id)}
                            >
                              <Trash2 className="h-4 w-4 text-destructive" />
                            </Button>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </TabsContent>
          );
        })}
      </Tabs>}
    </AdminLayout>
  );
}
