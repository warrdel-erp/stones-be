import * as quotationRepository from "../repositories/quotation.repository";
import * as opportunityRepository from "../repositories/opportunity.repository";
import * as holdRepository from "../repositories/hold.repository";
import { sequelize } from "../config/database";
import { AppError } from "../helper/appError";
import * as models from "../models";
import { scoped } from "../utils/scoped";
import { checkInventoryProductAvailability, checkInventoryProductsAvailabilityByIds } from "./inventoryProduct.service";
import * as salesOrderService from "./salesOrder.service";
import * as customerAddressRepository from "../repositories/customerAddress.repository";
import { CUSTOMER_ADDRESS_TYPES, DELIVERY_TYPES, HOLD_STAGES } from "../constants/tableTypes";
import { withAuditEvent } from "../utils/withAuditEvent";
import { AUDIT_EVENTS } from "../constants/auditEvents";


export const getQuotations = async (opportunityId: number, clientId: number) => {
  return await quotationRepository.getQuotationsByOpportunityId(opportunityId, clientId);
};

export const getQuotation = async (quotationId: number, clientId: number) => {
  const quote = await quotationRepository.getQuotationById(quotationId, clientId);
  if (!quote) {
    throw new AppError("Quotation not found", 404);
  }
  return quote;
};

export const createQuotation = async (
  opportunityId: number,
  clientId: number,
  payload: {
    inventoryItems?: Array<{
      inventoryProductId: number;
      sellingRate?: number;
      amount?: number;
      priceSource?: string;
    }>;
    notes?: string;
    validityDays?: number;
  }
) => {
  return await withAuditEvent(AUDIT_EVENTS.QUOTATION_CREATE, async ({ transaction }) => {
    const opportunity = await scoped(models.Opportunity).findOne({ where: { id: opportunityId, clientId }, transaction });
    if (!opportunity) throw new AppError("Opportunity not found", 404);
    if (opportunity.status === "SALES_ORDER" || opportunity.status === "CLOSED") {
      throw new AppError(`Cannot create quotation for opportunity in ${opportunity.status} stage`, 400);
    }

    // 1. Fetch existing quotations for this opportunity
    const existingQuotations = await quotationRepository.getQuotationsByOpportunityId(
      opportunityId,
      clientId,
      transaction
    );

    // Check if a DRAFT quotation already exists (Max 1 Draft rule)
    const existingDraft = existingQuotations.find((q: any) => q.status === "DRAFT");
    if (existingDraft) {
      throw new AppError("A draft quotation already exists for this opportunity. Cannot create another draft.", 400);
    }

    // Find the latest published quotation
    const publishedQuotations = existingQuotations
      .filter((q: any) => q.status !== "DRAFT")
      .sort((a: any, b: any) => Number(b.version) - Number(a.version));
    const lastPublishedQuote = publishedQuotations[0];

    // 2. Fetch current items:
    // If explicitly passed, use them.
    // Else if a published quotation exists, clone items from the last published quotation.
    // Else (initial quotation), fetch from opportunity requirement lines & allocations.
    let itemsToProcess = payload.inventoryItems || [];

    if (itemsToProcess.length === 0) {
      if (lastPublishedQuote && lastPublishedQuote.quotationInventoryProducts) {
        itemsToProcess = lastPublishedQuote.quotationInventoryProducts.map((item: any) => ({
          inventoryProductId: item.inventoryProductId,
          sellingRate: Number(item.sellingRate) || 0,
          amount: Number(item.amount) || 0,
          priceSource: item.priceSource || "Standard",
        }));
      } else {
        const requirements = await opportunityRepository.getRequirementLinesAndAllocations(
          opportunityId,
          clientId,
          transaction
        );

        const createdItems: any[] = [];
        requirements.forEach((req: any) => {
          const allocations = req.inventoryAllocations || [];
          const rawPrice = req.product?.singleUnitPrice;
          const parsedRate = Number(rawPrice);
          const defaultRate = isNaN(parsedRate) || rawPrice === null || rawPrice === undefined ? 0 : parsedRate;

          allocations.forEach((alloc: any) => {
            const invProd = alloc.inventoryProduct;
            const slabArea = Number(invProd?.slab?.receivedSqrFt || 0);
            const genericQty = Number(invProd?.genericProduct?.quantity || 0);
            const area = Number(invProd?.areaSqFt || slabArea || genericQty || 0);
            const rate = defaultRate;
            const amount = area > 0 ? rate * area : rate;

            createdItems.push({
              inventoryProductId: alloc.inventoryProductId,
              sellingRate: isNaN(rate) ? 0 : rate,
              amount: isNaN(amount) ? 0 : amount,
              priceSource: "Standard",
            });
          });
        });

        itemsToProcess = createdItems;
      }
    }

    if (itemsToProcess.length === 0) {
      throw new AppError("Cannot create quotation without inventory products.", 400);
    }

    // 3. Compute totals
    const subtotal = itemsToProcess.reduce((acc, item) => {
      const amt = Number(item.amount);
      return acc + (isNaN(amt) ? 0 : amt);
    }, 0);
    const taxAmount = 0;
    const grandTotal = subtotal;

    // Calculate version based on last published quotation version + 1
    const nextVersion = lastPublishedQuote ? Number(lastPublishedQuote.version) + 1 : 1;
    const quoteNumber = `QUO-OPP-${opportunityId}-V${nextVersion}`;
    const notesToUse = payload.notes !== undefined ? payload.notes : (lastPublishedQuote?.notes || "");
    const validityDaysToUse = payload.validityDays !== undefined ? payload.validityDays : (lastPublishedQuote?.validityDays ?? null);

    const quotation = await quotationRepository.createQuotation(
      {
        clientId,
        opportunityId,
        quoteNumber,
        version: nextVersion,
        status: "DRAFT",
        subtotal,
        taxAmount,
        grandTotal,
        notes: notesToUse,
        validityDays: validityDaysToUse,
      },
      itemsToProcess as any,
      transaction
    );

    // 5. Update opportunity stage / status
    await opportunityRepository.updateOpportunity(
      opportunityId,
      clientId,
      { status: "QUOTATION" },
      transaction
    );

    return quotation;
  });
};

