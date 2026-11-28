import { type ReactNode } from "react";
import { cn } from "@/lib/utils";

interface MobilePageShellProps {
  children: ReactNode;
  className?: string;
}

export function MobilePageShell({ children, className }: MobilePageShellProps) {
  return (
    <div
      className={cn(
        "min-h-[100dvh] max-w-full overflow-x-clip bg-[hsl(var(--surface-page))]",
        "[--mobile-nonsticky-header-top-padding:0.75rem]",
        "px-3 pb-[var(--mobile-page-bottom-padding,calc(4.25rem_+_env(safe-area-inset-bottom)))] pt-[var(--mobile-page-top-padding,calc(0.5rem+env(safe-area-inset-top)))]",
        className,
      )}
    >
      {children}
    </div>
  );
}

interface MobileSurfaceProps {
  children: ReactNode;
  className?: string;
}

export function MobileSurface({ children, className }: MobileSurfaceProps) {
  return (
    <section
      className={cn(
        "overflow-hidden rounded-lg border border-[hsl(var(--surface-border))] bg-card shadow-none",
        className,
      )}
    >
      {children}
    </section>
  );
}
