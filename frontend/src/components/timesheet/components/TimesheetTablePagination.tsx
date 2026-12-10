import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const DEFAULT_PAGE_SIZE_OPTIONS = [20, 50, 100, 200];

interface TimesheetTablePaginationProps {
  page: number;
  pageSize: number;
  totalPages: number;
  totalRecords: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (size: number) => void;
  pageSizeOptions?: number[];
  label?: string;
}

export function TimesheetTablePagination({
  page,
  pageSize,
  totalPages,
  totalRecords,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = DEFAULT_PAGE_SIZE_OPTIONS,
  label = "nhân viên",
}: TimesheetTablePaginationProps) {
  if (totalRecords === 0) return null;

  // The current size must always be selectable so the user can shrink back
  // after picking a large size (e.g. the server clamps a requested size).
  const options =
    pageSizeOptions.includes(pageSize)
      ? pageSizeOptions
      : [...pageSizeOptions, pageSize].sort((a, b) => a - b);

  return (
    <div className="flex items-center justify-between gap-3 px-3 py-2 sm:px-4">
      <p className="text-xs text-muted-foreground tabular-nums">
        {Math.min((page - 1) * pageSize + 1, totalRecords)}–
        {Math.min(page * pageSize, totalRecords)} / {totalRecords} {label}
      </p>
      <div className="flex items-center gap-2">
        {onPageSizeChange && (
          <div className="flex items-center gap-1.5">
            <Select
              value={String(pageSize)}
              onValueChange={(value) => onPageSizeChange(Number(value))}
            >
              <SelectTrigger className="h-8 w-[76px] px-2 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {options.map((size) => (
                  <SelectItem key={size} value={String(size)} className="text-xs">
                    {size}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <span className="text-xs text-muted-foreground">/ trang</span>
          </div>
        )}
        {totalPages > 1 && (
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="sm"
              className="h-8 px-3 text-xs"
              onClick={() => onPageChange(page - 1)}
              disabled={page <= 1}
            >
              Trước
            </Button>
            <span className="px-2 text-xs font-medium tabular-nums text-muted-foreground">
              {page} / {totalPages}
            </span>
            <Button
              variant="outline"
              size="sm"
              className="h-8 px-3 text-xs"
              onClick={() => onPageChange(page + 1)}
              disabled={page >= totalPages}
            >
              Sau
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
