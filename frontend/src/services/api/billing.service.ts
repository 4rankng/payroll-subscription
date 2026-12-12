import { apiClient, createIdempotencyKey } from './client';

/**
 * Billing module (FR-2/FR-3/FR-6, PAYSUB): transfer-result uploads,
 * per-employee-per-Kỳ paid records, monthly billing reports, Tổng quan
 * paid series, sao kê export/email. Self-contained: owns its endpoint paths
 * and response types. API responses use the platform envelope { status, data }.
 */

const ENDPOINTS = {
  uploads: '/billing/uploads',
  kyPaidRecords: '/billing/ky-paid-records',
  paidSeries: '/billing/dashboard/paid-series',
  kySummary: '/billing/dashboard/ky-summary',
  reports: '/billing/reports',
  generateReport: '/billing/reports/generate',
  saokeRecipients: '/billing/saoke/recipients',
  saokeExport: '/billing/saoke/export',
  saokeSummary: '/billing/saoke/summary',
  saokeSendEmail: '/billing/saoke/email',
  bulkTransferExport: '/payrolls/bulk-transfer-export',
  bulkTransferRecipients: '/payrolls/bulk-transfer-recipients',
  bulkTransferSendEmail: '/payrolls/bulk-transfer-email',
  bulkTransferResult: '/payrolls/bulk-transfer-result',
} as const;

export interface TransferUploadRowMatch {
  row: number;
  cccd?: string;
  account_number?: string;
  full_name?: string;
  amount: number;
  reference?: string;
  timesheets_paid: number;
}

export interface TransferUploadRowFailure {
  row: number;
  cccd?: string;
  account_number?: string;
  reason: string;
}

export interface TransferUploadResult {
  upload_id: number;
  status: 'pending' | 'verified' | 'rejected';
  duplicate: boolean;
  rows_total: number;
  rows_ok: number;
  rows_failed: number;
  matched?: TransferUploadRowMatch[];
  failures: TransferUploadRowFailure[];
}

export interface TransferUploadSummary {
  id: number;
  cycle: number;
  work_month: string;
  original_filename: string;
  status: 'pending' | 'verified' | 'rejected';
  reject_reason: string | null;
  verified_at: string | null;
  created_at: string;
  /** Rows parsed from the workbook / matched to approved timesheets. */
  parsed_rows: number;
  matched_rows: number;
  /** SUM(employee_pay_cycles.paid_amount) for this upload (Sổ cái Tổng tiền). */
  matched_amount: number;
  /** Stored original workbook; null for rows from before workbook storage. */
  asset_id: number | null;
}

export interface EmployeePayCycleRow {
  id: number;
  cycle: number;
  work_month: string;
  employee_id: number;
  project_id: number;
  timesheet_id: number;
  source_upload_id: number;
  paid_amount: number;
}

export interface PaidSeriesRow {
  date: string;
  project_id: number;
  project_code?: string;
  project_name?: string;
  employee_count: number;
  amount: number;
}

/** One work month of the FR-6 per-month table: distinct employees per Kỳ. */
export interface KyMonthSummary {
  work_month: string;
  counts: Record<string, number>;
}

/** FR-6 per-month table payload: last N months + current subscription fee. */
export interface DashboardKySummary {
  months: KyMonthSummary[];
  fee_per_employee_per_ky_vnd: number;
}

export interface UploadOutcome {
  result: TransferUploadResult;
}

/** Persisted To/CC lists shared by the sao kê and Chuyển lô email sends. */
export interface EmailRecipients {
  to: string[];
  cc: string[];
}

export interface SendSaokeEmailParams {
  work_month: string; // YYYY-MM — kỳ lương month
  to: string[];
  cc?: string[];
}

/** Chuyển lô export window: inclusive date range + optional Bộ lọc nâng cao. */
export interface BulkTransferExportParams {
  from_date: string; // YYYY-MM-DD
  to_date: string; // YYYY-MM-DD, inclusive
  project_ids?: number[];
  employee_ids?: number[];
}

