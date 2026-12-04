import { useEffect } from 'react';

import { showErrorNotification, showSuccessNotification } from '@/utils/error-handler';
import { Button } from '@/components/ui/button';
import {
  isJobResult,
  isProcessingJob,
  useFirstTimePasswordResetJobStatus,
  useStartFirstTimePasswordReset,
} from '@/hooks/api/usePasswordResetJob';

/**
 * Admin console card for the first-time-login password reset job
 * (PAYSUB-65): runs the bulk reset (POST) and reports the job's progress or
 * final result (GET, polled while running). Backend: handlers/user.go
 * ResetFirstTimeLoginPasswords + GetPasswordResetJobStatus.
 */
export function PasswordResetJobPanel() {
  const statusQuery = useFirstTimePasswordResetJobStatus();

  const startJob = useStartFirstTimePasswordReset();
  useEffect(() => {
    if (!startJob.isSuccess) return;
    showSuccessNotification('Đã bắt đầu đặt lại mật khẩu mặc định');
    void statusQuery.refetch();
  }, [startJob.isSuccess, statusQuery]);

  useEffect(() => {
    if (startJob.error) showErrorNotification(startJob.error as Error);
  }, [startJob.error]);

  const progress = isProcessingJob(statusQuery.data) ? statusQuery.data : null;
  const processing = progress !== null;
  const result = isJobResult(statusQuery.data) ? statusQuery.data : null;

  return (
    <div className="console-panel space-y-3 p-3" data-testid="password-reset-job-panel">
      <div>
        <p className="console-kicker">BẢO MẬT</p>
        <h2 className="font-display text-[13px] font-semibold text-foreground">
          Đặt lại mật khẩu mặc định
        </h2>
        <p className="mt-1 text-xs leading-4 text-muted-foreground">
          Đặt lại mật khẩu mặc định cho các tài khoản nhân viên đang dùng mật
          khẩu mặc định bắt buộc đổi và gửi email thông báo. Chạy lại an toàn:
          chỉ tài khoản chưa đổi mới được xử lý.
        </p>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <Button
          type="button"
          className="min-h-11 w-full sm:min-h-8 sm:w-auto"
          disabled={processing || startJob.isPending}
          onClick={() => startJob.mutate()}
        >
          {processing || startJob.isPending ? 'Đang chạy…' : 'Chạy job'}
        </Button>
        {progress && (
          <p className="text-xs tabular-nums text-muted-foreground" aria-live="polite">
            Đã xử lý {progress.processed}
            {progress.total ? `/${progress.total}` : ''} — cập nhật tự động
          </p>
        )}
      </div>

      {result && (
        <dl className="grid grid-cols-2 gap-x-6 gap-y-1.5 text-sm sm:grid-cols-4" data-testid="password-reset-job-result">
          <div>
            <dt className="text-xs text-muted-foreground">Tổng</dt>
            <dd className="console-value font-semibold text-foreground">{result.Total}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Đã gửi email</dt>
            <dd className="console-value font-semibold text-foreground">{result.Emailed}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Thiếu email</dt>
            <dd className="console-value font-semibold text-foreground">{result.SkippedNoEmail}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Lỗi</dt>
            <dd className={`console-value font-semibold ${result.Failed > 0 ? 'text-destructive' : 'text-foreground'}`}>
              {result.Failed}
            </dd>
          </div>
          {result.Usernames && result.Usernames.length > 0 && (
            <div className="col-span-2 sm:col-span-4">
              <dt className="text-xs text-muted-foreground">Tài khoản đã đặt lại</dt>
              <dd className="mt-0.5 text-xs leading-4 text-foreground">
                {result.Usernames.join(', ')}
              </dd>
            </div>
          )}
        </dl>
      )}

      {statusQuery.data === null && !statusQuery.isLoading && (
        <p className="text-xs text-muted-foreground">Job chưa từng chạy.</p>
      )}
      {statusQuery.isError && (
        <p className="text-xs text-destructive">Không đọc được trạng thái job. Hãy thử lại.</p>
      )}
    </div>
  );
}

