import React, { useState, useCallback, useMemo, useRef, useEffect } from "react";
import { NavLink, useLocation } from "react-router-dom";
// UU PRO restyle (W13a): lucide → verified @untitledui/icons. The dark
// --admin-sidebar-* surface stays the role identity (variables.css remains
// authoritative); only glyph + token vocabulary changes here.
import {
  Bell01,
  Briefcase01,
  BookOpen01,
  CalendarCheck01,
  ChevronDown,
  ChevronUp,
  Clipboard,
  FileCheck01,
  Home01,
  Key01,
  LogOut01,
  Moon01,
  Settings01,
  Sun,
  UserCircle,
  UserEdit,
  Users01,
} from "@untitledui/icons";
import { cn } from "@/lib/utils";
import { roleLabel } from "@/lib/permissions";
import {
  getSidebarCollapsedState,
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuItem,
  SidebarSeparator,
  useSidebar,
} from "@/components/ui/sidebar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { UserAvatar } from "@/components/ui/user-avatar";
import { UserProfileSheet } from "@/components/sheets/UserProfileSheet";
import { SidebarToggle } from "@/components/shared/SidebarToggle";
import { useAuth } from "@/contexts";
import { useLogout } from "@/hooks/api/useAuth";
import { useModalNavigation } from "@/hooks/useModalNavigation";
import { useAdminTheme } from "@/hooks/useAdminTheme";
import { MODAL_IDS } from "@/constants/modalRegistry";
import { useUnreadNotifications } from "@/hooks/api/useNotifications";
import { generateAvatarUrl } from "@/utils/avatarHelpers";


type MenuItem = {
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  path: string;
  end?: boolean;
  badge?: string;
  group: string;
};

export const ADMIN_MENU_ITEMS: MenuItem[] = [
  { title: "Tổng quan", icon: Home01, path: "/dashboard", end: true, group: "top" },
  { title: "Người dùng", icon: UserEdit, path: "/users", group: "quan-ly" },
  { title: "Dự án", icon: Briefcase01, path: "/projects", group: "quan-ly" },
  { title: "Nhân viên", icon: Users01, path: "/employees", group: "quan-ly" },
  { title: "Bảng công", icon: CalendarCheck01, path: "/timesheet", group: "quan-ly" },
  { title: "Lịch sử trả lương", icon: FileCheck01, path: "/payment-history", group: "quan-ly" },
  { title: "Sổ cái", icon: BookOpen01, path: "/ledger", group: "quan-ly" },
  { title: "Nhật ký", icon: Clipboard, path: "/audit-log", group: "he-thong" },
  { title: "Cài đặt", icon: Settings01, path: "/settings", group: "he-thong" },
];

const menuGroups = [
  { key: "top", label: null },
  { key: "quan-ly", label: "Quản lý" },
  { key: "he-thong", label: "Hệ thống" },
] as const;

// Footer quick-action icon buttons (notifications + appearance) — same
// surface vocabulary as the account trigger below them.
const quickActionButtonClass = cn(
  "relative inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg",
  "border border-white/[0.06] bg-card/[0.04] text-white/70 outline-none",
  "transition-colors duration-200 hover:border-white/[0.1] hover:bg-card/[0.08] hover:text-white/90",
  "focus-visible:outline-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2",
);

interface NavItemProps {
  item: MenuItem;
  isCollapsed: boolean;
  onNavigate: () => void;
}