/** Chuyển lô email send: the same window/filters plus this send's To/CC. */
export interface SendBulkTransferEmailParams extends BulkTransferExportParams {
  to: string[];
  cc?: string[];
}

/** Outcome of importing one bank result file (POST /payrolls/bulk-transfer-result). */
export interface BulkTransferImportResult {
  rows_total: number;
  /** Result rows whose VFIC code resolved to a transaction_codes row. */
  rows_matched: number;
  /** Timesheets newly marked paid by this import. */
  timesheets_paid: number;
  /** Timesheets the file covers that were already paid (idempotent re-upload). */
  already_paid: number;
  failures: { row: number; account_number?: string; reason: string }[];
}

/** One project's row of the sao kê statement summary. */
export interface SaokeSummaryGroup {
  project_id: number;
  project_name: string;
  /** dd/mm/yyyy, inclusive. */
  window_from: string;
  /** dd/mm/yyyy, inclusive. */
  window_to: string;
  employee_count: number;
  amount: number;
}

/** Per-project statement figures behind "Xem trước" (GET /billing/saoke/summary). */
export interface SaokeStatementSummary {
  work_month: string;
  groups: SaokeSummaryGroup[];
  total: number;
  row_count: number;
}

export interface BillingReport {
  id: number;
  work_month: string;
  fee_per_employee_per_ky_vnd: number;
  total_distinct: number;
  total_vnd: number;
  excel_path: string | null;
  asset_id: number | null;
  generated_at: string;
}

export interface BillingReportLine {
  cycle: number;
  distinct_count: number;
  amount_vnd: number;
}

export interface EmailSendResult {
  status: string;
  message: string;
}

