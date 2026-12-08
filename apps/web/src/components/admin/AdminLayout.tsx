import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowLeft,
  Briefcase,
  ChevronsLeft,
  ChevronsRight,
  ClipboardList,
  FormInput,
  LayoutDashboard,
  ListTree,
  LogOut,
  Mailbox,
  Newspaper,
  Palette,
  ShieldCheck,
  Users,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { PublicLanguageSwitch } from "@/components/PublicLanguageSwitch";
import { BrandMark } from "@/components/site/BrandMark";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useAuth } from "@/lib/auth-store";
import { useI18n, type Localized, type TranslationKey } from "@/lib/i18n";
import { canAccess, sectionForPath, type AdminSection } from "@/lib/permissions";
import { useSiteConfig } from "@/lib/site-config";
import { cn } from "@/lib/utils";

/** Sidebar groups, in display order; "main" has no heading. */
const navGroups = [
  { id: "main", label: null },
  { id: "recruiting", label: { vi: "Tuyển dụng", en: "Recruiting" } },
  { id: "content", label: { vi: "Nội dung", en: "Content" } },
  { id: "system", label: { vi: "Hệ thống", en: "System" } },
] as const satisfies ReadonlyArray<{ id: string; label: Localized | null }>;

type NavGroupId = (typeof navGroups)[number]["id"];

const navItems = [
  {
    to: "/admin",
    key: "admin.nav.overview",
    icon: LayoutDashboard,
    exact: true,
    section: "overview",
    group: "main",
  },
  {
    to: "/admin/jobs",
    key: "admin.nav.jobs",
    icon: Briefcase,
    exact: false,
    section: "jobs",
    group: "recruiting",
  },
  {
    to: "/admin/requisitions",
    key: "admin.nav.requisitions",
    icon: ClipboardList,
    exact: false,
    section: "jobs",
    group: "recruiting",
  },
  {
    to: "/admin/candidates",
    key: "admin.nav.candidates",
    icon: Users,
    exact: false,
    section: "candidates",
    group: "recruiting",
  },
  {
    to: "/admin/forms",
    key: "admin.nav.forms",
    icon: FormInput,
    exact: false,
    section: "forms",
    group: "recruiting",
  },
  {
    to: "/admin/news",
    key: "admin.nav.news",
    icon: Newspaper,
    exact: false,
    section: "news",
    group: "content",
  },
  {
    to: "/admin/contacts",
    key: "admin.nav.contacts",
    icon: Mailbox,
    exact: false,
    section: "contacts",
    group: "content",
  },
  {
    to: "/admin/taxonomies",
    key: "admin.nav.taxonomies",
    icon: ListTree,
    exact: false,
    section: "taxonomies",
    group: "system",
  },
  {
    to: "/admin/settings",
    key: "admin.nav.settings",
    icon: Palette,
    exact: false,
    section: "settings",
    group: "system",
  },
  {
    to: "/admin/users",
    key: "admin.nav.users",
    icon: ShieldCheck,
    exact: false,
    section: "users",
    group: "system",
  },
] as const satisfies ReadonlyArray<{
  to: string;
  key: TranslationKey;
  icon: typeof Users;
  exact: boolean;
  section: AdminSection;
  group: NavGroupId;
}>;

/** Remembers (per browser) whether the admin sidebar is collapsed to icons. */
const SIDEBAR_COLLAPSED_KEY = "career-portal:admin-sidebar-collapsed";

function readSidebarCollapsed(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
}

function saveSidebarCollapsed(collapsed: boolean): void {
  try {
    window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, collapsed ? "1" : "0");
  } catch {
    /* Storage blocked (private window...): the choice just is not remembered. */
  }
}

/** When the sidebar is collapsed, shows `label` in a tooltip to the right of `children`. */
function SidebarTip({
  collapsed,
  label,
  children,
}: {
  collapsed: boolean;
  label: string;
  children: ReactNode;
}) {
  if (!collapsed) return <>{children}</>;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="right" sideOffset={10}>
        {label}
      </TooltipContent>
    </Tooltip>
  );
}