const NavItem = React.memo(({ item, isCollapsed, onNavigate }: NavItemProps) => {
  const location = useLocation();
  const isActive = item.end
    ? location.pathname === item.path
    : location.pathname.startsWith(item.path);

  const inner = (
    <NavLink to={item.path} end={item.end} className="block w-full" onClick={onNavigate}>
      <div
        className={cn(
          "relative flex items-center gap-2.5 rounded-lg transition-all duration-150 ease-out cursor-pointer select-none",
          !isCollapsed && "overflow-hidden",
          isCollapsed
            ? isActive
              ? "h-9 w-9 justify-center mx-auto bg-card/[0.08] ring-1 ring-white/[0.12]"
              : "h-9 w-9 justify-center mx-auto"
            : "h-9 px-2.5",
          isActive
            ? "bg-[hsl(var(--primary)/0.08)] text-white"
            : "text-white/85 hover:bg-card/[0.06] hover:text-white"
        )}
      >
        {/* Console signal — 2px emerald bar on the active row (no pill). */}
        {isActive && !isCollapsed && (
          <span className="absolute inset-y-0 left-0 w-0.5 origin-center rounded-none bg-[hsl(var(--primary))] animate-pill-appear" />
        )}
        <item.icon
          className={cn(
            "shrink-0 transition-all duration-150",
            isCollapsed ? "w-[17px] h-[17px]" : "w-[15px] h-[15px]",
            isActive ? "text-white" : "text-white/90"
          )}
        />
        {!isCollapsed && (
          <span className={cn(
            "text-[13px] leading-none truncate flex-1 transition-all duration-150",
            isActive ? "font-medium text-white" : "font-normal"
          )}>
            {item.title}
          </span>
        )}
        {item.badge && !isCollapsed && (
          <span className="ml-auto bg-utility-error-600 text-white text-xs px-1.5 py-0.5 rounded-full shrink-0 font-semibold">
            {item.badge}
          </span>
        )}
        {item.badge && isCollapsed && (
          <span className="absolute -top-0.5 -right-0.5 bg-utility-error-600 text-white text-xs w-4 h-4 rounded-full flex items-center justify-center font-bold">
            {item.badge}
          </span>
        )}
      </div>
    </NavLink>
  );

  if (isCollapsed) {
    return (
      <SidebarMenuItem>
        <Tooltip>
          <TooltipTrigger asChild>{inner}</TooltipTrigger>
          <TooltipContent side="right" align="center" className="font-medium">
            {item.title}
          </TooltipContent>
        </Tooltip>
      </SidebarMenuItem>
    );
  }

  return <SidebarMenuItem>{inner}</SidebarMenuItem>;
});
NavItem.displayName = "NavItem";

interface NavGroupProps {
  label: string;
  groupKey: string;
  items: MenuItem[];
  isCollapsed: boolean;
  isExpanded: boolean;
  /** A child route of this group is the current route. */
  containsActive: boolean;
  onToggle: (key: string) => void;
  onNavigate: () => void;
}

const NavGroup = React.memo(
  ({ label, groupKey, items, isCollapsed, isExpanded, containsActive, onToggle, onNavigate }: NavGroupProps) => {
    const contentRef = useRef<HTMLDivElement>(null);
    const [contentHeight, setContentHeight] = useState<number | undefined>(undefined);

    // Re-measure whenever isCollapsed changes (remount scenario) or items change
    useEffect(() => {
      const el = contentRef.current;
      if (!el) return;
      // Measure immediately
      setContentHeight(el.scrollHeight);
      const ro = new ResizeObserver(() => setContentHeight(el.scrollHeight));
      ro.observe(el);
      return () => ro.disconnect();
    }, [isCollapsed, items]);

    if (isCollapsed) {
      return (
        <div className="flex flex-col items-center gap-1 py-1.5">
          <div className="w-5 h-px bg-card/[0.08] my-1" />
          {items.map((item) => (
            <NavItem key={item.path} item={item} isCollapsed={isCollapsed} onNavigate={onNavigate} />
          ))}
        </div>
      );
    }

    return (
      <div data-group={groupKey}>
        <button
          type="button"
          onClick={() => onToggle(groupKey)}
          className="mt-4 flex min-h-7 w-full cursor-pointer select-none items-center gap-1.5 px-2.5 py-0.5 group/label"
          aria-expanded={isExpanded}
        >
          {/* Collapsed group hiding the current route still marks itself. */}
          {containsActive && !isExpanded && (
            <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-[hsl(var(--primary))]" />
          )}
          <span className="console-kicker flex-1 text-left !text-[11px] !font-semibold !text-white/70 transition-colors group-hover/label:!text-white/90">
            {label}
          </span>
          <ChevronDown
            className={cn(
              "w-3.5 h-3.5 shrink-0 text-white/60 group-hover/label:text-white/80 transition-all duration-200",
              isExpanded && "rotate-180"
            )}
          />
        </button>
        <div
          className={cn(
            "overflow-hidden",
            // Only animate when we have a measured height; skip transition on initial mount
            contentHeight !== undefined && "transition-[height,opacity] duration-300 ease-out"
          )}
          style={{
            height: isExpanded ? (contentHeight ?? "auto") : 0,
            opacity: isExpanded ? 1 : 0,
          }}
          aria-hidden={!isExpanded}
        >
          <div ref={contentRef}>
            <SidebarMenu className="px-2 pb-1 gap-0.5">
              {items.map((item) => (
                <NavItem key={item.path} item={item} isCollapsed={isCollapsed} onNavigate={onNavigate} />
              ))}
            </SidebarMenu>
          </div>
        </div>
      </div>
    );
  }
);
NavGroup.displayName = "NavGroup";

