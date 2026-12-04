import { useParams, useLocation } from 'react-router-dom';
// UU PRO restyle (W13c): lucide → verified @untitledui/icons; error/warning
// accents on the UU utility ladders. Validation flow and copy byte-preserved.
// State machine + FieldFeedback live in the shared core (components/payrates).
import { getConsoleKicker } from '@/lib/console';
import {
  ArrowLeft,
  CalendarDate,
  Lock01,
  Save01,
  Zap,
} from '@untitledui/icons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { PayratePeriodStrip } from '@/components/payrates/components/PayratePeriodStrip';
import { PayrateMatrixEditor } from '@/components/payrates/components/PayrateMatrixEditor';
import { FlexiblePayrateEditor } from '@/components/payrates/components/FlexiblePayrateEditor';
import { PayrateFieldFeedback, payrateFieldBorderClass as fieldBorderClass } from '@/components/payrates/PayrateFieldFeedback';
import { usePayrateEdit } from '@/components/payrates/usePayrateEdit';
import { formatIsoDateDisplay } from '@/utils/dateHelpers';
import { cn } from '@/lib/utils';

// ── Page ─────────────────────────────────────────────────────────────────────

export default function PayrateEditPage() {
  const { projectId, payrateId } = useParams<{ projectId: string; payrateId: string }>();
  const location = useLocation();

  const core = usePayrateEdit(projectId, payrateId);
  const {
    project,
    allPayRatesData,
    editorMode,
    isNew,
    isFlexible,
    config,
    setConfig,
    saveStep,
    setSaveStep,
    sf,
    validateError,
    hasAttemptedSave,
    ratesInputValid,
    handleRatesValidityChange,
    fromDateRef,
    minFromDate,
    clientValidation,
    diffSummary,
    isEnded,
    ratesLocked,
    fromDateLocked,
    handleRatesChange,
    clearServerField,
    goBack,
    handleValidate,
    handleConfirmSave,
    isLoading,
    isLoadingProject,
    isValidating,
    isSaving,
    canProceed,
  } = core;

  return (
    <div className="flex flex-col min-h-screen bg-card">

      {/* ── Top bar ── */}
      <header className="sticky top-0 z-20 bg-card border-b border-border">
        <div className="px-4 sm:px-6 h-14 flex items-center gap-3">
          <button onClick={goBack} className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors shrink-0">
            <ArrowLeft className="h-4 w-4" />
            Quay lại
          </button>
          <div className="h-4 w-px bg-border shrink-0" />
          <div className="flex-1 min-w-0">
            {isLoadingProject
              ? <Skeleton className="h-4 w-32" />
              : <span className="text-sm font-medium truncate">{project?.name}</span>}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button variant="ghost" size="sm" onClick={goBack} disabled={isValidating || isSaving} className="hidden sm:flex">
              Hủy
            </Button>
            <Button size="sm" variant="default" onClick={handleValidate} disabled={isValidating || isSaving || !canProceed || isEnded || !ratesInputValid} className="min-w-[130px]">
              {isValidating || isSaving ? (
                <span className="flex items-center gap-1.5">
                  <span className="h-3.5 w-3.5 rounded-full border-2 border-current border-t-transparent animate-spin" />
                  {isSaving ? 'Đang lưu...' : 'Đang kiểm tra...'}
                </span>
              ) : (
                <span className="flex items-center gap-1.5">
                  <Save01 className="h-3.5 w-3.5" />
                  {editorMode === 'create' ? 'Tạo cấu hình' : 'Lưu thay đổi'}
                </span>
              )}
            </Button>
          </div>
        </div>
      </header>

      {/* ── Page title ── */}
      <div className="w-full px-4 sm:px-6 pt-4">
        <div className="console-page-header pr-4">
          <p className="console-kicker mb-1">{getConsoleKicker(location.pathname)}</p>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-xl font-semibold">
              {isNew ? 'Tạo cấu hình lương mới' : 'Chỉnh sửa cấu hình lương'}
            </h1>
            {isFlexible && (
              <span className="inline-flex items-center gap-1 text-xs font-medium bg-utility-success-100 text-fg-success-primary border border-utility-success-200 px-2 py-0.5 rounded-full">
                <Zap className="h-3 w-3" />
                Linh hoạt
              </span>
            )}
          </div>
          <p className="text-sm text-muted-foreground mt-0.5">
            {isNew
              ? isFlexible
                ? 'Thiết lập ca làm việc (khung giờ) và mức lương theo vị trí, loại ngày'
                : 'Thiết lập mức lương theo vị trí, loại ngày và khung giờ'
              : 'Cập nhật mức lương cho cấu hình hiện tại'}
          </p>
        </div>
      </div>

      {/* ── Body ── */}
      <main className="flex-1 w-full px-4 sm:px-6 py-4 space-y-5">
        {isLoading ? (
          <div className="space-y-4">
            <div className="console-panel p-3">
              <Skeleton className="h-20 w-full" />
            </div>
            <div className="console-panel p-3">
              <Skeleton className="h-64 w-full" />
            </div>
          </div>
        ) : (
          <>
            {/* ── Validate error banner ── */}
            {validateError && (
              <div className="flex items-center gap-2 rounded-xl border border-utility-error-200 bg-utility-error-50 px-4 py-3 text-sm text-fg-error-primary">
                <span>⚠</span>
                <span>{validateError}</span>
              </div>
            )}

            {/* ── Compact editor controls ── */}
            <section className="console-panel">
              <div className="console-panel-body grid gap-4 md:grid-cols-[minmax(0,1fr)_auto] md:items-start">
                {!isFlexible ? (
                  <div className="min-w-0">
                    <div className="flex items-center gap-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/5 text-primary">
                        <CalendarDate className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Hiệu lực cấu hình</p>
                        <p className="text-xs text-muted-foreground">Áp dụng liên tục từ ngày bắt đầu</p>
                      </div>
                      <div className="ml-2 flex flex-col gap-1">
                        <Label htmlFor="fromDate" className={cn(
                          "flex items-center gap-1 text-xs font-medium",
                          fromDateLocked ? "text-muted-foreground" : "text-foreground",
                          sf?.effective_from.status === 'error' && "text-utility-error-700",
                        )}>
                          Từ ngày <span className="text-destructive">*</span>
                          {fromDateLocked && <Lock01 className="h-3 w-3" aria-hidden="true" />}
                        </Label>
                        <Input
                          ref={fromDateRef}
                          id="fromDate"
                          type="date"
                          value={config.fromDate || ''}
                          readOnly={fromDateLocked}
                          min={minFromDate}
                          onChange={e => {
                            if (fromDateLocked) return;
                            setConfig(prev => ({ ...prev, fromDate: e.target.value }));
                            clearServerField('effective_from');
                          }}
                          className={cn(
                            "h-8 w-44 text-sm",
                            fromDateLocked && "cursor-not-allowed bg-muted/50 opacity-60",
                            fieldBorderClass(sf?.effective_from),
                          )}
                        />
                      </div>
                    </div>
                    <div className="ml-12 max-w-xl space-y-2">
                      <PayratePeriodStrip payrates={allPayRatesData?.data ?? []} selectedDate={config.fromDate} />
                      {isNew && core.latestPayrate && (
                        <p className="mb-1 text-xs text-muted-foreground">
                          Cấu hình áp dụng từ ngày này trở đi. Bảng chấm công chưa thanh toán/chưa duyệt từ ngày đó sẽ được tính lại theo mức mới. Muốn sửa mức lương đang chạy, hãy quay lại chỉnh sửa cấu hình hiện tại.
                        </p>
                      )}
                      {isEnded && (
                        <p className="mb-1 text-xs text-muted-foreground">
                          Cấu hình đã bị thay thế bởi cấu hình mới hơn — chỉ xem lịch sử. Hãy chỉnh sửa cấu hình lương hiện hành.
                        </p>
                      )}
                      <PayrateFieldFeedback
                        field={sf?.effective_from}
                        onApplySuggestion={v => {
                          setConfig(prev => ({ ...prev, fromDate: v }));
                          clearServerField('effective_from');
                        }}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-3 py-1">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/5 text-primary">
                      <Zap className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Cấu hình linh hoạt</p>
                      <p className="text-xs text-muted-foreground">Quản lý vị trí, ca làm việc và mức lương</p>
                    </div>
                  </div>
                )}

                <div className="md:pt-1" />
              </div>
            </section>

            {/* ── Client-side validation — only shown after first save attempt ── */}
            {hasAttemptedSave && !clientValidation.valid && (
              <div className="flex items-start gap-2 rounded-xl border border-utility-warning-200 bg-utility-warning-50 px-4 py-3 text-sm text-utility-warning-700">
                <span className="shrink-0 mt-0.5">⚠</span>
                <ul className="space-y-0.5">
                  {clientValidation.errors?.map((e, i) => <li key={i}>{e}</li>)}
                </ul>
              </div>
            )}

            {/* ── Confirmation step: creates and rate changes ── */}
            {saveStep === 'confirm' && (
              <section className="console-panel console-panel-body text-sm space-y-2">
                <p className="font-semibold">
                  {isNew ? 'Xác nhận tạo cấu hình mới' : 'Xác nhận cập nhật cấu hình'}
                </p>
                <ul className="space-y-0.5 text-xs text-muted-foreground">
                  <li>Hiệu lực từ {formatIsoDateDisplay(config.fromDate!)}.</li>
                  {diffSummary.changedCells > 0 && <li>{diffSummary.changedCells} ô mức lương thay đổi.</li>}
                  {diffSummary.addedPositions.length > 0 && <li>Thêm vị trí: {diffSummary.addedPositions.join(', ')}.</li>}
                  {diffSummary.removedPositions.length > 0 && (
                    <li className="text-fg-warning-primary">
                      Bỏ vị trí (sẽ không tạo được bảng công mới cho vị trí này): {diffSummary.removedPositions.join(', ')}.
                    </li>
                  )}
                  {!!core.serverResult?.fields.rates.key_drift_warnings?.length && (
                    <li className="text-fg-warning-primary">
                      Viết khác hiện tại: {core.serverResult.fields.rates.key_drift_warnings.join('; ')}.
                    </li>
                  )}
                  {!!core.serverResult?.mutable_timesheets_affected && core.serverResult.mutable_timesheets_affected > 0 && (
                    <li>Sẽ tính lại {core.serverResult.mutable_timesheets_affected} bảng công chưa thanh toán và chưa duyệt.</li>
                  )}
                </ul>
                <div className="flex gap-2 pt-1">
                  <Button size="sm" variant="outline" onClick={() => setSaveStep('idle')} disabled={isSaving}>
                    Quay lại sửa
                  </Button>
                  <Button size="sm" variant="default" onClick={handleConfirmSave} disabled={isSaving}>
                    {isSaving ? 'Đang lưu...' : 'Xác nhận'}
                  </Button>
                </div>
              </section>
            )}

            <section className={cn(
              "console-panel overflow-hidden transition-all",
              ratesLocked && "border-muted",
              sf?.rates?.status === 'error' && "border-utility-error-300 ring-2 ring-utility-error-100",
            )}>

              {/* Rates field feedback — shown inside the section */}
              {sf?.rates.status === 'error' && sf.rates.message && (
                <div className="mx-3 mt-3 rounded-xl border border-utility-error-200 bg-utility-error-50 px-3 py-2.5 text-xs space-y-1.5">
                  <p className="font-semibold text-fg-error-primary">{sf.rates.message}</p>
                  {sf.rates.hint && <p className="text-utility-error-700">{sf.rates.hint}</p>}
                </div>
              )}

              <div className={cn("console-panel-body", ratesLocked && "opacity-60 pointer-events-none select-none")}>
                {isFlexible ? (
                  <FlexiblePayrateEditor
                    rates={config.rates || {}}
                    onChange={handleRatesChange}
                    readOnly={ratesLocked}
                    onValidityChange={handleRatesValidityChange}
                  />
                ) : (
                  <PayrateMatrixEditor
                    rates={config.rates || {}}
                    originalRates={editorMode === 'edit' ? (core.targetPayrate?.rates ?? undefined) : undefined}
                    onChange={handleRatesChange}
                    validation={hasAttemptedSave ? clientValidation : undefined}
                    readOnly={ratesLocked}
                    isFlexible={false}
                    onValidityChange={handleRatesValidityChange}
                  />
                )}
              </div>
            </section>
          </>
        )}
      </main>

      {/* ── Mobile save bar ── */}
      <footer className="sticky bottom-0 sm:hidden border-t border-border bg-card px-4 py-3 flex gap-3">
        <Button variant="outline" className="flex-1" onClick={goBack} disabled={isValidating || isSaving}>
          Hủy
        </Button>
        <Button className="flex-1" variant="default" onClick={handleValidate} disabled={isValidating || isSaving || !canProceed || isEnded || !ratesInputValid}>
          {isValidating || isSaving ? 'Đang xử lý...' : editorMode === 'create' ? 'Tạo cấu hình' : 'Lưu thay đổi'}
        </Button>
      </footer>
    </div>
  );
}
