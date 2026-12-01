import React from "react";
import { UserAvatar } from "@/components/ui/user-avatar";
import { EmptyState } from "@/components/shared/EmptyState";
import type { User } from "@/types/user";

interface UserMobileListProps {
  users: User[];
  onRowClick?: (user: User) => void;
  emptyState?: React.ReactNode;
}

const ROLE_CONFIG = {
  admin: {
    label: "Quản trị viên",
    dot: "bg-red-500",
    card: "border-red-200 bg-red-50/60",
    name: "text-red-900",
    sub: "text-red-700",
  },
  quanly: {
    label: "Quản lý",
    dot: "bg-blue-500",
    card: "border-blue-200 bg-blue-50/60",
    name: "text-blue-900",
    sub: "text-blue-700",
  },
  ketoan: {
    label: "Kế toán",
    dot: "bg-amber-500",
    card: "border-amber-200 bg-amber-50/60",
    name: "text-amber-900",
    sub: "text-amber-800",
  },
  giamdoc: {
    label: "Giám đốc",
    dot: "bg-purple-500",
    card: "border-purple-200 bg-purple-50/60",
    name: "text-purple-900",
    sub: "text-purple-800",
  },
  nhanvien: {
    label: "Nhân viên",
    dot: "bg-gray-400",
    card: "border-border/60 bg-card",
    name: "text-foreground",
    sub: "text-muted-foreground",
  },
} as const;

type Role = keyof typeof ROLE_CONFIG;

const UserGridCard = React.memo(function UserGridCard({
  user,
  onRowClick,
}: {
  user: User;
  onRowClick?: (user: User) => void;
}) {
  const cfg = ROLE_CONFIG[(user.role as Role)] ?? ROLE_CONFIG.nhanvien;

  return (
    <button
      type="button"
      onClick={() => onRowClick?.(user)}
      className={`flex w-full flex-col items-center gap-1.5 rounded-lg border p-2.5 text-center transition-all active:scale-[0.98] active:brightness-95 touch-manipulation ${cfg.card}`}
      aria-label={`Xem chi tiết ${user.fullname}`}
    >
      <div className="relative">
        <UserAvatar
          name={user.fullname}
          username={user.username}
          size="md"
          className="ring-2 ring-background"
        />
        {/* Role dot */}
        <span className={`absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full ring-2 ring-background ${cfg.dot}`} />
      </div>
      <div className="w-full min-w-0">
        <p className={`line-clamp-2 min-h-8 break-words text-xs font-semibold leading-4 ${cfg.name}`}>{user.fullname}</p>
        <p className={`mt-0.5 truncate text-xs ${cfg.sub}`}>@{user.username}</p>
        <p className={`mt-0.5 text-xs font-medium leading-4 ${cfg.sub}`}>{cfg.label}</p>
        <p className={`mt-0.5 truncate text-xs ${cfg.sub}`}>CCCD {user.cccd || "—"}</p>
      </div>
    </button>
  );
});

export function UserMobileList({ users, onRowClick, emptyState }: UserMobileListProps) {
  if (users.length === 0) {
    return (
      emptyState || <EmptyState title="Không tìm thấy người dùng nào" description="Không có dữ liệu để hiển thị." size="sm" />
    );
  }

  return (
    <div className="w-full space-y-3">
      {/* Grid */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {users.map((user) => (
          <UserGridCard key={user.id} user={user} onRowClick={onRowClick} />
        ))}
      </div>
    </div>
  );
}