const AdminSidebar = () => {
  const location = useLocation();
  const { user } = useAuth();
  const { mutate: logout } = useLogout();
  const { theme, toggle: toggleTheme } = useAdminTheme();
  const dark = theme === "dark";
  const { isMobile, setOpenMobile, open, openMobile } = useSidebar();
  const { openModal } = useModalNavigation();
  const isCollapsed = getSidebarCollapsedState({ isMobile, open, openMobile });
  const { data: unreadData } = useUnreadNotifications();
  const unreadCount = unreadData?.count || 0;

  const [showProfile, setShowProfile] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);

  const topItems = useMemo(() => {
    const items = ADMIN_MENU_ITEMS.filter((i) => i.group === "top");
    return items;
  }, []);

  const filteredMenuItems = ADMIN_MENU_ITEMS;

  const activeGroupKey = useMemo(() => {
    for (const item of filteredMenuItems) {
      const isActive = item.end
        ? location.pathname === item.path
        : location.pathname.startsWith(item.path);
      if (isActive) return item.group;
    }
    return null;
  }, [location.pathname, filteredMenuItems]);

  // The group owning the current route always stays reachable: re-expand it
  // when the route moves (manual collapse still wins until navigation).
  useEffect(() => {
    if (!activeGroupKey) return;
    setExpandedGroups((prev) => (prev.has(activeGroupKey) ? prev : new Set([...prev, activeGroupKey])));
  }, [activeGroupKey]);

  const allGroupKeys = useMemo(
    () => new Set(menuGroups.filter((g) => g.label !== null).map((g) => g.key)),
    []
  );

  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(
    () => new Set(allGroupKeys)
  );

  const autoCollapsedRef = useRef(false);
  const overflowTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Reset auto-collapse state when sidebar opens so groups restore properly
  const prevCollapsedRef = useRef(isCollapsed);
  useEffect(() => {
    if (prevCollapsedRef.current && !isCollapsed) {
      if (autoCollapsedRef.current) {
        autoCollapsedRef.current = false;
        setExpandedGroups(new Set(allGroupKeys));
      }
    }
    prevCollapsedRef.current = isCollapsed;
  }, [isCollapsed, activeGroupKey, allGroupKeys]);

  useEffect(() => {
    let observer: ResizeObserver | null = null;
    const animationFrame = requestAnimationFrame(() => {
      const el = contentRef.current;
      if (!el || isCollapsed) return;

      const checkOverflow = () => {
        if (overflowTimerRef.current) clearTimeout(overflowTimerRef.current);
        overflowTimerRef.current = setTimeout(() => {
          // Skip check if sidebar is currently collapsed (avoids false positives during animation)
          if (!contentRef.current || prevCollapsedRef.current) return;
          const overflowing = el.scrollHeight > el.clientHeight + 2;
          if (overflowing && !autoCollapsedRef.current) {
            autoCollapsedRef.current = true;
            setExpandedGroups(
              activeGroupKey && activeGroupKey !== "top" ? new Set([activeGroupKey]) : new Set()
            );
          } else if (!overflowing && autoCollapsedRef.current) {
            autoCollapsedRef.current = false;
            setExpandedGroups(new Set(allGroupKeys));
          }
        }, 300);
      };

      observer = new ResizeObserver(checkOverflow);
      observer.observe(el);
      checkOverflow();
    });

    return () => {
      cancelAnimationFrame(animationFrame);
      observer?.disconnect();
      if (overflowTimerRef.current) clearTimeout(overflowTimerRef.current);
    };
  }, [isCollapsed, isMobile, activeGroupKey, allGroupKeys]);

  useEffect(() => {
    if (activeGroupKey && activeGroupKey !== "top" && autoCollapsedRef.current) {
      setExpandedGroups(new Set([activeGroupKey]));
    }
  }, [activeGroupKey]);

  const handleToggleGroup = useCallback((key: string) => {
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const handleNavigate = useCallback(() => {
    if (isMobile) setOpenMobile(false);
  }, [isMobile, setOpenMobile]);

  const handleLogout = useCallback(() => {
    // Legacy key outside authManager's stored-profile set.
    localStorage.removeItem("username");
    logout();
  }, [logout]);

  const groupedSections = useMemo(() => menuGroups.filter((g) => g.label !== null), []);

  return (
    <>
      <Sidebar
        collapsible="icon"
        aria-label="Điều hướng chính"
        className="admin-sidebar-surface border-r border-white/[0.06] bg-[hsl(var(--sidebar-background))]"
      >
        {/* Header — logo */}
        <SidebarHeader className="p-0 shrink-0 border-b border-white/[0.06]">
          <div
            className={cn(
              "admin-sidebar-logo flex h-14 items-center",
              isCollapsed ? "justify-center px-1" : "justify-between gap-2 px-3"
            )}
          >
            {isCollapsed ? (
              <SidebarToggle />
            ) : (
              <>
                <div className="flex min-w-0 items-center gap-2.5" aria-label="TingTing">
                  <img src="/logo-square.png" alt="" aria-hidden="true" className="h-7 w-7 object-contain" />
                  <img src="/tingting-white.png" alt="TingTing" className="admin-logo-white h-6 w-auto object-contain" />
                  <img src="/tingting-black.png" alt="" aria-hidden="true" className="admin-logo-black hidden h-6 w-auto object-contain" />
                </div>
                <SidebarToggle />
              </>
            )}
          </div>
        </SidebarHeader>

        {/* Nav */}
        <SidebarContent
          ref={contentRef}
          className="py-2 overflow-y-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]"
        >
          {/* Top items */}
          <SidebarMenu className={cn("px-2 gap-0.5", isCollapsed && "items-center")}>
            {topItems.map((item) => (
              <NavItem key={item.path} item={item} isCollapsed={isCollapsed} onNavigate={handleNavigate} />
            ))}
          </SidebarMenu>

          {/* Grouped sections */}
          {groupedSections.map(({ key, label }) => {
            const items = filteredMenuItems.filter((i) => i.group === key);
            if (!items.length) return null;
            return (
              <NavGroup
                key={key}
                label={label!}
                groupKey={key}
                items={items}
                isCollapsed={isCollapsed}
                isExpanded={expandedGroups.has(key)}
                containsActive={key === activeGroupKey}
                onToggle={handleToggleGroup}
                onNavigate={handleNavigate}
              />
            );
          })}
        </SidebarContent>

        {/* Quick actions: version + notifications + appearance — own row ABOVE
            the footer separator: version flush left, buttons
            clustered right when expanded; stacked and centered on the
            collapsed rail (version hidden); reachable directly outside the
            account menu. */}
        <div className={cn("flex px-2 pb-1.5", isCollapsed ? "flex-col items-center gap-1" : "items-center gap-1.5")}>
            {!isCollapsed && (
              <p className="mr-auto text-xs text-white/70 tracking-wide select-none whitespace-nowrap">
                v{__APP_VERSION__}
              </p>
            )}
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  aria-label={unreadCount > 0 ? `Thông báo (${unreadCount} chưa đọc)` : "Thông báo"}
                  onClick={() => openModal(MODAL_IDS.NOTIFICATION_SHEET)}
                  className={quickActionButtonClass}
                >
                  <Bell01 className="h-4 w-4" aria-hidden="true" />
                  {unreadCount > 0 && (
                    <span className={cn(
                      "absolute -top-1 -right-1 h-4 min-w-4 flex items-center justify-center px-1",
                      "text-xs font-semibold rounded-full bg-utility-error-600 text-white",
                      "animate-badge-pulse"
                    )}>
                      {unreadCount > 99 ? '99+' : unreadCount}
                    </span>
                  )}
                </button>
              </TooltipTrigger>
              <TooltipContent side={isCollapsed ? "right" : "left"}>Thông báo</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  aria-label={dark ? "Chế độ sáng" : "Chế độ tối"}
                  onClick={toggleTheme}
                  className={quickActionButtonClass}
                >
                  {dark ? (
                    <Sun className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Moon01 className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </TooltipTrigger>
              <TooltipContent side={isCollapsed ? "right" : "left"}>{dark ? "Chế độ sáng" : "Chế độ tối"}</TooltipContent>
            </Tooltip>
          </div>

        {/* Footer — user menu */}
        <SidebarSeparator className="bg-card/[0.06] m-0 shrink-0" />
        <SidebarFooter className="p-2 shrink-0">
          <div className={cn("flex gap-2", isCollapsed ? "flex-col items-center" : "items-center")}>
          <DropdownMenu open={accountMenuOpen} onOpenChange={setAccountMenuOpen}>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label={user ? `Tài khoản: ${user.name}` : "Tài khoản"}
                  aria-haspopup="menu"
                  className={cn(
                    "admin-sidebar-account relative flex items-center w-full rounded-xl transition-all duration-200 cursor-pointer outline-none",
                    "bg-card/[0.04] border border-white/[0.06]",
                    "hover:bg-card/[0.08] hover:border-white/[0.1]",
                    isCollapsed ? "h-9 w-9 justify-center self-center" : "h-auto min-h-11 min-w-0 flex-1 px-2.5 py-2 gap-2.5 lg:min-h-[40px]"
                  )}
                >
                  {isCollapsed && user && (
                    // Neutral glyph rather than a letter monogram, so the
                    // collapsed rail matches the avatar language used everywhere
                    // else.
                    <img
                      src={generateAvatarUrl()}
                      alt=""
                      aria-hidden="true"
                      className="h-6 w-6 rounded-full"
                    />
                  )}
                  {!isCollapsed && user && (
                    <>
                      <div className="flex flex-col min-w-0 flex-1 text-left">
                        <span className="text-xs text-white/75 truncate leading-tight font-semibold tracking-wide">Xin chào</span>
                        <span className="text-base font-medium truncate leading-tight text-white/90">{user.name}</span>
                      </div>
                      <ChevronUp className="w-3.5 h-3.5 shrink-0 text-white/60" />
                    </>
                  )}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                className="z-50 w-56"
                side="top"
                align={isCollapsed ? "center" : "end"}
                sideOffset={6}
              >
                {user && (
                  <>
                    <DropdownMenuLabel className="font-normal">
                      <div className="flex flex-col gap-0.5">
                        <p className="text-sm font-semibold">{user.name}</p>
                        <p className="text-xs text-muted-foreground">{user.email}</p>
                        <p className="text-xs text-muted-foreground">{roleLabel(user.role)}</p>
                      </div>
                    </DropdownMenuLabel>
                    <DropdownMenuSeparator />
                  </>
                )}
                {/* PAYSUB-130: close the account menu before its sheet/modal
                    opens — a modal mounted in the same tick stacked under the
                    still-open dropdown. */}
                <DropdownMenuItem onClick={() => { setAccountMenuOpen(false); setTimeout(() => setShowProfile(true), 0); }}>
                  <UserCircle className="mr-2 h-4 w-4" aria-hidden="true" />
                  Thông tin cá nhân
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => { setAccountMenuOpen(false); setTimeout(() => openModal(MODAL_IDS.CHANGE_PASSWORD), 0); }}>
                  <Key01 className="mr-2 h-4 w-4" aria-hidden="true" />
                  Đổi mật khẩu
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={handleLogout} className="text-fg-error-primary focus:text-fg-error-primary">
                  <LogOut01 className="mr-2 h-4 w-4" aria-hidden="true" />
                  Đăng xuất
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

        </SidebarFooter>
      </Sidebar>

      <UserProfileSheet isOpen={showProfile} onClose={() => setShowProfile(false)} />
    </>
  );
};

export default AdminSidebar;
