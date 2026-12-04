import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { emailService } from '@/services/api/email.service';
import type { EmailHistoryFilters, EmailHistoryResult, SendEmailData } from '@/types/api/email.types';
import { showSuccessNotification, showErrorNotification } from '@/utils/error-handler';
import { QueryKeys } from '@/lib/queryKeys';

export const emailQueryKeys = {
  all: ['email'] as const,
  historyLists: () => [...emailQueryKeys.all, 'history'] as const,
  historyList: (pageSize: number) => [...emailQueryKeys.historyLists(), { pageSize }] as const,
  senders: () => [...emailQueryKeys.all, 'senders'] as const,
};

export const useEmailSenders = () => useQuery({
  queryKey: emailQueryKeys.senders(),
  queryFn: () => emailService.getAvailableSenders(),
});

export const useSendCustomEmail = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: SendEmailData) => emailService.sendCustomEmail(data),
    onSuccess: () => {
      showSuccessNotification('Đã gửi email thành công');
      queryClient.invalidateQueries({ queryKey: emailQueryKeys.historyLists() });
    },
    onError: (error) => {
      showErrorNotification(error, 'Gửi email thất bại');
    },
  });
};

export interface UseEmailHistoryOptions {
  pageSize?: number;
  enabled?: boolean;
}

export const useEmailHistory = (options: UseEmailHistoryOptions = {}) => {
  const { pageSize = 20, enabled = true } = options;

  return useInfiniteQuery<EmailHistoryResult>({
    queryKey: emailQueryKeys.historyList(pageSize),
    queryFn: async ({ pageParam = 1 }) => {
      const filters: EmailHistoryFilters = {
        page: pageParam as number,
        pageSize,
      };
      return emailService.getEmailHistory(filters);
    },
    enabled,
    initialPageParam: 1,
    getNextPageParam: (lastPage) => {
      if (!lastPage?.pagination) return undefined;
      const { page, totalPages } = lastPage.pagination;
      return page < totalPages ? page + 1 : undefined;
    },
    refetchOnWindowFocus: enabled,
  });
};

export const useSettleFromEmailHistory = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: number) => emailService.settleFromEmailHistory(id),
    onSuccess: () => {
      showSuccessNotification('Đã xác nhận nhận tiền và xử lý đối soát thành công');
      queryClient.invalidateQueries({ queryKey: emailQueryKeys.historyLists() });
      queryClient.invalidateQueries({ queryKey: QueryKeys.billing.transactions });
      queryClient.invalidateQueries({ queryKey: QueryKeys.timesheets.all });
      queryClient.invalidateQueries({ queryKey: QueryKeys.billing.ledgerSummary });
    },
    onError: (error) => {
      showErrorNotification(error, 'Xác nhận đối soát thất bại');
    },
  });
};

export const useUploadSettlement = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, file }: { id: number; file: File }) => emailService.uploadSettlement(id, file),
    onSuccess: (response) => {
      const { processedTimesheets, skippedTimesheets } = response;
      if (processedTimesheets > 0 && skippedTimesheets > 0) {
        showSuccessNotification(`Đã xử lý ${processedTimesheets} timesheets mới, bỏ qua ${skippedTimesheets} đã thanh toán`);
      } else if (skippedTimesheets > 0) {
        showSuccessNotification(`Tất cả ${skippedTimesheets} timesheets đã được thanh toán trước đó`);
      } else {
        showSuccessNotification(`Đã xử lý file đối soát thành công`);
      }
      queryClient.invalidateQueries({ queryKey: emailQueryKeys.historyLists() });
      queryClient.invalidateQueries({ queryKey: QueryKeys.billing.transactions });
      queryClient.invalidateQueries({ queryKey: QueryKeys.timesheets.all });
      queryClient.invalidateQueries({ queryKey: QueryKeys.billing.ledgerSummary });
    },
    onError: (error) => {
      showErrorNotification(error, 'Tải file đối soát thất bại');
    },
  });
};

export const useStandaloneSettlementUpload = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (file: File) => emailService.uploadStandaloneSettlement(file),
    onSuccess: () => {
      showSuccessNotification('Đã xử lý file đối soát thành công');
      queryClient.invalidateQueries({ queryKey: emailQueryKeys.historyLists() });
      queryClient.invalidateQueries({ queryKey: QueryKeys.billing.transactions });
      queryClient.invalidateQueries({ queryKey: QueryKeys.timesheets.all });
      queryClient.invalidateQueries({ queryKey: QueryKeys.billing.ledgerSummary });
    },
    onError: (error) => {
      showErrorNotification(error, 'Xử lý file đối soát thất bại');
    },
  });
};
