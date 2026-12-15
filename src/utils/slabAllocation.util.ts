import _ from "lodash";

export interface SelectedSlabPreview {
  id: number;
  combinedNumber: string | null;
  lot: string | null;
  block: string | null;
  receivingLength: number | null;
  receivingWidth: number | null;
  areaSqFt: number;
}

export interface SlabSelectionResult<T = any> {
  unitType: "slabs" | "sqft";
  requested: number;
  selectedInventory: T[];
  selectedSlabsCount: number;
  selectedAreaSqFt: number;
  availableSlabsCount: number;
  availableAreaSqFt: number;
  difference: number;
  isShortfall: boolean;
  isOverAllocated: boolean;
  isExactMatch: boolean;
  selectedSlabs: SelectedSlabPreview[];
}

const AREA_SCALE = 100; // Integer hundredths of a square foot to avoid floating-point drift
const MAX_EXACT_DP_TARGET_CENTS = 200000; // 2000.00 SF window for exact subset-sum DP
const GREEDY_PREFIX_STOP_CENTS = 150000; // Leave 1500.00 SF tail for exact DP if target is huge

/**
 * Computes a slab's area in square feet (rounded to 2 decimal places).
 */
export const getInventorySlabAreaSqFt = (inv: any): number => {
  if (!inv?.slab) return 0;

  const received = Number(inv.slab.receivedSqrFt);
  if (Number.isFinite(received) && received > 0) {
    return _.round(received, 2);
  }

  const length = Number(inv.slab.receivingLength) || 0;
  const width = Number(inv.slab.receivingWidth) || 0;
  if (length <= 0 || width <= 0) return 0;

  return _.round((length * width) / 144, 2);
};

const toAreaCents = (sqft: number): number => Math.max(0, Math.round(sqft * AREA_SCALE));

const getBundleKey = (inv: any): string => {
  const lot = inv?.slab?.lot ?? "";
  const block = inv?.slab?.block ?? "";
  return `${lot}::${block}`;
};

/**
 * Within a single bundle (already sorted alphanumerically), finds the subset of slabs
 * whose total area is >= targetCents with the smallest possible total area (nearest max area).
 *
 * Tie-breaking: because items are scanned in alphanumeric order and states are only populated
 * on first reach (strict `<` on bestOver), ties naturally favor the earliest slabs in the bundle.
 */
const findNearestMaxSubsetInBundle = <T>(
  items: { item: T; cents: number }[],
  targetCents: number
): T[] => {
  if (targetCents <= 0 || items.length === 0) return [];

  const totalCents = items.reduce((sum, entry) => sum + entry.cents, 0);
  if (totalCents <= targetCents) {
    return items.map((entry) => entry.item);
  }

  // If the remaining target for this single bundle is huge (> 2000 SF), take leading slabs
  // in alphanumeric order until remaining target is within the exact DP window.
  const prefixSelected: T[] = [];
  let startIdx = 0;
  let remainingTarget = targetCents;

  if (remainingTarget > MAX_EXACT_DP_TARGET_CENTS) {
    while (startIdx < items.length && remainingTarget > GREEDY_PREFIX_STOP_CENTS) {
      const current = items[startIdx];
      if (remainingTarget - current.cents <= 0) break;
      prefixSelected.push(current.item);
      remainingTarget -= current.cents;
      startIdx += 1;
    }
  }

  const tail = items.slice(startIdx);
  const tailTotal = tail.reduce((sum, entry) => sum + entry.cents, 0);
  if (tailTotal <= remainingTarget) {
    return [...prefixSelected, ...tail.map((entry) => entry.item)];
  }

  // Exact subset-sum DP tracking all reachable sums strictly below remainingTarget,
  // and keeping the smallest sum >= remainingTarget in bestOver.
  const parentItem = new Int32Array(remainingTarget).fill(-1);
  const prevSum = new Int32Array(remainingTarget);
  parentItem[0] = -2; // sentinel for sum = 0

  let maxReachable = 0;
  let bestOver = Infinity;
  let bestOverPrev = -1;
  let bestOverItem = -1;

  for (let i = 0; i < tail.length; i += 1) {
    const w = tail[i].cents;
    if (w <= 0) continue;

    const upper = Math.min(maxReachable, remainingTarget - 1);
    for (let s = upper; s >= 0; s -= 1) {
      if (parentItem[s] === -1) continue;
      const nextSum = s + w;

      if (nextSum >= remainingTarget) {
        if (nextSum < bestOver) {
          bestOver = nextSum;
          bestOverPrev = s;
          bestOverItem = i;
        }
      } else if (parentItem[nextSum] === -1) {
        parentItem[nextSum] = i;
        prevSum[nextSum] = s;
      }
    }

    maxReachable = Math.min(remainingTarget - 1, maxReachable + w);
    if (bestOver === remainingTarget) {
      break; // Exact match achieved
    }
  }

  if (bestOverItem === -1) {
    // Defensive fallback (should not occur since tailTotal > remainingTarget)
    return [...prefixSelected, ...tail.map((entry) => entry.item)];
  }

  const chosenIndices: number[] = [bestOverItem];
  let curr = bestOverPrev;
  while (curr > 0) {
    const idx = parentItem[curr];
    if (idx < 0) break;
    chosenIndices.push(idx);
    curr = prevSum[curr];
  }

  chosenIndices.sort((a, b) => a - b);
  return [...prefixSelected, ...chosenIndices.map((idx) => tail[idx].item)];
};

