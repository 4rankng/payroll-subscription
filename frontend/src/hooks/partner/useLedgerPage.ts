import { useState } from 'react';

import { useLedgerBatches } from '@/hooks/api/useSaoke';

export const currentWorkMonth = (): string => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};

/**
 * Shared Sổ cái page core (desktop + mobile shells). Owns the work-month
 * state, the sao kê export/email dialog state, and the batch-list query.
 * Shells only lay this out.
 */
export function useLedgerPage() {
  const [workMonth, setWorkMonth] = useState(currentWorkMonth);
  const [exportOpen, setExportOpen] = useState(false);
  const [emailOpen, setEmailOpen] = useState(false);

  const { batches, isLoading, isError } = useLedgerBatches(workMonth);

  return {
    workMonth,
    setWorkMonth,
    exportOpen,
    setExportOpen,
    emailOpen,
    setEmailOpen,
    batches,
    isLoading,
    isError,
  };
}
