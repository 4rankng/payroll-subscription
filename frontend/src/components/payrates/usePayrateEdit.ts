import { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  type PayrateConfig,
  type PayrateStructure,
  type EditorMode,
  validatePayrateStructure,
  validateFlexiblePayrateStructure,
  createDefaultPayrateStructure,
  createFlexiblePayrateStructure,
  backfillCarriedForwardMatrix,
} from '@/components/payrates/types';
import { dateToString } from '@/utils/dateHelpers';
import { defaultCreateEffectiveFrom, earliestAllowedEffectiveFrom } from '@/components/payrates/utils/effectiveDate';
import { useProject } from '@/hooks/api/useProjects';
import {
  useProjectPayRates,
  useCreateProjectPayRate,
  useUpdatePayRate,
} from '@/hooks/api/usePayRates';
import { payRateService, type DryRunValidateResponse } from '@/services/api/payrate.service';
import type { PayRate } from '@/types/api/payrate.types';

export type PayrateSaveStep = 'idle' | 'validating' | 'confirm' | 'saving';

export interface DiffSummary {
  changedCells: number;
  addedPositions: string[];
  removedPositions: string[];
}

/**
 * Shared PayrateEditPage core (desktop + mobile shells). Owns the whole save
 * state machine: carry-forward prefill, client validation, dry-run validate,
 * confirmation diff, create vs in-place update. Shells only lay this out.
 */
