import Decimal from "decimal.js";
import { UNITS_OF_MEASUREMENT } from "../constants";

export type ServiceCalculationStage = "so" | "pl" | "lo" | "final";

const SQ_FT_UOM_ID = UNITS_OF_MEASUREMENT.find((u) => u.code === "SF")?.id ?? 1;
const EACH_UOM_ID = UNITS_OF_MEASUREMENT.find((u) => u.code === "EA")?.id ?? 14;

/**
 * Determines whether a Service or TradeService is priced per Square Foot (SF).
 * Any non-SF unit (such as EA / Each) is treated as per-item count.
 */
export function isSquareFootService(serviceLike: any): boolean {
  if (!serviceLike) return false;

  const uomId = Number(serviceLike?.service?.uomId ?? serviceLike?.uomId);
  if (uomId === SQ_FT_UOM_ID) return true;
  if (uomId === EACH_UOM_ID) return false;

  const unitCandidates = [
    serviceLike?.service?.uom?.code,
    serviceLike?.uom?.code,
    serviceLike?.rateUnit,
    serviceLike?.service?.uom?.name,
    serviceLike?.uom?.name,
  ];

  for (const candidate of unitCandidates) {
    if (typeof candidate !== "string") continue;
    const normalized = candidate.trim().toLowerCase();
    if (!normalized) continue;
    if (
      normalized === "sf" ||
      normalized === "sqft" ||
      normalized === "sq ft" ||
      normalized === "sq.ft" ||
      normalized === "square foot" ||
      normalized === "square feet"
    ) {
      return true;
    }
    if (normalized === "ea" || normalized === "each") {
      return false;
    }
  }

  return false;
}

/**
 * Resolves the canonical rate unit code (e.g. "SF" or "EA") for a Service or TradeService.
 */
export function getServiceRateUnit(serviceLike: any): string | null {
  if (!serviceLike) return null;
  if (serviceLike?.chargeType === "fixed") return null;

  const uomId = Number(serviceLike?.service?.uomId ?? serviceLike?.uomId);
  const matchedUom = UNITS_OF_MEASUREMENT.find((u) => u.id === uomId);
  if (matchedUom) return matchedUom.code;

  return (
    serviceLike?.service?.uom?.code ||
    serviceLike?.uom?.code ||
    serviceLike?.rateUnit ||
    serviceLike?.service?.uom?.name ||
    null
  );
}

function areaFromDimensions(length?: number | string | null, width?: number | string | null): number {
  const l = Number(length) || 0;
  const w = Number(width) || 0;
  if (l <= 0 || w <= 0) return 0;
  return new Decimal(l).times(w).dividedBy(144).toNumber();
}

/**
 * Calculates the square footage for a single SalesOrderProduct according to the stage.
 * Generic (non-slab) products always return 0 because they only use the "Each" (EA) unit.
 */
export function calculateProductAreaSqFt(product: any, stage: ServiceCalculationStage = "final"): number {
  if (!product) return 0;

  const isSlab = Boolean(
    product.isSlabType ??
      product.inventoryProduct?.isSlabType ??
      product.inventoryProduct?.product?.isSlabType
  );

  // Generic products only have the "Each" unit — SF never applies to them
  if (!isSlab) {
    return 0;
  }

  const loArea =
    areaFromDimensions(product.loRemeasureLength, product.loRemeasureWidth) ||
    Number(product.loSqrFt) ||
    0;
  const plArea =
    areaFromDimensions(product.plRemeasureLength, product.plRemeasureWidth) ||
    Number(product.plSqrFt) ||
    0;
  const receivingArea =
    Number(product.receivingAreaSqFt) ||
    areaFromDimensions(
      product.inventoryProduct?.slab?.receivingLength,
      product.inventoryProduct?.slab?.receivingWidth
    ) ||
    0;

  if (stage === "so") {
    return receivingArea;
  }
  if (stage === "pl") {
    return plArea || receivingArea;
  }
  // "lo" and "final"
  return loArea || plArea || receivingArea;
}

/**
 * Calculates the variable-rate service quantity for a list of products based on the service's UOM:
 * - Square Foot (SF): sum of slab square footage (generic products contribute 0).
 * - Each (EA): total count of items (slabs + generic products).
 */
export function calculateVariableServiceQuantity(
  serviceLike: any,
  products: any[] = [],
  stage: ServiceCalculationStage = "final"
): number {
  if (!Array.isArray(products) || products.length === 0) {
    return 0;
  }

  if (isSquareFootService(serviceLike)) {
    const totalSqFt = products.reduce(
      (acc, product) => acc.plus(calculateProductAreaSqFt(product, stage)),
      new Decimal(0)
    );
    return totalSqFt.toDP(2).toNumber();
  }

  // EA (Each): 1 unit per product (applies to slabs and generic products)
  return products.length;
}
