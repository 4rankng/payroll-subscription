import { useMutation, useQuery } from '@tanstack/react-query';

import { userService } from '@/services/api/user.service';
import type { PasswordResetJobResult, PasswordResetJobStatus } from '@/services/api/user.service';
import { showErrorNotification, showSuccessNotification } from '@/utils/error-handler';
import { Button } from '@/components/ui/button';
import { QueryKeys } from '@/lib/queryKeys';

/**
 * Admin console card for the first-time-login password reset job
 * (PAYSUB-65): runs the bulk reset (POST) and reports the job's progress or
 * final result (GET, polled while running). Backend: handlers/user.go
 * ResetFirstTimeLoginPasswords + GetPasswordResetJobStatus.
 */
export function PasswordResetJobPanel() {
  const statusQuery = useQuery({
    queryKey: QueryKeys.settings.firstTimePasswordResetJob,
    queryFn: () => userService.getFirstTimePasswordResetStatus(),
    // Poll while a run is in flight; a completed/no-run state stays static.
    refetchInterval: (query) =>
      isProcessing(query.state.data) ? 3000 : false,
    refetchIntervalInBackground: false,
  });

  const startJob = useMutation({
    mutationFn: () => userService.startFirstTimePasswordReset(),
    onSuccess: () => {
      showSuccessNotification('Đã bắt đầu đặt lại mật khẩu mặc định');
      void statusQuery.refetch();
    },
    onError: (error: Error) => showErrorNotification(error),
  });

  const progress = isProcessing(statusQuery.data) ? statusQuery.data : null;
  const processing = progress !== null;
  const result = isResult(statusQuery.data) ? statusQuery.data : null;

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

function isProcessing(
  data: PasswordResetJobStatus | PasswordResetJobResult | null | undefined,
): data is PasswordResetJobStatus {
  return !!data && 'status' in data && data.status === 'processing';
}

function isResult(
  data: PasswordResetJobStatus | PasswordResetJobResult | null | undefined,
): data is PasswordResetJobResult {
  return !!data && !('status' in data);
}
