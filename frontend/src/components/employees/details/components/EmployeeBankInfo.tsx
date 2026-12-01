import { Building, CreditCard, User, AlertCircle } from "lucide-react";
import type { EmployeeDetailsProps } from "../types";

export function EmployeeBankInfo({ employee }: EmployeeDetailsProps) {
  const hasBankDetails = employee.bank_account_number || employee.bank;

  if (!hasBankDetails) {
    return (
      <div className="flex items-start gap-3 p-3 bg-warning/10 border border-warning/30 rounded-lg">
        <AlertCircle className="w-4 h-4 text-warning shrink-0 mt-0.5" />
        <div>
          <p className="text-sm font-medium text-warning">Chưa có thông tin ngân hàng</p>
          <p className="text-xs text-warning mt-0.5">Cập nhật để thực hiện thanh toán</p>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-muted/30 rounded-lg px-3 py-1">
      <div className="flex flex-col gap-1 py-2 border-b border-border/65 min-[360px]:flex-row min-[360px]:items-baseline min-[360px]:justify-between">
        <span className="text-xs text-muted-foreground shrink-0 flex items-center gap-1">
          <Building className="w-3 h-3" />Ngân hàng
        </span>
        <span className="text-xs font-medium break-words min-[360px]:text-right">{employee.bank?.branch_name || '-'}</span>
      </div>
      <div className="flex flex-col gap-1 py-2 border-b border-border/65 min-[360px]:flex-row min-[360px]:items-baseline min-[360px]:justify-between">
        <span className="text-xs text-muted-foreground shrink-0 flex items-center gap-1">
          <CreditCard className="w-3 h-3" />Số TK
        </span>
        <span className="text-xs font-mono font-medium break-all min-[360px]:text-right">{employee.bank_account_number || '-'}</span>
      </div>
      <div className="flex flex-col gap-1 py-2 min-[360px]:flex-row min-[360px]:items-baseline min-[360px]:justify-between">
        <span className="text-xs text-muted-foreground shrink-0 flex items-center gap-1">
          <User className="w-3 h-3" />Chủ TK
        </span>
        <span className="text-xs font-medium break-words min-[360px]:text-right">{employee.bank_account_name || '-'}</span>
      </div>
    </div>
  );
}
