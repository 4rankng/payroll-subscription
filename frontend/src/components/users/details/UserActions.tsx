import { Button } from "@/components/ui/button";
import { memo } from "react";
import { cn } from "@/lib/utils";
import { Pencil, Check, X, Trash2, KeyRound } from "lucide-react";

interface UserActionsProps {
  isEditing: boolean;
  onEdit: () => void;
  onSave: () => void;
  onCancel: () => void;
  onDelete: () => void;
  onResetPassword: () => void;
  loading?: boolean;
}

export const UserActions = memo(({
  isEditing,
  onEdit,
  onSave,
  onCancel,
  onDelete,
  onResetPassword,
  loading = false,
}: UserActionsProps) => {
  if (isEditing) {
    return (
      <>
        <Button
          variant="ghost"
          size="sm"
          onClick={onCancel}
          disabled={loading}
          className="min-h-11 flex-1 text-muted-foreground hover:text-foreground"
        >
          <X className="w-3.5 h-3.5 mr-1.5" />
          Hủy
        </Button>
        <Button
          variant="default"
          size="sm"
          onClick={onSave}
          disabled={loading}
          className="min-h-11 flex-1"
        >
          <Check className="w-3.5 h-3.5 mr-1.5" />
          Lưu thay đổi
        </Button>
      </>
    );
  }

  return (
    <>
      {/* Account actions — icon + text so they are discoverable at a glance */}
      <div className="flex flex-wrap gap-1.5">
        <Button
          variant="ghost"
          size="sm"
          onClick={onResetPassword}
          disabled={loading}
          className="min-h-11 px-3 text-muted-foreground hover:text-foreground hover:bg-muted"
        >
          <KeyRound className="w-3.5 h-3.5 mr-1.5" />
          Đặt lại mật khẩu
        </Button>

        <Button
          variant="ghost"
          size="sm"
          onClick={onDelete}
          disabled={loading}
          className="min-h-11 px-3 text-muted-foreground hover:text-destructive hover:bg-destructive/8"
        >
          <Trash2 className="w-3.5 h-3.5 mr-1.5" />
          Xóa người dùng
        </Button>
      </div>

      {/* Spacer */}
      <div className="flex-1" />

      {/* Primary action */}
      <Button
        variant="outline"
        size="sm"
        onClick={onEdit}
        disabled={loading}
        className="min-h-11 px-4"
      >
        <Pencil className="w-3.5 h-3.5 mr-1.5" />
        Chỉnh sửa
      </Button>
    </>
  );
});

UserActions.displayName = "UserActions";