/** Up to two initials of a person's name, for the sidebar avatar. */
function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = parts[0]![0] ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1]![0] ?? "") : "";
  return (first + last).toUpperCase();
}

export function AdminLayout({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  const { t, tr } = useI18n();
  const { config } = useSiteConfig();
  const { currentUser, ready, logout, usesDefaultPassword } = useAuth();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const section = sectionForPath(pathname);
  // Read after mount: localStorage does not exist during server rendering.
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    setCollapsed(readSidebarCollapsed());
  }, []);
  const toggleCollapsed = () => {
    setCollapsed((current) => {
      saveSidebarCollapsed(!current);
      return !current;
    });
  };

  useEffect(() => {
    if (ready && !currentUser) {
      void navigate({ to: "/admin/login", search: { returnTo: pathname } });
    }
  }, [ready, currentUser, navigate, pathname]);

  // 401 từ bất kỳ API admin nào (sau khi refresh thất bại) → buộc đăng nhập lại.
  useEffect(() => {
    const handleAuthExpired = () => {
      void navigate({ to: "/admin/login", search: { returnTo: pathname } });
    };
    window.addEventListener("career-portal:auth-expired", handleAuthExpired);
    return () => window.removeEventListener("career-portal:auth-expired", handleAuthExpired);
  }, [navigate, pathname]);

  if (!ready || !currentUser) return null;

  const allowed = navItems.filter((item) => canAccess(currentUser.role, item.section));

  if (!canAccess(currentUser.role, section)) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-surface px-4">
        <div className="max-w-sm rounded-2xl border border-border bg-card p-8 text-center">
          <h1 className="font-display text-lg font-semibold">
            {tr({ vi: "Bạn không có quyền truy cập", en: "Access denied" })}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {tr({
              vi: "Khu vực này chỉ dành cho quản trị viên.",
              en: "This area is limited to administrators.",
            })}
          </p>
          <Button asChild className="mt-6">
            <Link to="/admin">{tr({ vi: "Về Tổng quan", en: "Back to overview" })}</Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen w-full bg-surface">
      {/* The right border is drawn per part: the brand band uses the page-header border
          colour, the coloured menu below keeps the sidebar border colour. */}
      <TooltipProvider delayDuration={0}>
        <aside
          className={cn(
            "sticky top-0 z-40 hidden h-screen shrink-0 flex-col bg-sidebar text-sidebar-foreground transition-[width] duration-200 ease-out lg:flex",
            collapsed ? "w-[72px]" : "w-64",
          )}
        >
          {/* Collapse / expand, on the sidebar's right edge where the two headers meet. */}
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-expanded={!collapsed}
            aria-label={
              collapsed
                ? tr({ vi: "Mở rộng menu", en: "Expand menu" })
                : tr({ vi: "Thu gọn menu", en: "Collapse menu" })
            }
            title={
              collapsed
                ? tr({ vi: "Mở rộng menu", en: "Expand menu" })
                : tr({ vi: "Thu gọn menu", en: "Collapse menu" })
            }
            className="absolute -right-3 top-[69px] z-10 grid h-6 w-6 place-items-center rounded-full border border-border bg-background text-muted-foreground shadow-sm transition-colors hover:bg-primary hover:text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {collapsed ? (
              <ChevronsRight className="h-3.5 w-3.5" />
            ) : (
              <ChevronsLeft className="h-3.5 w-3.5" />
            )}
          </button>
          {/* Brand header: same look as the public SiteHeader (light band, logo at its own
            aspect ratio, brand name + tagline). The logo is kept compact (36px high, ≤84px
            wide) so the text keeps room in the 256px sidebar; the tagline may wrap to two
            lines instead of being cut off. Its height matches the page header on the right
            so both bottom borders line up. */}
          <Link
            to="/"
            aria-label={tr(config.copy.brand)}
            className={cn(
              "flex h-[81px] shrink-0 items-center gap-2.5 overflow-hidden border-r border-b border-border bg-background text-foreground",
              collapsed ? "justify-center px-2" : "px-4",
            )}
          >
            <BrandMark
              size={collapsed ? 30 : 36}
              fit="auto"
              className={cn(
                "shrink-0 mix-blend-multiply dark:mix-blend-normal",
                collapsed ? "max-w-[52px]" : "max-w-[84px]",
              )}
            />
            <span className={cn("min-w-0 flex-1", collapsed && "sr-only")}>
              <span
                className="block truncate font-display text-base leading-tight font-semibold tracking-tight"
                title={tr(config.copy.brand)}
              >
                {tr(config.copy.brand)}
              </span>
              <span className="mt-0.5 line-clamp-2 text-xs leading-snug text-muted-foreground">
                {tr(config.copy.tagline).trim() || "HR Console"}
              </span>
            </span>
          </Link>

          <div className="flex min-h-0 flex-1 flex-col border-r border-sidebar-border">
            {/* Grouped menu; it scrolls on its own so the user card below stays in view. */}
            <nav
              aria-label={tr({ vi: "Menu quản trị", en: "Admin menu" })}
              className={cn(
                "min-h-0 flex-1 space-y-5 overflow-x-hidden overflow-y-auto py-5 [scrollbar-width:thin] [scrollbar-color:var(--sidebar-border)_transparent]",
                collapsed ? "px-2.5" : "px-3",
              )}
            >
              {navGroups.map((group) => {
                const items = allowed.filter((item) => item.group === group.id);
                if (items.length === 0) return null;
                return (
                  <div key={group.id}>
                    {group.label &&
                      (collapsed ? (
                        <div
                          className="mx-2 mb-2 border-t border-sidebar-border"
                          role="separator"
                        />
                      ) : (
                        <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-sidebar-foreground/60">
                          {tr(group.label)}
                        </p>
                      ))}
                    <ul className="space-y-0.5">
                      {items.map((item) => (
                        <li key={item.to}>
                          <SidebarTip collapsed={collapsed} label={t(item.key)}>
                            <Link
                              to={item.to}
                              activeOptions={{ exact: item.exact }}
                              activeProps={{
                                className:
                                  "bg-sidebar-accent font-semibold text-sidebar-accent-foreground shadow-sm before:scale-y-100",
                              }}
                              inactiveProps={{
                                className:
                                  "font-medium text-sidebar-foreground/90 before:scale-y-0",
                              }}
                              aria-label={collapsed ? t(item.key) : undefined}
                              className={cn(
                                "relative flex h-9 items-center gap-3 rounded-md text-sm transition-colors before:absolute before:left-0 before:top-1/2 before:h-5 before:w-[3px] before:-translate-y-1/2 before:rounded-r-full before:bg-sidebar-primary before:transition-transform hover:bg-sidebar-accent/70 hover:text-sidebar-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
                                collapsed ? "justify-center px-0" : "px-3",
                              )}
                            >
                              <item.icon className="h-[18px] w-[18px] shrink-0" strokeWidth={1.9} />
                              <span className={cn("truncate", collapsed && "sr-only")}>
                                {t(item.key)}
                              </span>
                            </Link>
                          </SidebarTip>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </nav>

            {/* User card: avatar, name, role, then back-to-site and sign-out. */}
            <div
              className={cn("shrink-0 border-t border-sidebar-border", collapsed ? "p-2.5" : "p-3")}
            >
              <div
                className={cn(
                  "flex items-center gap-3 rounded-lg",
                  collapsed ? "justify-center" : "bg-sidebar-accent/50 p-2.5",
                )}
                title={collapsed ? currentUser.name : undefined}
              >
                <span
                  aria-hidden
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-sidebar-primary text-xs font-semibold text-sidebar-primary-foreground"
                >
                  {initialsOf(currentUser.name)}
                </span>
                <div className={cn("min-w-0 flex-1", collapsed && "sr-only")}>
                  <p className="truncate text-sm font-semibold" title={currentUser.name}>
                    {currentUser.name}
                  </p>
                  <p className="truncate text-xs text-sidebar-foreground/75">
                    {currentUser.role === "admin"
                      ? tr({ vi: "Quản trị viên", en: "Administrator" })
                      : tr({ vi: "Cộng tác viên (Mod)", en: "Moderator" })}
                  </p>
                </div>
              </div>
              <div className={cn("mt-2 grid gap-1.5", collapsed ? "grid-cols-1" : "grid-cols-2")}>
                <SidebarTip collapsed={collapsed} label={t("admin.backToSite")}>
                  <Link
                    to="/"
                    className="flex h-8 items-center justify-center gap-1.5 rounded-md px-2 text-xs font-medium text-sidebar-foreground/90 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
                    title={t("admin.backToSite")}
                  >
                    <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
                    <span className={cn("truncate", collapsed && "sr-only")}>
                      {tr({ vi: "Trang chủ", en: "Website" })}
                    </span>
                  </Link>
                </SidebarTip>
                <SidebarTip collapsed={collapsed} label={tr({ vi: "Đăng xuất", en: "Sign out" })}>
                  <button
                    type="button"
                    onClick={() => {
                      logout();
                      void navigate({ to: "/admin/login", search: { returnTo: pathname } });
                    }}
                    className="flex h-8 items-center justify-center gap-1.5 rounded-md px-2 text-xs font-medium text-sidebar-foreground/90 transition-colors hover:bg-destructive/90 hover:text-destructive-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
                  >
                    <LogOut className="h-3.5 w-3.5 shrink-0" />
                    <span className={cn("truncate", collapsed && "sr-only")}>
                      {tr({ vi: "Đăng xuất", en: "Sign out" })}
                    </span>
                  </button>
                </SidebarTip>
              </div>
            </div>
          </div>
        </aside>
      </TooltipProvider>

      <div className="flex h-screen min-h-screen min-w-0 flex-1 flex-col overflow-hidden">
        <header className="sticky top-0 z-30 shrink-0 border-b border-border bg-background/85 backdrop-blur-xl">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 px-4 py-4 sm:px-6">
            <div className="min-w-0">
              <h1 className="truncate font-display text-xl font-semibold sm:text-2xl">{title}</h1>
              {description && (
                <p className="truncate text-xs text-muted-foreground">{description}</p>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span className="hidden text-xs text-muted-foreground sm:inline">
                {currentUser.name}
              </span>
              {usesDefaultPassword && (
                <div className="flex items-center gap-2 rounded-md border border-destructive/20 bg-destructive/10 px-3 py-1.5 text-xs text-destructive">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span className="hidden xl:inline">
                    {tr({
                      vi: "Bạn đang dùng mật khẩu mặc định.",
                      en: "You are using the default password.",
                    })}
                  </span>
                  <Button asChild size="sm" variant="destructive" className="h-6 px-2 text-[11px]">
                    <Link to="/admin/users">
                      {tr({ vi: "Đổi mật khẩu", en: "Change password" })}
                    </Link>
                  </Button>
                </div>
              )}
              <PublicLanguageSwitch />
              {action}
              <Button
                variant="ghost"
                size="icon"
                className="lg:hidden"
                aria-label={tr({ vi: "Đăng xuất", en: "Sign out" })}
                onClick={() => {
                  logout();
                  void navigate({ to: "/admin/login", search: { returnTo: pathname } });
                }}
              >
                <LogOut className="h-4 w-4" />
              </Button>
            </div>
          </div>

          <nav className="flex gap-1 overflow-x-auto border-t border-border px-3 py-2 lg:hidden">
            {allowed.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                activeOptions={{ exact: item.exact }}
                activeProps={{ className: "bg-primary text-primary-foreground" }}
                inactiveProps={{ className: "text-muted-foreground" }}
                className="shrink-0 rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors"
              >
                {t(item.key)}
              </Link>
            ))}
          </nav>
        </header>

        <main className="flex min-h-0 min-w-0 flex-1 flex-col space-y-3.5 overflow-x-hidden overflow-y-auto overscroll-contain px-4 pt-5 pb-5 sm:px-6">
          {children}
        </main>
      </div>
    </div>
  );
}