class BillingService {
  /** Upload one bank-transfer result workbook for a cycle of a work month. */
  async uploadTransferResult(cycle: number, workMonth: string, file: File): Promise<TransferUploadResult> {
    const form = new FormData();
    form.append('cycle', String(cycle));
    form.append('work_month', workMonth);
    form.append('file', file);
    // The apiClient defaults Content-Type to application/json — FormData needs
    // an explicit multipart type or the server cannot parse the fields.
    const response = await apiClient.post<TransferUploadResult>(ENDPOINTS.uploads, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return response.data as TransferUploadResult;
  }

  /** Upload history for one work month, newest first. */
  async listUploads(workMonth: string, limit = 100): Promise<TransferUploadSummary[]> {
    const response = await apiClient.get<{ items: TransferUploadSummary[] }>(
      `${ENDPOINTS.uploads}?work_month=${encodeURIComponent(workMonth)}&limit=${limit}`,
    );
    return response.data?.items ?? [];
  }

  /** Per-employee-per-Kỳ billing rows + per-cycle distinct summary (FR-1). */
  async getEmployeePayCycles(workMonth: string): Promise<{
    rows: EmployeePayCycleRow[];
    summaryByCycle: Record<string, number>;
  }> {
    const response = await apiClient.get<{
      items: EmployeePayCycleRow[];
      summary_by_cycle: Record<string, number>;
    }>(`${ENDPOINTS.kyPaidRecords}?work_month=${encodeURIComponent(workMonth)}`);
    return {
      rows: response.data?.items ?? [],
      summaryByCycle: response.data?.summary_by_cycle ?? {},
    };
  }

  /** FR-6 Tổng quan: per-day distinct paid employees + amount per project. */
  async getPaidSeries(params: { from: string; to: string; projectId?: number }): Promise<PaidSeriesRow[]> {
    const qs = new URLSearchParams({ from: params.from, to: params.to });
    if (params.projectId !== undefined) qs.set('project_id', String(params.projectId));
    const response = await apiClient.get<{ items: PaidSeriesRow[] }>(`${ENDPOINTS.paidSeries}?${qs}`);
    return response.data?.items ?? [];
  }

  /** FR-6 Tổng quan: distinct employees per Kỳ for the last N months + fee (BR-1). */
  async getKySummary(months = 12): Promise<DashboardKySummary> {
    const response = await apiClient.get<DashboardKySummary>(`${ENDPOINTS.kySummary}?months=${months}`);
    return response.data ?? { months: [], fee_per_employee_per_ky_vnd: 0 };
  }

  /** Generate (or regenerate) the monthly billing report. Admin/giamdoc/ketoan. */
  async generateReport(workMonth: string): Promise<{ report: BillingReport; lines: BillingReportLine[] }> {
    const response = await apiClient.post<{ report: BillingReport; lines: BillingReportLine[] }>(
      ENDPOINTS.generateReport,
      { work_month: workMonth },
    );
    return response.data as { report: BillingReport; lines: BillingReportLine[] };
  }

  /** One monthly report with its Kỳ lines. */
  async getReport(workMonth: string): Promise<(BillingReport & { lines?: BillingReportLine[] }) | null> {
    const response = await apiClient.get<{ report: BillingReport; lines?: BillingReportLine[] }>(
      `${ENDPOINTS.reports}?work_month=${encodeURIComponent(workMonth)}`,
    );
    const payload = response.data;
    if (!payload?.report) return null;
    return { ...payload.report, lines: payload.lines ?? [] };
  }

  /**
   * Sao kê recipient lists (To/CC) shared by the export/email dialogs.
   * The API persists a JSON array under the wire key `recipients`; the
   * frontend speaks `to` — mapped here so dialogs stay unchanged.
   */
  async getSaokeRecipients(): Promise<EmailRecipients> {
    const response = await apiClient.get<{ recipients?: string[]; cc?: string[] }>(ENDPOINTS.saokeRecipients);
    return { to: response.data?.recipients ?? [], cc: response.data?.cc ?? [] };
  }

  /** Replace the persisted sao kê recipient lists. */
  async updateSaokeRecipients(params: { to: string[]; cc: string[] }): Promise<EmailRecipients> {
    const response = await apiClient.put<{ recipients?: string[]; cc?: string[] }>(
      ENDPOINTS.saokeRecipients,
      { recipients: params.to, cc: params.cc },
    );
    return {
      to: response.data?.recipients ?? params.to,
      cc: response.data?.cc ?? params.cc,
    };
  }

  /**
   * Upload one bank result workbook ("Kết quả giao dịch" or the exported
   * eMB_BulkPayment layout): every row whose Nội dung chuyển khoản carries a
   * minted VFIC code marks its timesheets paid.
   */
  async importBulkTransferResult(file: File): Promise<BulkTransferImportResult> {
    const form = new FormData();
    form.append('file', file);
    // The apiClient defaults Content-Type to application/json — FormData needs
    // an explicit multipart type or the server cannot parse the file.
    const response = await apiClient.post<BulkTransferImportResult>(ENDPOINTS.bulkTransferResult, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return response.data as BulkTransferImportResult;
  }

  /** Download the sao kê Excel workbook for one kỳ lương month. */
  async exportSaoke(workMonth: string): Promise<void> {
    const qs = new URLSearchParams({ work_month: workMonth });
    await apiClient.download(`${ENDPOINTS.saokeExport}?${qs}`, `sao_ke_tt_${workMonth}.xlsx`);
  }

  /**
   * Download the Chuyển lô MBank bank file for one payment window: every
   * approved-but-unpaid timesheet row inside [from_date, to_date] grouped per
   * employee. The server names the file MBank_<day><Mon>.xlsx (e.g.
   * MBank_10Dec.xlsx) via Content-Disposition.
   */
  async exportBulkTransfer(params: BulkTransferExportParams): Promise<void> {
    await apiClient.downloadPost(ENDPOINTS.bulkTransferExport, params);
  }

  /**
   * Chuyển lô mailing list (To/CC) behind the dialog's "Thiết lập". Same
   * wire mapping as sao kê: the API persists `recipients`, the frontend
   * speaks `to`.
   */
  async getBulkTransferRecipients(): Promise<EmailRecipients> {
    const response = await apiClient.get<{ recipients?: string[]; cc?: string[] }>(ENDPOINTS.bulkTransferRecipients);
    return { to: response.data?.recipients ?? [], cc: response.data?.cc ?? [] };
  }

  /** Replace the persisted Chuyển lô mailing list. */
  async updateBulkTransferRecipients(params: { to: string[]; cc: string[] }): Promise<EmailRecipients> {
    const response = await apiClient.put<{ recipients?: string[]; cc?: string[] }>(
      ENDPOINTS.bulkTransferRecipients,
      { recipients: params.to, cc: params.cc },
    );
    return {
      to: response.data?.recipients ?? params.to,
      cc: response.data?.cc ?? params.cc,
    };
  }

  /**
   * Email the Chuyển lô MBank workbook for one payment window to the given
   * To/CC lists. The API body keys are `recipients`/`cc` — mapped from the
   * frontend `to`.
   */
  async sendBulkTransferEmail(params: SendBulkTransferEmailParams): Promise<EmailSendResult> {
    const response = await apiClient.post<EmailSendResult>(
      ENDPOINTS.bulkTransferSendEmail,
      {
        from_date: params.from_date,
        to_date: params.to_date,
        ...(params.project_ids?.length ? { project_ids: params.project_ids } : {}),
        ...(params.employee_ids?.length ? { employee_ids: params.employee_ids } : {}),
        recipients: params.to,
        cc: params.cc ?? [],
      },
      {
        headers: {
          'Idempotency-Key': createIdempotencyKey('bulk-transfer-email'),
        },
      },
    );
    return response.data ?? { status: response.status, message: response.message || '' };
  }

  /** Per-project sao kê summary for one kỳ lương month (Xem trước). */
  async getSaokeSummary(workMonth: string): Promise<SaokeStatementSummary> {
    const qs = new URLSearchParams({ work_month: workMonth });
    const response = await apiClient.get<SaokeStatementSummary>(`${ENDPOINTS.saokeSummary}?${qs}`);
    return response.data ?? { work_month: workMonth, groups: [], total: 0, row_count: 0 };
  }

  /**
   * Send the sao kê email for one kỳ lương month to the given To/CC lists.
   * The API body keys are `recipients`/`cc` — mapped from the frontend `to`.
   */
  async sendSaokeEmail(params: SendSaokeEmailParams): Promise<EmailSendResult> {
    const response = await apiClient.post<EmailSendResult>(
      ENDPOINTS.saokeSendEmail,
      {
        work_month: params.work_month,
        recipients: params.to,
        cc: params.cc ?? [],
      },
      {
        headers: {
          'Idempotency-Key': createIdempotencyKey('saoke-email'),
        },
      },
    );
    return response.data ?? { status: response.status, message: response.message || '' };
  }

  /** Get bank transfer payment histories with filters. */
  async getBankTransferHistories(params?: Record<string, unknown>): Promise<unknown> {
    const response = await apiClient.get('/payrolls/bank-transfer-histories', { params });
    return response.data;
  }

  /**
   * Download the bank-transfer history Excel workbook for one month.
   * apiClient.download fetches the response as a blob and saves it under the
   * filename from Content-Disposition (the given name is only a fallback) —
   * apiClient.get's envelope unwrapping never yields a Blob.
   */
  async exportBankTransferHistories(params?: Record<string, unknown>): Promise<void> {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params ?? {})) {
      if (value !== undefined && value !== null) query.set(key, String(value));
    }
    const suffix = query.toString();
    const month = params?.month;
    await apiClient.download(
      `/payrolls/bank-transfer-histories/export${suffix ? `?${suffix}` : ''}`,
      typeof month === 'string' && month ? `lich-su-tra-luong-${month}.xlsx` : 'lich-su-tra-luong.xlsx',
    );
  }
}

export const billingService = new BillingService();
