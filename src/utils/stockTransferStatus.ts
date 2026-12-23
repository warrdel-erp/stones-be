import { STOCK_TRANSFER_STATUS } from "../constants/tableTypes";

export type StockTransferStatus =
  (typeof STOCK_TRANSFER_STATUS)[keyof typeof STOCK_TRANSFER_STATUS];

export const isTransferDraft = (status?: string | null): boolean =>
  status === STOCK_TRANSFER_STATUS.DRAFT;

export const isTransferPending = (status?: string | null): boolean =>
  status === STOCK_TRANSFER_STATUS.PENDING;

export const isTransferConfirmed = (status?: string | null): boolean =>
  status === STOCK_TRANSFER_STATUS.CONFIRMED;

export const isTransferCancelled = (status?: string | null): boolean =>
  status === STOCK_TRANSFER_STATUS.CANCELLED;

export const canEditTransfer = (status?: string | null): boolean =>
  isTransferDraft(status);

export const canSubmitTransfer = (status?: string | null): boolean =>
  isTransferDraft(status);

export const canConfirmTransfer = (status?: string | null): boolean =>
  isTransferPending(status);

export const canCancelTransfer = (status?: string | null): boolean =>
  isTransferDraft(status) || isTransferPending(status);
