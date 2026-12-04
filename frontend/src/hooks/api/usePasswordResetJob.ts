import { useMutation, useQuery } from '@tanstack/react-query';

import { userService } from '@/services/api/user.service';
import type { PasswordResetJobResult, PasswordResetJobStatus } from '@/services/api/user.service';
import { QueryKeys } from '@/lib/queryKeys';

export type PasswordResetJobData = PasswordResetJobStatus | PasswordResetJobResult | null;

export function isProcessingJob(
  data: PasswordResetJobData | undefined,
): data is PasswordResetJobStatus {
  return !!data && 'status' in data && data.status === 'processing';
}

export function isJobResult(
  data: PasswordResetJobData | undefined,
): data is PasswordResetJobResult {
  return !!data && !('status' in data);
}

/**
 * Admin console: status of the first-time-login password reset job
 * (PAYSUB-65). Backend: handlers/user.go GetPasswordResetJobStatus.
 * Polls while a run is in flight; a completed/no-run state stays static.
 */
export function useFirstTimePasswordResetJobStatus() {
  return useQuery({
    queryKey: QueryKeys.settings.firstTimePasswordResetJob,
    queryFn: () => userService.getFirstTimePasswordResetStatus(),
    refetchInterval: (query) => (isProcessingJob(query.state.data) ? 3000 : false),
    refetchIntervalInBackground: false,
  });
}

/**
 * Admin console: start the bulk first-time-login password reset job.
 * Backend: handlers/user.go ResetFirstTimeLoginPasswords.
 */
export function useStartFirstTimePasswordReset() {
  return useMutation({
    mutationFn: () => userService.startFirstTimePasswordReset(),
  });
}
