import { INVENTORY_ITEM_STATUS } from "../constants";

export interface InventoryStatusVisibilityOptions {
  showSold?: boolean;
  showCanceled?: boolean;
  showInitiated?: boolean;
}

export type InventoryStatusFilterInput = boolean | InventoryStatusVisibilityOptions;

const isTruthyFlag = (val: unknown): boolean => val === true || val === "true";

/**
 * Parse showSold, showCanceled, and showInitiated flags from query or body params.
 * Maintains backward compatibility with the legacy `showSoldCanceled` boolean param
 * when individual flags are not explicitly provided.
 */
export const parseInventoryStatusVisibility = (
  source: Record<string, any> = {}
): InventoryStatusVisibilityOptions => {
  const legacyShowSoldCanceled = isTruthyFlag(source.showSoldCanceled);

  const showSold =
    source.showSold !== undefined
      ? isTruthyFlag(source.showSold)
      : legacyShowSoldCanceled;

  const showCanceled =
    source.showCanceled !== undefined
      ? isTruthyFlag(source.showCanceled)
      : legacyShowSoldCanceled;

  const showInitiated =
    source.showInitiated !== undefined
      ? isTruthyFlag(source.showInitiated)
      : false;

  return {
    showSold,
    showCanceled,
    showInitiated,
  };
};

/**
 * Resolve which INVENTORY_ITEM_STATUS values should be excluded from queries.
 * Accepts either the new InventoryStatusVisibilityOptions object or a legacy
 * boolean (`excludeSoldCanceled`).
 */
export const getExcludedInventoryStatuses = (
  statusFilter: InventoryStatusFilterInput = false
): string[] => {
  if (typeof statusFilter === "boolean") {
    return statusFilter
      ? [
          INVENTORY_ITEM_STATUS.SOLD,
          INVENTORY_ITEM_STATUS.CANCELED,
          INVENTORY_ITEM_STATUS.INITIATE,
        ]
      : [];
  }

  const excluded: string[] = [];
  if (!statusFilter.showSold) {
    excluded.push(INVENTORY_ITEM_STATUS.SOLD);
  }
  if (!statusFilter.showCanceled) {
    excluded.push(INVENTORY_ITEM_STATUS.CANCELED);
  }
  if (!statusFilter.showInitiated) {
    excluded.push(INVENTORY_ITEM_STATUS.INITIATE);
  }
  return excluded;
};