export const publishQuotation = async (
  opportunityId: number,
  quotationId: number,
  clientId: number,
  accountId: number,
  syncHold?: boolean,
  addProductsToHold?: number[],
  locationId?: number,
  removeProductsFromHold?: number[],
  rates?: Record<string, number>
) => {
  return await withAuditEvent(AUDIT_EVENTS.QUOTATION_PUBLISH, async ({ transaction }) => {
    const quote = await quotationRepository.getQuotationById(quotationId, clientId);
    if (!quote) throw new AppError("Quotation not found", 404);
    if (quote.opportunityId !== Number(opportunityId)) {
      throw new AppError("Quotation does not belong to this opportunity", 400);
    }

    const opportunity = await scoped(models.Opportunity).findOne({ where: { id: opportunityId, clientId }, transaction });
    if (!opportunity) throw new AppError("Opportunity not found", 404);
    if (opportunity.status === "SALES_ORDER") {
      throw new AppError(`Cannot publish quotation because opportunity is already in SALES_ORDER stage`, 400);
    }

    // 1. Verify availability and amount of all allocated inventory products
    const items = quote.quotationInventoryProducts || [];
    
    if (items.length === 0) {
      throw new AppError("Cannot publish an empty quotation. Please add products first.", 400);
    }

    if (rates && Object.keys(rates).length > 0) {
      for (const item of items) {
        const invProdId = String(item.inventoryProductId);
        const prodId = String(item.inventoryProduct?.productId);
        const passedRate = rates[invProdId] !== undefined ? rates[invProdId] : rates[prodId];

        if (passedRate !== undefined && passedRate !== null && !isNaN(Number(passedRate))) {
          const newRate = Number(passedRate);
          const slabArea = Number(item.inventoryProduct?.slab?.receivedSqrFt || 0);
          const genericQty = Number(item.inventoryProduct?.genericProduct?.quantity || 0);
          const area = Number(item.inventoryProduct?.areaSqFt || slabArea || genericQty || 0);
          const newAmount = area > 0 ? newRate * area : newRate;
          await scoped(models.OpportunityQuotationInventoryProduct).update(
            { sellingRate: newRate, amount: newAmount },
            { where: { id: item.id, clientId, quotationId }, transaction }
          );
          item.sellingRate = newRate;
          item.amount = newAmount;
        }
      }
      await recalculateQuotationTotals(quotationId, clientId, transaction);
    }

    for (const item of items) {
      const sellingRate = item.sellingRate;
      if (sellingRate === null || sellingRate === undefined || Number(sellingRate) === 0) {
        const itemCode = item.inventoryProduct?.combinedNumber || `Item #${item.inventoryProductId}`;
        throw new AppError(`Cannot publish quotation. Rate is missing or 0 for ${itemCode}.`, 400);
      }
      
      const invProd = item.inventoryProduct;
      if (invProd) {
        if (!checkInventoryProductAvailability(invProd, true)) {
          const itemCode = invProd.combinedNumber || `Item #${invProd.id}`;
          throw new AppError(`Cannot publish quotation. Inventory product ${itemCode} is no longer available.`, 400);
        }
      }
    }

    // 2. Simply update status to PUBLISHED
    await scoped(models.OpportunityQuotation).update(
      { status: "PUBLISHED" },
      { where: { id: quotationId, clientId }, transaction }
    );

    // 3. Sync Hold if requested
    if (syncHold) {
      let hold: any = await holdRepository.getHoldByOpportunityId(opportunityId, clientId, transaction);
      if (!hold) {
        const opportunity: any = await opportunityRepository.getOpportunityById(opportunityId, clientId);
        if (!opportunity) throw new AppError("Opportunity not found", 404);
        
        if (!locationId) throw new AppError("Location ID is required to create a hold", 400);

        hold = await holdRepository.createHold({
          clientId,
          opportunityId,
          createdById: accountId,
          fabricatorId: opportunity.customerId,
          customerId: opportunity.customerId,
          locationId: locationId,
        }, transaction);
        hold.items = [];
      }

      // Compute items to delete (only explicitly requested ones)
      const existingHoldProductIds = (hold.items || []).map((i: any) => i.inventoryProductId);

      if (removeProductsFromHold && removeProductsFromHold.length > 0) {
        const toDeleteHoldItems = (hold.items || []).filter((i: any) => removeProductsFromHold.includes(i.inventoryProductId));
        
        for (const holdItem of toDeleteHoldItems) {
          await holdRepository.deleteHoldItem(holdItem.id, transaction);
        }
      }

      // Add requested items
      if (addProductsToHold && addProductsToHold.length > 0) {
        const holdItemsToCreate = addProductsToHold
          .filter((id) => !existingHoldProductIds.includes(id)) // avoid duplicates
          .map((id) => ({
            holdId: hold.id,
            inventoryProductId: id,
            clientId,
          }));
        if (holdItemsToCreate.length > 0) {
          await holdRepository.createHoldItems(holdItemsToCreate, transaction);
        }
      }
    }

    return await quotationRepository.getQuotationById(quotationId, clientId);
  });
};

