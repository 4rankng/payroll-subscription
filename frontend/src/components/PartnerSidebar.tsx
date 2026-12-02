import React, { useState, useCallback } from "react";
import { NavLink, useLocation } from "react-router-dom";
import {
  Bell01,
  Briefcase01,
  Calendar,
  Grid01,
  Key01,
  Moon01,
  LogOut01,
  Sun,
  UserCircle,
  Users01,
  Wallet01,
  ChevronSelectorVertical,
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
import { useUnreadNotifications } from "@/hooks/api/useNotifications";
import { useModalNavigation } from "@/hooks/useModalNavigation";
import { useAdminTheme } from "@/hooks/useAdminTheme";
import { MODAL_IDS } from "@/constants/modalRegistry";
import { partnerNavItems, type PartnerNavItem } from "@/config/partnerNav";


interface NavItemProps {
  item: PartnerNavItem;
  isCollapsed: boolean;
  onNavigate: () => void;
}

const NavItem = React.memo(({ item, isCollapsed, onNavigate }: NavItemProps) => {
  const location = useLocation();
  const isActive = item.end
    ? location.pathname === item.path
    : location.pathname.startsWith(item.path);

  const inner = (
    <NavLink
      to={item.path}
      end={item.end}
      className="block w-full rounded-xl outline-white/70 transition duration-100 ease-linear focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2"
      onClick={onNavigate}
    >
      <div
        className={cn(
          "relative flex items-center gap-2.5 rounded-lg transition-colors duration-150 cursor-pointer select-none",
          isCollapsed
            ? isActive
              ? "h-9 w-9 justify-center mx-auto bg-card/[0.08] ring-1 ring-white/[0.12]"
              : "h-9 w-9 justify-center mx-auto"
            : "h-9 px-2.5",
          isActive
            ? "bg-[hsl(var(--primary)/0.08)] text-white"
            : "text-white/80 hover:bg-card/10 hover:text-white"
        )}
      >
        {isActive && !isCollapsed && (
          <span className="absolute inset-y-0 left-0 w-0.5 rounded-none bg-[hsl(var(--primary))]" />
        )}
        <item.icon
          aria-hidden="true"
          className={cn(
            "shrink-0",
            isCollapsed ? "w-[17px] h-[17px]" : "w-4 h-4",
            isActive ? "text-white" : "text-white/80"
          )}
        />
        {!isCollapsed && (
          <span className={cn(
            "text-[13px] leading-snug truncate flex-1",
            isActive ? "font-medium text-white" : "font-normal"
          )}>
            {item.title}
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

const PartnerSidebar = () => {
  const { user } = useAuth();
  const { mutate: logout } = useLogout();
  const menuItems = partnerNavItems(user?.role);
  const { theme, toggle: toggleTheme } = useAdminTheme();
  const dark = theme === "dark";
  const { data: unreadData } = useUnreadNotifications();
  const unreadCount = unreadData?.count || 0;
  const { isMobile, setOpenMobile, open, openMobile } = useSidebar();
  const { openModal } = useModalNavigation();
  const isCollapsed = getSidebarCollapsedState({ isMobile, open, openMobile });

  const [showProfile, setShowProfile] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);

  const handleNavigate = useCallback(() => {
    if (isMobile) setOpenMobile(false);
  }, [isMobile, setOpenMobile]);

  const handleLogout = useCallback(() => {
    // Legacy key outside authManager's stored-profile set.
    localStorage.removeItem("username");
    logout();
  }, [logout]);

  return (
    <>
      <Sidebar
        collapsible="icon"
        aria-label="Điều hướng chính"
        className="partner-sidebar-surface border-r border-white/[0.06] bg-[hsl(var(--sidebar-background))]"
      >
        {/* Header — logo */}
        <SidebarHeader className="p-0 shrink-0 border-b border-white/[0.06]">
          <div
            className={cn(
              "flex h-14 items-center",
              isCollapsed ? "justify-center px-1" : "justify-between gap-2 px-3"
            )}
          >
            {!isCollapsed && (
              <>
                <img src="/logo-square.png" alt="" aria-hidden="true" className="h-7 w-7 shrink-0 object-contain" />
                <img src="/tingting-white.png" alt="TingTing" className="admin-logo-white h-7 object-contain" />
                <img src="/tingting-black.png" alt="" aria-hidden="true" className="admin-logo-black hidden h-7 object-contain" />
              </>
            )}
            <SidebarToggle />
          </div>
        </SidebarHeader>

        {/* Nav */}
        <SidebarContent className="py-2 overflow-y-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
          <SidebarMenu className={cn("px-2 gap-0.5", isCollapsed && "items-center")}>
            {menuItems.map((item) => (
              <NavItem key={item.path} item={item} isCollapsed={isCollapsed} onNavigate={handleNavigate} />
            ))}
          </SidebarMenu>
        </SidebarContent>

        {/* Quick actions: version + notifications + appearance — own row above
            the footer separator: version flush left, buttons clustered right
            when expanded; stacked and centered on the collapsed rail (version
            hidden); reachable directly outside the account menu. */}
        <div className={cn("flex px-2 pb-1.5", isCollapsed ? "flex-col items-center gap-1" : "items-center gap-1.5")}>
            {!isCollapsed && (
              <p className="mr-auto text-xs text-white/70 tracking-wide select-none whitespace-nowrap">
                v{__APP_VERSION__}
              </p>
            )}
            {/* PAYSUB-128: restore the notification bell for the partner
                shell (giamdoc/quanly/ketoan) — same quick-action row and
                drawer entry as the admin sidebar. */}
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  aria-label={unreadCount > 0 ? `Thông báo (${unreadCount} chưa đọc)` : "Thông báo"}
                  onClick={() => openModal(MODAL_IDS.NOTIFICATION_SHEET)}
                  className={cn(
                    "relative flex shrink-0 items-center justify-center rounded-xl border border-white/[0.06] bg-card/[0.04]",
                    "transition-all duration-200 hover:bg-card/[0.08] hover:border-white/[0.1] hover:text-white",
                    "outline-white/70 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2",
                    "h-8 w-8 text-white/80",
                  )}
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
                  onClick={toggleTheme}
                  aria-label={dark ? "Chế độ sáng" : "Chế độ tối"}
                  className={cn(
                    "relative flex shrink-0 items-center justify-center rounded-xl border border-white/[0.06] bg-card/[0.04]",
                    "transition-all duration-200 hover:bg-card/[0.08] hover:border-white/[0.1] hover:text-white",
                    "outline-white/70 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2",
                    "h-8 w-8 text-white/80",
                  )}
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
          {/* The account pill keeps the full footer width on its own row;
              The squeeze concern lives on — the pill never shares its
              row. */}
          <div className={cn("flex", isCollapsed ? "flex-col items-center" : "items-center")}>
          <DropdownMenu open={accountMenuOpen} onOpenChange={setAccountMenuOpen}>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className={cn(
                  "relative flex items-center w-full rounded-xl transition-all duration-200 cursor-pointer",
                  "outline-white/70 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2",
                  "bg-card/[0.04] border border-white/[0.06]",
                  "hover:bg-card/[0.08] hover:border-white/[0.1]",
                  isCollapsed ? "h-9 w-9 justify-center self-center" : "h-auto min-h-[40px] px-2.5 py-2 gap-2.5 flex-1 min-w-0"
                )}
              >
                {isCollapsed && user && (
                  <span className="text-xs font-bold text-white/80">
                    {user.name?.charAt(0)?.toUpperCase() || "U"}
                  </span>
                )}
                {!isCollapsed && user && (
                  <>
                    <div className="flex flex-col min-w-0 flex-1 text-left">
                      <span className="text-xs text-white/45 truncate leading-tight font-semibold tracking-wide">Xin chào</span>
                      <span className="text-[12.5px] font-semibold truncate leading-tight text-white/90">{user.name}</span>
                    </div>
                    <ChevronSelectorVertical className="w-3.5 h-3.5 shrink-0 text-white/45" aria-hidden="true" />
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
              <DropdownMenuItem onClick={handleLogout} className="text-destructive focus:text-destructive">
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

export default PartnerSidebar;
