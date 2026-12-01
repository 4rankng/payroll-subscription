import type { AppRole } from "@/lib/auth";

/**
 * "Nhập KQ chuyển lô" (bank-transfer result upload) audience — PAYSUB-145
 * ruling 01/12: the PRD assigns no role to this action, so the backend casbin
 * policy is the authority — POST /billing/uploads allows admin/quanly/ketoan
 * and pins giamdoc as GET-only (authorization_service_test.go). Giám đốc must
 * therefore never be offered the upload entry point: the old `!isAdmin` gate
 * showed it to every non-admin and the submission died on a silent 403.
 */
export const canUploadTransferResult = (
  role: AppRole | string | null | undefined,
): boolean => role === "admin" || role === "quanly" || role === "ketoan";
