import { useState } from 'react';
import { Key01, LogOut01, UserCircle } from '@untitledui/icons';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { UserAvatar } from '@/components/ui/user-avatar';
import { UserProfileSheet } from '@/components/sheets/UserProfileSheet';
import { useAuth } from '@/contexts';
import { useLogout } from '@/hooks/api/useAuth';
import { useModalNavigation } from '@/hooks/useModalNavigation';
import { MODAL_IDS } from '@/constants/modalRegistry';
import { cn } from '@/lib/utils';
import type { AppRole } from '@/lib/auth';

interface UserAvatarDropdownProps {
  className?: string;
}

export const UserAvatarDropdown = ({ className }: UserAvatarDropdownProps) => {
  const { user } = useAuth();
  const { mutate: logout } = useLogout();
  const { openModal } = useModalNavigation();
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  if (!user) return null;

  const getRoleText = (role: AppRole): string => {
    if (role === 'admin') return 'Quản trị viên';
    if (role === 'quanly') return 'Quản lý';
    if (role === 'ketoan') return 'Kế toán';
    if (role === 'giamdoc') return 'Giám đốc';
    return 'Nhân viên';
  };

  // PAYSUB-130: the profile menu closes before its sheet/modal opens — a
  // modal mounted in the same tick stacked under the still-open dropdown.
  const handleViewProfile = () => {
    setMenuOpen(false);
    setTimeout(() => setIsProfileOpen(true), 0);
  };

  const handleChangePassword = () => {
    setMenuOpen(false);
    setTimeout(() => openModal(MODAL_IDS.CHANGE_PASSWORD), 0);
  };

  const handleLogout = () => {
    logout();
  };

  return (
    <>
      <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            className={cn(
              "relative h-11 w-11 rounded-full hover:bg-accent hover:text-accent-foreground p-0",
              className
            )}
            aria-label="Menu người dùng"
          >
            <UserAvatar
              email={user.email}
              name={user.name}
              username={user.username}
              size="md"
              className="h-8 w-8"
            />
          </Button>
        </DropdownMenuTrigger>

        <DropdownMenuContent
          className="z-50 w-56 max-h-[80vh] overflow-y-auto"
          align="end"
          side="bottom"
          sideOffset={6}
          avoidCollisions={false}
          forceMount
        >
        <DropdownMenuLabel className="font-normal">
          <div className="flex flex-col space-y-1">
            <p className="typography-body-medium leading-none">{user.name}</p>
            <p className="typography-body-small leading-none text-muted-foreground">
              {user.email}
            </p>
            <p className="typography-body-small leading-none text-muted-foreground">
              {getRoleText(user.role)}
            </p>
          </div>
        </DropdownMenuLabel>

        <DropdownMenuSeparator />

        <DropdownMenuItem onClick={handleViewProfile}>
          <UserCircle className="mr-2 h-4 w-4" aria-hidden="true" />
          <span>Thông tin cá nhân</span>
        </DropdownMenuItem>

        <DropdownMenuItem onClick={handleChangePassword}>
          <Key01 className="mr-2 h-4 w-4" aria-hidden="true" />
          <span>Đổi mật khẩu</span>
        </DropdownMenuItem>

        <DropdownMenuSeparator />

        <DropdownMenuItem
          onClick={handleLogout}
          className="text-destructive focus:text-destructive"
        >
          <LogOut01 className="mr-2 h-4 w-4" aria-hidden="true" />
          <span>Đăng xuất</span>
        </DropdownMenuItem>
        </DropdownMenuContent>
    </DropdownMenu>

    <UserProfileSheet
      isOpen={isProfileOpen}
      onClose={() => setIsProfileOpen(false)}
    />
    </>
  );
};
