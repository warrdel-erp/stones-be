import { DELIVERY_TYPES, SALES_ORDER_STATUS } from "../constants/tableTypes";

/**
 * Check if a deliveryType value represents customer pickup.
 */
export const isPickupDeliveryType = (deliveryType?: string | null): boolean => {
  if (!deliveryType) return false;
  return String(deliveryType).toLowerCase() === DELIVERY_TYPES.PICKUP;
};

/**
 * Check if a Sales Order is set to Pickup.
 */
export const isSalesOrderPickup = (salesOrder: any): boolean => {
  if (!salesOrder) return false;
  return isPickupDeliveryType(salesOrder.deliveryType);
};

/**
 * Check if a Sales Order is in draft (unpublished) status.
 */
export const isSalesOrderDraft = (salesOrder: any): boolean => {
  if (!salesOrder) return false;
  return salesOrder.status === SALES_ORDER_STATUS.DRAFT;
};

/**
 * Check if a Sales Order is published (not draft).
 */
export const isSalesOrderPublished = (salesOrder: any): boolean => {
  if (!salesOrder) return false;
  return (
    salesOrder.status === SALES_ORDER_STATUS.OPEN ||
    salesOrder.status === SALES_ORDER_STATUS.COMPLETED ||
    salesOrder.status === SALES_ORDER_STATUS.CLOSED
  );
};

/**
 * Check if a Sales Order is open.
 */
export const isSalesOrderOpen = (salesOrder: any): boolean => {
  if (!salesOrder) return false;
  return salesOrder.status === SALES_ORDER_STATUS.OPEN;
};

/**
 * Check if a Sales Order is closed or cancelled.
 */
export const isSalesOrderClosed = (salesOrder: any): boolean => {
  if (!salesOrder) return false;
  return (
    salesOrder.status === SALES_ORDER_STATUS.CLOSED ||
    salesOrder.status === SALES_ORDER_STATUS.CANCELLED
  );
};