/**
 * Selects slabs by area following alphanumeric bundle order:
 * 1. If total available area <= target area, returns all available slabs with positive area.
 * 2. Otherwise, consumes bundles in alphanumeric (lot, block, combinedNumber) order.
 *    Full bundles are taken until reaching the closing bundle where accumulated + bundle >= target.
 * 3. Inside the closing bundle, selects the subset yielding the nearest total area >= target.
 */
export const selectSlabsByArea = <T>(
  sortedAvailableInventory: T[],
  targetSqFt: number
): T[] => {
  const targetCents = toAreaCents(targetSqFt);
  if (targetCents <= 0 || sortedAvailableInventory.length === 0) return [];

  const positiveEntries = sortedAvailableInventory
    .map((item) => ({ item, cents: toAreaCents(getInventorySlabAreaSqFt(item)) }))
    .filter((entry) => entry.cents > 0);

  if (positiveEntries.length === 0) return [];

  const totalAvailableCents = positiveEntries.reduce((sum, e) => sum + e.cents, 0);
  if (totalAvailableCents <= targetCents) {
    return positiveEntries.map((e) => e.item);
  }

  // Group into bundles while preserving the existing alphanumeric DB sort order
  const bundles: { key: string; entries: { item: T; cents: number }[]; totalCents: number }[] = [];
  const bundleMap = new Map<string, { key: string; entries: { item: T; cents: number }[]; totalCents: number }>();

  for (const entry of positiveEntries) {
    const key = getBundleKey(entry.item);
    let group = bundleMap.get(key);
    if (!group) {
      group = { key, entries: [], totalCents: 0 };
      bundleMap.set(key, group);
      bundles.push(group);
    }
    group.entries.push(entry);
    group.totalCents += entry.cents;
  }

  const selected: T[] = [];
  let accumulatedCents = 0;

  for (const bundle of bundles) {
    const remainingCents = targetCents - accumulatedCents;
    if (remainingCents <= 0) break;

    if (bundle.totalCents <= remainingCents) {
      for (const entry of bundle.entries) {
        selected.push(entry.item);
      }
      accumulatedCents += bundle.totalCents;
    } else {
      const closingSelection = findNearestMaxSubsetInBundle(bundle.entries, remainingCents);
      selected.push(...closingSelection);
      break;
    }
  }

  return selected;
};

/**
 * Unified allocation selector used by both requirement line creation and pre-submit preview.
 * Expects `sortedAvailableInventory` to already be filtered to IN_INVENTORY and sorted
 * alphanumerically by (slab.lot ASC, slab.block ASC, combinedNumber ASC).
 */