const recalculateQuotationTotals = async (quotationId: number, clientId: number, transaction: any) => {
  const items = await scoped(models.OpportunityQuotationInventoryProduct).findAll({
    where: { quotationId, clientId },
    transaction
  });

  const subtotal = items.reduce((acc: number, item: any) => acc + (isNaN(Number(item.amount)) ? 0 : Number(item.amount)), 0);
  
  await scoped(models.OpportunityQuotation).update(
    { subtotal, grandTotal: subtotal },
    { where: { id: quotationId, clientId }, transaction }
  );
};

export const updateQuotationRates = async (
  opportunityId: number,
  quotationId: number,
  clientId: number,
  rates: Record<string, number>
) => {
  return await withAuditEvent(AUDIT_EVENTS.QUOTATION_RATES_UPDATE, async ({ transaction }) => {
    const quote = await quotationRepository.getQuotationById(quotationId, clientId);
    if (!quote || quote.opportunityId !== opportunityId) throw new AppError("Quotation not found or invalid", 404);
    if (quote.status !== "DRAFT") throw new AppError("Cannot edit a published quotation", 400);

    const opportunity = await scoped(models.Opportunity).findOne({ where: { id: opportunityId, clientId }, transaction });
    if (opportunity && (opportunity.status === "SALES_ORDER" || opportunity.status === "CLOSED")) {
      throw new AppError(`Cannot update quotation rates for opportunity in ${opportunity.status} stage`, 400);
    }

    const items = quote.quotationInventoryProducts || [];
    
    for (const item of items) {
      const invProdId = String(item.inventoryProductId);
      const prodId = String(item.inventoryProduct?.productId);
      const passedRate = rates[invProdId] !== undefined ? rates[invProdId] : rates[prodId];

      if (passedRate !== undefined && passedRate !== null && !isNaN(Number(passedRate))) {
        const newRate = Number(passedRate);
        const slabArea = Number(item.inventoryProduct?.slab?.receivedSqrFt || 0);
        const genericQty = Number(item.inventoryProduct?.genericProduct?.quantity || 0);
        const area = Number(item.inventoryProduct?.areaSqFt || slabArea || genericQty || 0);
        const newAmount = area > 0 ? newRate * area : newRate;

        await scoped(models.OpportunityQuotationInventoryProduct).update(
          { sellingRate: newRate, amount: newAmount },
          { where: { id: item.id, clientId, quotationId }, transaction, individualHooks: true }
        );
      }
    }

    await recalculateQuotationTotals(quotationId, clientId, transaction);
    return await quotationRepository.getQuotationById(quotationId, clientId);
  });
};

