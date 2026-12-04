import { useParams } from 'react-router-dom';
// UU PRO restyle (W13c): lucide → verified @untitledui/icons; error/warning
// accents on the UU utility ladders. Validation flow and copy byte-preserved.
// State machine + FieldFeedback live in the shared core (components/payrates).
import {
  CalendarDate,
  Lock01,
  Save01,
  Zap,
} from '@untitledui/icons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { MobilePageShell } from '@/components/shared/MobilePageShell';
import { MobileSubPageHeader } from '@/components/shared/MobileSubPageHeader';
import { PayratePeriodStrip } from '@/components/payrates/components/PayratePeriodStrip';
import { PayrateMatrixEditor } from '@/components/payrates/components/PayrateMatrixEditor';
import { FlexiblePayrateEditor } from '@/components/payrates/components/FlexiblePayrateEditor';
import { PayrateFieldFeedback, payrateFieldBorderClass as fieldBorderClass } from '@/components/payrates/PayrateFieldFeedback';
import { usePayrateEdit } from '@/components/payrates/usePayrateEdit';
import { cn } from '@/lib/utils';

export default function PayrateEditPageMobile() {
  const { projectId, payrateId } = useParams<{ projectId: string; payrateId: string }>();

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
    <MobilePageShell>
      <MobileSubPageHeader
        title={isNew ? 'Tạo cấu hình lương' : 'Sửa cấu hình lương'}
        subtitle={isLoadingProject ? undefined : project?.name}
        icon={Zap}
        onBack={goBack}
      />

      <div className="space-y-4 py-4">
        {isLoading ? (
          <div className="space-y-3">
            <div className="console-panel p-3">
              <Skeleton className="h-20 w-full" />
            </div>
            <div className="console-panel p-3">
              <Skeleton className="h-64 w-full" />
            </div>
          </div>
        ) : (
          <>
            {/* Flexible badge */}
            {isFlexible && (
              <span className="inline-flex items-center gap-1 rounded-full border border-utility-success-200 bg-utility-success-100 px-2 py-0.5 text-xs font-medium text-fg-success-primary">
                <Zap className="h-3 w-3" />
                Linh hoạt
              </span>
            )}

            {/* Validate error banner */}
            {validateError && (
              <div className="flex items-center gap-2 rounded-xl border border-utility-error-200 bg-utility-error-50 px-4 py-3 text-sm text-fg-error-primary">
                <span>⚠</span>
                <span>{validateError}</span>
              </div>
            )}

            {/* Compact editor controls */}
            {!isFlexible && (
              <section className="console-panel">
                <div className="console-panel-body">
                  <div className="grid gap-3 min-[380px]:grid-cols-[minmax(0,1fr)_9.5rem] min-[380px]:items-end">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/5 text-primary">
                        <CalendarDate className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Hiệu lực cấu hình</p>
                        <p className="text-xs text-muted-foreground">Áp dụng liên tục từ ngày bắt đầu</p>
                      </div>
                    </div>
                    <div className="flex flex-col gap-1">
                      <Label htmlFor="fromDate" className={cn(
                        'flex items-center gap-1 text-xs font-medium',
                        fromDateLocked ? 'text-muted-foreground' : 'text-foreground',
                        sf?.effective_from.status === 'error' && 'text-utility-error-700',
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
                          'h-11 w-full text-sm',
                          fromDateLocked && 'cursor-not-allowed bg-muted/50 opacity-60',
                          fieldBorderClass(sf?.effective_from),
                        )}
                      />
                    </div>
                  </div>
                  <div className="mt-2 space-y-2">
                    <PayratePeriodStrip payrates={allPayRatesData?.data ?? []} selectedDate={config.fromDate} />
                    {isNew && core.latestPayrate && (
                      <p className="mb-1 text-xs text-muted-foreground">
                        Cấu hình áp dụng từ ngày này trở đi. Bảng chấm công chưa thanh toán/chưa duyệt từ ngày đó sẽ được tính lại theo mức mới. Muốn sửa mức lương đang chạy, hãy chỉnh sửa cấu hình hiện tại.
                      </p>
                    )}
                    {isEnded && (
                      <p className="mb-1 text-xs text-muted-foreground">
                        Cấu hình đã bị thay thế bởi cấu hình mới hơn — chỉ xem lịch sử. Hãy chỉnh sửa cấu hình lương hiện hành.
                      </p>
                    )}
                    <PayrateFieldFeedback
                      variant="mobile"
                      field={sf?.effective_from}
                      onApplySuggestion={v => {
                        setConfig(prev => ({ ...prev, fromDate: v }));
                        clearServerField('effective_from');
                      }}
                    />
                  </div>
                </div>
              </section>
            )}

            {/* Client-side validation */}
            {hasAttemptedSave && !clientValidation.valid && (
              <div className="flex items-start gap-2 rounded-xl border border-utility-warning-200 bg-utility-warning-50 px-4 py-3 text-sm text-utility-warning-700">
                <span className="mt-0.5 shrink-0">⚠</span>
                <ul className="space-y-0.5">
                  {clientValidation.errors?.map((e, i) => <li key={i}>{e}</li>)}
                </ul>
              </div>
            )}

            {/* Confirmation step: creates and rate changes */}
            {saveStep === 'confirm' && (
              <section className="console-panel console-panel-body text-sm space-y-2">
                <p className="font-semibold">
                  {isNew ? 'Xác nhận tạo cấu hình mới' : 'Xác nhận cập nhật cấu hình'}
                </p>
                <ul className="space-y-0.5 text-xs text-muted-foreground">
                  <li>Hiệu lực từ {config.fromDate}.</li>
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
                    <li>Sẽ tính lại {core.serverResult.mutable_timesheets_affected} bảng công chưa thanh toán và ch ưa duyệt.</li>
                  )}
                </ul>
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <Button variant="outline" className="h-11 w-full" onClick={() => setSaveStep('idle')} disabled={isSaving}>
                    Quay lại sửa
                  </Button>
                  <Button className="btn-admin-primary !h-11 w-full" onClick={handleConfirmSave} disabled={isSaving}>
                    {isSaving ? 'Đang lưu...' : 'Xác nhận'}
                  </Button>
                </div>
              </section>
            )}

            {/* Matrix editor */}
            <section className={cn(
              'console-panel overflow-hidden transition-all',
              ratesLocked && 'border-muted',
              sf?.rates?.status === 'error' && 'ring-2 ring-utility-error-100',
            )}>
              {sf?.rates.status === 'error' && sf.rates.message && (
                <div className="mx-3 mt-3 space-y-1.5 rounded-xl border border-utility-error-200 bg-utility-error-50 px-3 py-2.5 text-xs">
                  <p className="font-semibold text-fg-error-primary">{sf.rates.message}</p>
                  {sf.rates.hint && <p className="text-utility-error-700">{sf.rates.hint}</p>}
                </div>
              )}

              <div className={cn('console-panel-body min-w-0', ratesLocked && 'pointer-events-none select-none opacity-60')}>
               <div className="min-w-0">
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
              </div>
            </section>
          </>
        )}
      </div>

      {/* Actions remain in document flow above the mobile navigation. */}
      <footer className="mt-4 grid grid-cols-1 gap-2 border-t border-border py-4 min-[380px]:grid-cols-2">
        <Button variant="outline" className="h-11 w-full" onClick={goBack} disabled={isValidating || isSaving}>
          Hủy
        </Button>
        <Button
          className="btn-admin-primary !h-11 w-full"
          onClick={handleValidate}
          disabled={isValidating || isSaving || !canProceed || isEnded || !ratesInputValid}
        >
          {isValidating || isSaving ? (
            <span className="flex items-center gap-1.5">
              <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
              {isSaving ? 'Đang lưu...' : 'Đang kiểm tra...'}
            </span>
          ) : (
            <span className="flex items-center gap-1.5">
              <Save01 className="h-3.5 w-3.5" />
              {editorMode === 'create' ? 'Tạo cấu hình' : 'Lưu thay đổi'}
            </span>
          )}
        </Button>
      </footer>
    </MobilePageShell>
  );
}