export const selectSlabsForRequirement = <T extends { id: number }>(params: {
  sortedAvailableInventory: T[];
  unitType: "slabs" | "sqft";
  requiredCount: number;
  manuallySelectedIds?: number[];
  autoAllocate?: boolean;
}): SlabSelectionResult<T> => {
  const {
    sortedAvailableInventory,
    unitType,
    requiredCount,
    manuallySelectedIds = [],
    autoAllocate = true,
  } = params;

  const requested = Number(requiredCount) || 0;
  const manualSet = new Set(manuallySelectedIds.map(Number));

  const availableSlabsCount = sortedAvailableInventory.length;
  const availableAreaSqFt = _.round(
    sortedAvailableInventory.reduce((sum, inv) => sum + getInventorySlabAreaSqFt(inv), 0),
    2
  );

  const selectedInventory: T[] = [];
  const selectedIds = new Set<number>();

  if (unitType === "sqft") {
    let manualAreaCents = 0;
    const targetCents = toAreaCents(requested);

    // 1. Include manually selected slabs first
    for (const inv of sortedAvailableInventory) {
      if (manualSet.has(Number(inv.id))) {
        selectedInventory.push(inv);
        selectedIds.add(Number(inv.id));
        manualAreaCents += toAreaCents(getInventorySlabAreaSqFt(inv));
      }
    }

    // 2. Auto-allocate remaining area if needed
    if (autoAllocate && manualAreaCents < targetCents) {
      const remainingCandidates = sortedAvailableInventory.filter(
        (inv) => !selectedIds.has(Number(inv.id))
      );
      const remainingSqFt = (targetCents - manualAreaCents) / AREA_SCALE;
      const autoSelected = selectSlabsByArea(remainingCandidates, remainingSqFt);
      for (const inv of autoSelected) {
        selectedInventory.push(inv);
        selectedIds.add(Number(inv.id));
      }
    }
  } else {
    // unitType === "slabs"
    // 1. Include manually selected slabs first (up to requested)
    for (const inv of sortedAvailableInventory) {
      if (selectedInventory.length >= requested) break;
      if (manualSet.has(Number(inv.id))) {
        selectedInventory.push(inv);
        selectedIds.add(Number(inv.id));
      }
    }

    // 2. Auto-allocate remaining count in alphanumeric bundle order
    if (autoAllocate) {
      for (const inv of sortedAvailableInventory) {
        if (selectedInventory.length >= requested) break;
        if (!selectedIds.has(Number(inv.id))) {
          selectedInventory.push(inv);
          selectedIds.add(Number(inv.id));
        }
      }
    }
  }

  const selectedSlabsCount = selectedInventory.length;
  const selectedAreaSqFt = _.round(
    selectedInventory.reduce((sum, inv) => sum + getInventorySlabAreaSqFt(inv), 0),
    2
  );

  const difference =
    unitType === "sqft"
      ? _.round(selectedAreaSqFt - requested, 2)
      : selectedSlabsCount - requested;

  const epsilon = unitType === "sqft" ? 0.005 : 0;
  const isShortfall = difference < -epsilon;
  const isOverAllocated = difference > epsilon;
  const isExactMatch = !isShortfall && !isOverAllocated;

  const selectedSlabs: SelectedSlabPreview[] = selectedInventory.map((inv: any) => ({
    id: Number(inv.id),
    combinedNumber: inv.combinedNumber ?? null,
    lot: inv.slab?.lot ?? null,
    block: inv.slab?.block ?? null,
    receivingLength: inv.slab?.receivingLength != null ? Number(inv.slab.receivingLength) : null,
    receivingWidth: inv.slab?.receivingWidth != null ? Number(inv.slab.receivingWidth) : null,
    areaSqFt: getInventorySlabAreaSqFt(inv),
  }));

  return {
    unitType,
    requested,
    selectedInventory,
    selectedSlabsCount,
    selectedAreaSqFt,
    availableSlabsCount,
    availableAreaSqFt,
    difference,
    isShortfall,
    isOverAllocated,
    isExactMatch,
    selectedSlabs,
  };
};