export const addQuotationProducts = async (
  opportunityId: number,
  quotationId: number,
  clientId: number,
  inventoryProductIds: number[]
) => {
  return await withAuditEvent(AUDIT_EVENTS.QUOTATION_PRODUCTS_ADD, async ({ transaction }) => {
    const quote = await quotationRepository.getQuotationById(quotationId, clientId);
    if (!quote || quote.opportunityId !== opportunityId) throw new AppError("Quotation not found or invalid", 404);
    if (quote.status !== "DRAFT") throw new AppError("Cannot edit a published quotation", 400);

    const opportunity = await scoped(models.Opportunity).findOne({ where: { id: opportunityId, clientId }, transaction });
    if (opportunity && (opportunity.status === "SALES_ORDER" || opportunity.status === "CLOSED")) {
      throw new AppError(`Cannot add products to quotation for opportunity in ${opportunity.status} stage`, 400);
    }

    const availability = await checkInventoryProductsAvailabilityByIds(clientId, inventoryProductIds, true);
    if (!availability.allAvailable) {
      throw new AppError(`Cannot add products: ${availability.unavailableItems.map(i => `${i.combinedNumber} (${i.reason})`).join(', ')}`, 400);
    }

    // Filter out already added products
    const existingIds = (quote.quotationInventoryProducts || []).map((i: any) => i.inventoryProductId);
    const newIds = inventoryProductIds.filter(id => !existingIds.includes(id));

    if (newIds.length === 0) {
      return quote;
    }

    const inventoryProducts = await scoped(models.InventoryProduct).findAll({
      where: { id: newIds, clientId },
      include: [
        { association: "product" },
        { association: "slab" },
        { association: "genericProduct" },
      ],
      transaction
    });

    const newItems = inventoryProducts.map((ip: any) => {
      const rawPrice = ip.product?.singleUnitPrice;
      const parsedRate = Number(rawPrice);
      const rate = isNaN(parsedRate) || rawPrice === null || rawPrice === undefined ? 0 : parsedRate;
      const slabArea = Number(ip.slab?.receivedSqrFt || 0);
      const genericQty = Number(ip.genericProduct?.quantity || 0);
      const area = Number(ip.areaSqFt || slabArea || genericQty || 0);
      const amount = area > 0 ? rate * area : rate;
      return {
        clientId,
        quotationId,
        inventoryProductId: ip.id,
        sellingRate: rate,
        amount,
        priceSource: "Standard"
      };
    });

    await scoped(models.OpportunityQuotationInventoryProduct).bulkCreate(newItems, { transaction });
    await recalculateQuotationTotals(quotationId, clientId, transaction);
    
    return await quotationRepository.getQuotationById(quotationId, clientId);
  });
};