export function usePayrateEdit(projectId: string | undefined, payrateId: string | undefined) {
  const navigate = useNavigate();

  const numProjectId = Number(projectId);
  const isNew = payrateId === 'new';
  const numPayrateId = isNew ? null : Number(payrateId);

  const { data: projectData, isLoading: isLoadingProject } = useProject(numProjectId);
  const { data: allPayRatesData, isLoading: isLoadingRates } = useProjectPayRates(numProjectId);
  const createMutation = useCreateProjectPayRate();
  const updateMutation = useUpdatePayRate();

  // projectData IS the Project object (getProjectById unwraps the ApiResponse)
  const project = projectData;

  const targetPayrate = useMemo<PayRate | null>(() => {
    if (isNew || !numPayrateId) return null;
    return allPayRatesData?.data?.find(p => p.id === numPayrateId) ?? null;
  }, [allPayRatesData, isNew, numPayrateId]);

  // Latest config = the project's current_payrate pointer when present (the
  // authoritative "which config is live" field), else the max (fromDate, id)
  // row — the list API used to sort from_date DESC with no same-date
  // tiebreak, so data[0] could be a same-date older config and lock the live
  // one as "superseded" (PAYSUB-107). New versions must start strictly after
  // it, and create pre-fills from it (carry-forward) so untouched positions
  // keep their rates instead of silently disappearing.
  const latestPayrate = useMemo<PayRate | null>(() => {
    const rows = allPayRatesData?.data ?? [];
    if (rows.length === 0) return null;
    const currentId = projectData?.current_payrate?.id;
    if (currentId != null) {
      const current = rows.find(p => p.id === currentId);
      if (current) return current;
    }
    return rows.reduce((a, b) =>
      b.fromDate > a.fromDate || (b.fromDate === a.fromDate && b.id > a.id) ? b : a,
    );
  }, [allPayRatesData, projectData]);

  const editorMode: EditorMode = isNew ? 'create' : 'edit';

  const [config, setConfig] = useState<Partial<PayrateConfig>>({
    project_id: numProjectId,
    rates: createDefaultPayrateStructure(),
    fromDate: dateToString(new Date()),
  });

  const [saveStep, setSaveStep] = useState<PayrateSaveStep>('idle');
  const [serverResult, setServerResult] = useState<DryRunValidateResponse | null>(null);
  const [validateError, setValidateError] = useState<string | null>(null);
  // Only show client-side validation errors after the user first presses save
  const [hasAttemptedSave, setHasAttemptedSave] = useState(false);
  // False while any rate cell holds rejected typed input — saving stays
  // blocked and the old values survive (PAYSUB-51).
  const [ratesInputValid, setRatesInputValid] = useState(true);
  const handleRatesValidityChange = useCallback((hasInvalidCells: boolean) => {
    setRatesInputValid(!hasInvalidCells);
  }, []);
  // Whether the pending (validated) save changes rates — decides create vs
  // in-place update when the user confirms.
  const [pendingRatesChanged, setPendingRatesChanged] = useState(false);

  // Ref to auto-scroll to the first error field after validation.
  const fromDateRef = useRef<HTMLInputElement>(null);

  const isFlexible = !!project?.is_flexible;

  // Carry-forward: a new payrate starts as a copy of the latest config, so
  // untouched positions keep their rates and the payload never becomes a
  // sparse subset. First-ever config keeps the generic template. The ref
  // prevents re-running on subsequent renders.
  const carryForwardDone = useRef(false);
  useEffect(() => {
    if (!isNew || carryForwardDone.current || isLoadingProject || isLoadingRates) return;
    carryForwardDone.current = true;
    if (latestPayrate) {
      const cloned = JSON.parse(JSON.stringify(latestPayrate.rates)) as PayrateStructure;
      setConfig(prev => ({
        ...prev,
        // Non-flexible carry-forward backfills the full grid (zeros explicit)
        // so the strict client validator accepts the seeded matrix.
        rates: isFlexible ? cloned : backfillCarriedForwardMatrix(cloned),
        // Default to today floored at the earliest backend-allowed date —
        // never the past: a past 'Từ ngày' reads as re-pricing history.
        fromDate: defaultCreateEffectiveFrom(latestPayrate),
      }));
    } else if (isFlexible) {
      setConfig(prev => ({ ...prev, rates: createFlexiblePayrateStructure() }));
    }
  }, [isNew, isLoadingProject, isLoadingRates, isFlexible, latestPayrate]);

  // Create mode appends after the latest config: the date input floors at the
  // earliest backend-allowed date (strictly after the latest config AND on or
  // after the paid floor — the backend rejects anything earlier).
  const minFromDate = useMemo(() => {
    if (editorMode === 'edit') {
      return serverResult?.fields.effective_from.min_value || targetPayrate?.earliest_effective_from;
    }
    return earliestAllowedEffectiveFrom(latestPayrate);
  }, [editorMode, serverResult, targetPayrate, latestPayrate]);

  useEffect(() => {
    if (targetPayrate) {
      // Default the start date to the paid floor (day after the latest paid
      // timesheet work date) whenever the stored start sits before it — the backend
      // rejects anything earlier, so pre-clamp instead of surfacing an error.
      // Superseded configs are exempt: their stored start legitimately predates
      // the floor, and pre-clamping would point at the current config's date.
      const isSupersededTarget = latestPayrate != null && targetPayrate.id !== latestPayrate.id;
      const floor = targetPayrate.earliest_effective_from;
      const fromDate =
        floor && !isSupersededTarget && targetPayrate.fromDate < floor ? floor : targetPayrate.fromDate;
      setConfig({
        project_id: numProjectId,
        rates: targetPayrate.rates || {},
        fromDate,
      });
    }
  }, [targetPayrate, numProjectId, latestPayrate]);

  // Clear server result when user edits a field
  const clearServerField = useCallback((field: 'effective_from' | 'rates') => {
    setValidateError(null);
    if (!serverResult) return;
    setServerResult(prev => {
      if (!prev) return prev;
      return {
        ...prev,
        fields: {
          ...prev.fields,
          [field]: { ...prev.fields[field], status: 'ok', message: undefined, hint: undefined },
        },
      };
    });
  }, [serverResult]);

  const clientValidation = useMemo(() => {
    if (!config.rates || Object.keys(config.rates).length === 0) {
      return { valid: false, errors: ['Cần có ít nhất một cấu hình mức lương'] };
    }
    return isFlexible
      ? validateFlexiblePayrateStructure(config.rates)
      : validatePayrateStructure(config.rates);
  }, [config.rates, isFlexible]);

  // Diff summary for the confirmation step: what changes relative to the
  // baseline this save versioned from (target for edits, latest for creates).
  const diffSummary = useMemo<DiffSummary>(() => {
    const base = (editorMode === 'edit' ? targetPayrate?.rates : latestPayrate?.rates) ?? {};
    const next = config.rates ?? {};
    let changedCells = 0;
    const addedPositions: string[] = [];
    const removedPositions: string[] = [];

    const dayKeys = (m: unknown): string[] => (m && typeof m === 'object' ? Object.keys(m) : []);
    const rateAt = (m: unknown, day: string, shift: string): number | undefined => {
      const dayMap = (m as Record<string, Record<string, number>>)[day];
      return dayMap?.[shift];
    };

    for (const pos of Object.keys(base)) {
      if (!(pos in next)) {
        removedPositions.push(pos);
        continue;
      }
      for (const day of dayKeys(base[pos])) {
        for (const shift of dayKeys((base[pos] as Record<string, unknown>)[day])) {
          if (rateAt(base[pos], day, shift) !== rateAt(next[pos], day, shift)) changedCells += 1;
        }
      }
    }
    for (const pos of Object.keys(next)) {
      if (!(pos in base)) addedPositions.push(pos);
    }
    return { changedCells, addedPositions, removedPositions };
  }, [editorMode, targetPayrate, latestPayrate, config.rates]);

  // Superseded configs (a newer config took over) are history: rows under them
  // are priced, and the backend rejects any update. Render everything
  // read-only instead of offering an edit that can only fail.
  const isEnded = editorMode === 'edit' && !!targetPayrate && !!latestPayrate && targetPayrate.id !== latestPayrate.id;
  const ratesLocked = isEnded || (serverResult?.fields.rates.locked ?? false);
  // Ended configs are fully locked above; for live configs only the server's
  // dry-run locks the date (completed/cancelled projects).
  const fromDateLocked = isEnded || (serverResult?.fields.effective_from.locked ?? false);

  const handleRatesChange = useCallback((rates: PayrateStructure) => {
    if (ratesLocked) return;
    setConfig(prev => ({ ...prev, rates }));
    clearServerField('rates');
  }, [ratesLocked, clearServerField]);

  const basePath = '/projects';
  const goBack = useCallback(() => {
    navigate(`${basePath}?modal=project_details&id=${numProjectId}`);
  }, [navigate, basePath, numProjectId]);

  // From-date-only model: rate changes always create a NEW config version
  // (append-only timeline); only a start-date correction without rate changes
  // updates in place (re-pricing mutable, i.e. unpaid and unapproved,
  // timesheets). Either way the dry-run must pass first.
  const performSave = useCallback(async (ratesChanged: boolean) => {
    setSaveStep('saving');
    try {
      if (editorMode === 'edit' && targetPayrate?.id && !ratesChanged) {
        await updateMutation.mutateAsync({
          payRateId: targetPayrate.id,
          data: { rates: config.rates!, effective_from: config.fromDate! },
        });
      } else {
        await createMutation.mutateAsync({
          projectId: numProjectId,
          data: { rates: config.rates!, effective_from: config.fromDate! },
        });
      }
      goBack();
    } catch (err: unknown) {
      // Never swallow failed saves: a silent reset looks like "nothing
      // happened" and invites retries that duplicate rows.
      const apiErr = err as { response?: { data?: { message?: string } }; message?: string };
      setValidateError(apiErr?.response?.data?.message || apiErr?.message || 'Lưu thất bại. Vui lòng thử lại.');
      setServerResult(null);
      setSaveStep('idle');
    }
  }, [config, numProjectId, editorMode, targetPayrate, createMutation, updateMutation, goBack]);

  // Step 1: dry-run validate. Rate changes and creates stop at a confirmation
  // step so the blast radius (changed cells, dropped positions, timesheets to
  // re-price) is explicit before anything is written.
  const handleValidate = useCallback(async () => {
    setHasAttemptedSave(true); // Reveal client-side errors from now on
    if (!clientValidation.valid || !config.fromDate || !ratesInputValid) return;
    setSaveStep('validating');
    setServerResult(null);
    setValidateError(null);
    try {
      const ratesChanged =
        editorMode === 'edit' && targetPayrate &&
        JSON.stringify(targetPayrate.rates ?? {}) !== JSON.stringify(config.rates ?? {});
      const result = await payRateService.dryRunValidate(
        numProjectId,
        { rates: config.rates, effective_from: config.fromDate },
        ratesChanged ? undefined : numPayrateId ?? undefined,
      );
      setServerResult(result);
      setPendingRatesChanged(ratesChanged);

      if (result.valid) {
        if (editorMode === 'edit' && targetPayrate?.id && !ratesChanged) {
          await performSave(ratesChanged);
        } else {
          setSaveStep('confirm');
        }
      } else {
        setSaveStep('idle');
        // Auto-focus the first broken field
        setTimeout(() => {
          if (result.fields.effective_from.status === 'error') {
            fromDateRef.current?.focus();
          }
        }, 50);
      }
    } catch (err: unknown) {
      const apiErr = err as { message?: string };
      setValidateError(apiErr?.message || 'Không thể kiểm tra. Vui lòng thử lại.');
      setServerResult(null);
      setSaveStep('idle');
    }
  }, [clientValidation.valid, config, numProjectId, numPayrateId, editorMode, targetPayrate, performSave, ratesInputValid]);

  // Step 2 (rate changes and creates): explicit confirmation.
  const handleConfirmSave = useCallback(async () => {
    await performSave(pendingRatesChanged);
  }, [performSave, pendingRatesChanged]);

  const isLoading = isLoadingProject || isLoadingRates;
  const isValidating = saveStep === 'validating';
  const isSaving = saveStep === 'saving';
  const canProceed = clientValidation.valid && !!config.fromDate && !isLoading;

  const sf = serverResult?.fields;

  return {
    // data
    project,
    projectData,
    allPayRatesData,
    isLoadingProject,
    isLoading: isLoadingProject || isLoadingRates,
    targetPayrate,
    latestPayrate,
    editorMode,
    isNew,
    isFlexible,
    // state
    config,
    setConfig,
    saveStep,
    setSaveStep,
    serverResult,
    sf,
    validateError,
    hasAttemptedSave,
    ratesInputValid,
    handleRatesValidityChange,
    fromDateRef,
    minFromDate,
    clientValidation,
    diffSummary,
    // lock state
    isEnded,
    ratesLocked,
    fromDateLocked,
    // actions
    handleRatesChange,
    clearServerField,
    goBack,
    handleValidate,
    handleConfirmSave,
    isValidating,
    isSaving,
    canProceed,
  };
}