export const removeQuotationProduct = async (
  opportunityId: number,
  quotationId: number,
  clientId: number,
  invProductId: number
) => {
  return await withAuditEvent(AUDIT_EVENTS.QUOTATION_PRODUCT_REMOVE, async ({ transaction }) => {
    const quote = await quotationRepository.getQuotationById(quotationId, clientId);
    if (!quote || quote.opportunityId !== opportunityId) throw new AppError("Quotation not found or invalid", 404);
    if (quote.status !== "DRAFT") throw new AppError("Cannot edit a published quotation", 400);

    const opportunity = await scoped(models.Opportunity).findOne({ where: { id: opportunityId, clientId }, transaction });
    if (opportunity && (opportunity.status === "SALES_ORDER" || opportunity.status === "CLOSED")) {
      throw new AppError(`Cannot remove products from quotation for opportunity in ${opportunity.status} stage`, 400);
    }

    await scoped(models.OpportunityQuotationInventoryProduct).destroy({
      where: { quotationId, clientId, inventoryProductId: invProductId },
      transaction,
      individualHooks: true
    });

    await recalculateQuotationTotals(quotationId, clientId, transaction);
    return await quotationRepository.getQuotationById(quotationId, clientId);
  });
};

export const createSalesOrderFromQuotation = async (
  opportunityId: number,
  quotationId: number,
  clientId: number,
  accountId: number,
  passedShippingAddressId?: number,
  defaultLocationId?: number
) => {
  return await withAuditEvent(AUDIT_EVENTS.QUOTATION_CONVERT_TO_SALES_ORDER, async ({ transaction }) => {
    const quote: any = await quotationRepository.getQuotationById(quotationId, clientId);
    if (!quote) throw new AppError("Quotation not found", 404);
    if (quote.opportunityId !== opportunityId) throw new AppError("Quotation does not belong to this opportunity", 400);
    if (quote.status !== "PUBLISHED") throw new AppError("Only PUBLISHED quotations can be converted to a Sales Order", 400);

    const opportunity: any = await opportunityRepository.getOpportunityById(opportunityId, clientId);
    if (!opportunity) throw new AppError("Opportunity not found", 404);
    if (opportunity.status === "SALES_ORDER") throw new AppError("Opportunity already has a Sales Order", 400);

    const items = quote.quotationInventoryProducts || [];
    if (items.length === 0) throw new AppError("Quotation has no products", 400);

    let shippingAddressId = passedShippingAddressId;

    if (!shippingAddressId) {
      // Get an address for the customer
      const addresses = await customerAddressRepository.getAddressesByCustomerId(opportunity.customerId);
      if (addresses && addresses.length > 0) {
        const shippingType = addresses.find((a: any) => a.addressType === CUSTOMER_ADDRESS_TYPES.SHIPPING);
        shippingAddressId = shippingType ? shippingType.id : addresses[0].id;
      }
    }

    if (!shippingAddressId) {
      throw new AppError("Customer has no shipping address. Please select or create a shipping address.", 400);
    }

    const hold: any = await holdRepository.getHoldByOpportunityId(opportunityId, clientId, transaction);
    const locationId = opportunity.locationId || hold?.locationId || defaultLocationId || 1;
    
    // Prepare Sales Order payload
    const salesOrderData = {
      clientId,
      accountId,
      createdById: accountId,
      customerId: opportunity.customerId,
      quotationId,
      locationId,
      shippingAddressId,
      deliveryType: DELIVERY_TYPES.DELIVERY,
      holdId: hold ? hold.id : null,
      internalNote: quote.notes,
      products: items.map((item: any) => ({
        inventoryProductId: item.inventoryProductId,
        unitPrice: item.sellingRate,
        isTaxable: true,
      }))
    };

    const result = await salesOrderService.createSalesOrder(salesOrderData, transaction);

    // Update Hold as SUPERSEDED by this Quotation
    if (hold) {
      await holdRepository.updateHold(
        hold.id,
        { stage: HOLD_STAGES.SUPERSEDED, supersededByQuotationId: quotationId },
        transaction
      );
    }

    await opportunityRepository.updateOpportunity(opportunityId, clientId, { status: "SALES_ORDER" }, transaction);

    return result.salesOrder;
  });
};
