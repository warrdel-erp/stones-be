import { sequelize } from "../config/database";
import { AppError } from "../helper/appError";
import * as guestSelectionRepository from "../repositories/guestSelection.repository";
import * as salesOrderService from "./salesOrder.service";
import * as salesOrderRequirementRepository from "../repositories/salesOrderRequirement.repository";
import * as salesOrderProductRepository from "../repositories/salesOrderProduct.repository";
import * as inventoryProductRepository from "../repositories/inventoryProduct.repository";
import * as slabRepository from "../repositories/slab.repository";
import * as opportunityRepository from "../repositories/opportunity.repository";
import * as quotationRepository from "../repositories/quotation.repository";
import { getAvailableInventoryProductsForProduct } from "../repositories/product.repository";
import * as models from "../models";
import { scoped } from "../utils/scoped";
import { INVENTORY_ITEM_STATUS, SALES_TAX } from "../constants";
import { SALE_ORDER_PRODUCT_STAGES } from "../constants/tableTypes";
import { selectSlabsForRequirement } from "../utils/slabAllocation.util";
import { validateAndNormalizePhone } from "../utils/phone.util";
import { generateSignedGetUrl } from "./s3File.service";
import { withAuditEvent } from "../utils/withAuditEvent";
import { AUDIT_EVENTS } from "../constants/auditEvents";
import {
  ConvertGuestSelectionToQuotationInput,
  ConvertGuestSelectionToSalesOrderInput,
} from "../validators/guestSelection.validator";

const extractActualQrCode = (rawQr: string): string => {
  if (!rawQr) return "";
  const trimmed = rawQr.trim();
  if (trimmed.includes("/")) {
    const parts = trimmed.split("/").filter(Boolean);
    return parts[parts.length - 1] || trimmed;
  }
  return trimmed;
};

const signImagesArray = async (images?: any[]) => {
  if (!Array.isArray(images) || images.length === 0) return;
  await Promise.all(
    images.map(async (img: any) => {
      if (img?.s3File?.s3Bucket && img?.s3File?.s3Key) {
        const signedUrl = await generateSignedGetUrl(img.s3File.s3Bucket, img.s3File.s3Key);
        img.s3File.url = signedUrl;
        img.imageUrl = signedUrl;
      } else if (img?.s3File?.url && !img.imageUrl) {
        img.imageUrl = img.s3File.url;
      }
    })
  );
};

export const getClientDetailsByQrCode = async (qrCode: string) => {
  const cleanQr = extractActualQrCode(qrCode);
  if (!cleanQr) {
    throw new AppError("Client QR code is required", 400);
  }

  const client = await guestSelectionRepository.findClientByQrCode(cleanQr);
  if (!client) {
    throw new AppError("Client not found for scanned QR code", 404);
  }

  return client;
};

export const getInventoryProductDetailsByQrCode = async (qrCode: string) => {
  const cleanQr = extractActualQrCode(qrCode);
  if (!cleanQr) {
    throw new AppError("Inventory Product QR code is required", 400);
  }

  const inventoryProductModel: any = await guestSelectionRepository.findInventoryProductByQrCode(cleanQr);
  if (!inventoryProductModel) {
    throw new AppError("Inventory Product not found for scanned QR code", 404);
  }

  const inventoryProduct = inventoryProductModel.get
    ? inventoryProductModel.get({ plain: true })
    : inventoryProductModel;

  if (inventoryProduct.status !== INVENTORY_ITEM_STATUS.IN_INVENTORY) {
    throw new AppError(
      `Inventory product is not available (Current status: ${inventoryProduct.status || "Unavailable"})`,
      400
    );
  }

  await signImagesArray(inventoryProduct.images);
  await signImagesArray(inventoryProduct.product?.images);

  return inventoryProduct;
};

export const getProductDetailsByQrId = async (rawProductId: string, clientQr?: string) => {
  const cleanIdStr = extractActualQrCode(rawProductId);
  const productId = Number(cleanIdStr);
  if (!cleanIdStr || isNaN(productId) || productId <= 0) {
    throw new AppError("Valid Product QR code is required", 400);
  }

  let clientId: number | undefined;
  if (clientQr) {
    const cleanClientQr = extractActualQrCode(clientQr);
    if (cleanClientQr) {
      const client: any = await guestSelectionRepository.findClientByQrCode(cleanClientQr);
      if (client) {
        clientId = client.id;
      }
    }
  }

  const productModel: any = await guestSelectionRepository.findProductByIdForGuest(productId, clientId);
  if (!productModel) {
    throw new AppError("Product not found for scanned QR code", 404);
  }

  const product = productModel.get ? productModel.get({ plain: true }) : productModel;
  await signImagesArray(product.images);

  return product;
};

export const submitGuestSelection = async (data: {
  clientQr: string;
  guestName: string;
  guestMobile: string;
  guestEmail: string;
  choiceDescription?: string;
  inventoryProductQrs?: string[];
  productRequests?: Array<{ productId: number; quantity: number }>;
}) => {
  const {
    clientQr,
    guestName,
    guestMobile,
    guestEmail,
    choiceDescription,
    inventoryProductQrs,
    productRequests,
  } = data;

  if (!clientQr) {
    throw new AppError("Client QR code is required", 400);
  }
  if (!guestName || !guestMobile || !guestEmail) {
    throw new AppError("Guest Name, Mobile, and Email are required", 400);
  }

  const normalizedGuestMobile = validateAndNormalizePhone(guestMobile, "Mobile number", {
    required: true,
  })!;

  const hasInventoryQrs = Array.isArray(inventoryProductQrs) && inventoryProductQrs.length > 0;
  const hasProductRequests = Array.isArray(productRequests) && productRequests.length > 0;

  if (!hasInventoryQrs && !hasProductRequests) {
    throw new AppError("At least one inventory product or product request must be selected", 400);
  }

  const cleanClientQr = extractActualQrCode(clientQr);
  const client: any = await guestSelectionRepository.findClientByQrCode(cleanClientQr);
  if (!client) {
    throw new AppError("Invalid Client QR code", 404);
  }

  const itemsToCreate: guestSelectionRepository.GuestSelectionItemInput[] = [];

  if (hasInventoryQrs) {
    const cleanQrs = inventoryProductQrs!.map(extractActualQrCode).filter(Boolean);
    const inventoryProducts: any[] = await guestSelectionRepository.findInventoryProductsByQrCodes(cleanQrs);
    const availableProducts = inventoryProducts.filter(
      (ip) => ip.status === INVENTORY_ITEM_STATUS.IN_INVENTORY && ip.clientId === client.id
    );

    if (availableProducts.length === 0 && !hasProductRequests) {
      throw new AppError("None of the selected inventory products are currently available in inventory", 400);
    }

    availableProducts.forEach((ip) => {
      itemsToCreate.push({
        inventoryProductId: ip.id,
        productId: ip.productId ?? null,
        quantity: 1,
      });
    });
  }

  if (hasProductRequests) {
    const validRequests = productRequests!.filter(
      (req) => Number(req.productId) > 0 && Number(req.quantity) >= 1
    );

    if (validRequests.length === 0 && itemsToCreate.length === 0) {
      throw new AppError("Please provide a valid product and quantity (at least 1)", 400);
    }

    const requestedProductIds = Array.from(new Set(validRequests.map((r) => Number(r.productId))));
    const validProducts: any[] = await guestSelectionRepository.findProductsByIdsForGuest(
      requestedProductIds,
      client.id
    );
    const validProductIdSet = new Set(validProducts.map((p) => p.id));

    validRequests.forEach((req) => {
      const pid = Number(req.productId);
      const qty = Math.max(1, Math.floor(Number(req.quantity)));
      if (validProductIdSet.has(pid)) {
        itemsToCreate.push({
          inventoryProductId: null,
          productId: pid,
          quantity: qty,
        });
      }
    });
  }

  if (itemsToCreate.length === 0) {
    throw new AppError("No valid products or inventory items found to submit", 400);
  }

  return await withAuditEvent(AUDIT_EVENTS.GUEST_SELECTION_CREATE, async ({ transaction }) => {
    const selection = await guestSelectionRepository.createGuestSelection(
      {
        clientId: client.id,
        guestName,
        guestMobile: normalizedGuestMobile,
        guestEmail,
        choiceDescription,
      },
      itemsToCreate,
      transaction
    );

    return selection;
  });
};

export const getGuestSelections = async (
  clientId: number,
  page: number,
  limit: number,
  search?: string
) => {
  return await guestSelectionRepository.getGuestSelectionsByClient(clientId, page, limit, search);
};

export const getGuestSelectionById = async (id: number, clientId: number) => {
  const selectionModel: any = await guestSelectionRepository.getGuestSelectionById(id, clientId);
  if (!selectionModel) {
    throw new AppError("Guest Selection not found", 404);
  }

  const selection = selectionModel.get ? selectionModel.get({ plain: true }) : selectionModel;

  if (Array.isArray(selection.items)) {
    await Promise.all(
      selection.items.map(async (item: any) => {
        if (item.inventoryProduct) {
          await signImagesArray(item.inventoryProduct.images);
          await signImagesArray(item.inventoryProduct.product?.images);
        }
        if (item.product) {
          await signImagesArray(item.product.images);
        }
      })
    );
  }

  return selection;
};

export const deleteGuestSelection = async (id: number, clientId: number) => {
  return await withAuditEvent(AUDIT_EVENTS.GUEST_SELECTION_DELETE, async ({ transaction }) => {
    const deleted = await guestSelectionRepository.deleteGuestSelection(id, clientId, transaction);
    if (!deleted) {
      throw new AppError("Guest Selection not found or already deleted", 404);
    }
    return deleted;
  });
};

export const updateGuestSelectionStatus = async (
  id: number,
  clientId: number,
  status: "pending" | "reviewed" | "converted" | "cancelled"
) => {
  return await withAuditEvent(AUDIT_EVENTS.GUEST_SELECTION_STATUS_UPDATE, async ({ transaction }) => {
    const updated = await guestSelectionRepository.updateGuestSelectionStatus(id, clientId, status, transaction);
    if (!updated) {
      throw new AppError("Guest Selection not found or status unchanged", 404);
    }
    return updated;
  });
};

const computeInventoryItemArea = (invProd: any): number => {
  if (!invProd?.isSlabType) {
    return Number(invProd?.genericProduct?.quantity || 1) || 1;
  }
  const receivedSqrFt = Number(invProd?.slab?.receivedSqrFt || 0);
  if (receivedSqrFt > 0) return receivedSqrFt;
  const len = Number(invProd?.slab?.receivingLength || 0);
  const wid = Number(invProd?.slab?.receivingWidth || 0);
  if (len > 0 && wid > 0) return Number(((len * wid) / 144).toFixed(2));
  return 0;
};

export const convertGuestSelectionToSalesOrder = async (
  id: number,
  clientId: number,
  accountId: number,
  defaultLocationId: number,
  payload: ConvertGuestSelectionToSalesOrderInput
) => {
  return await withAuditEvent(AUDIT_EVENTS.GUEST_SELECTION_CONVERT_TO_SO, async ({ transaction }) => {
    const selectionModel: any = await guestSelectionRepository.getGuestSelectionById(id, clientId);
    if (!selectionModel) {
      throw new AppError("Guest Selection not found", 404);
    }
    const selection = selectionModel.get ? selectionModel.get({ plain: true }) : selectionModel;

    if (selection.status === "cancelled") {
      throw new AppError("Cannot create a Sales Order from a cancelled guest selection", 400);
    }
    if (selection.status === "converted") {
      throw new AppError("This guest selection has already been converted", 400);
    }

    const specificProducts = payload.products || [];
    const requirementRequests = payload.requirements || [];

    if (specificProducts.length === 0 && requirementRequests.length === 0) {
      throw new AppError("Please select at least one product to create a Sales Order", 400);
    }

    const locationId = payload.soLocationId || defaultLocationId;
    if (!locationId) {
      throw new AppError("Location is required to create a Sales Order", 400);
    }

    const defaultNote = selection.choiceDescription
      ? `Guest Selection #${selection.id} (${selection.guestName}): ${selection.choiceDescription}`
      : `Created from Guest Selection #${selection.id} (${selection.guestName})`;

    const soResult = await salesOrderService.createSalesOrder(
      {
        customerId: payload.customerId,
        shippingAddressId: payload.shippingAddressId,
        deliveryType: payload.deliveryType,
        soDate: payload.soDate || new Date().toISOString().split("T")[0],
        customerPo: payload.customerPo || undefined,
        customerPoDate: payload.customerPoDate || undefined,
        expDeliveryDate: payload.expDeliveryDate || undefined,
        paymentTermId: payload.paymentTermId ?? undefined,
        deliveryNotes: payload.deliveryNotes || undefined,
        internalNotes: payload.internalNotes || defaultNote,
        accountId,
        createdById: accountId,
        clientId,
        locationId,
        products: specificProducts,
      },
      transaction
    );

    const salesOrder = soResult.salesOrder;
    const taxPercentage = salesOrder.taxId
      ? SALES_TAX.find((e) => e.id == salesOrder.taxId)?.value || 0
      : 0;
    const usedInventoryIds = new Set<number>(
      specificProducts.map((p) => Number(p.inventoryProductId))
    );

    let allocatedFromRequirementsCount = 0;

    for (const reqItem of requirementRequests) {
      const availableInventoryAll = await getAvailableInventoryProductsForProduct(
        reqItem.productId,
        clientId,
        undefined,
        locationId,
        undefined,
        undefined,
        transaction
      );

      const availableInventory = availableInventoryAll.filter(
        (inv: any) =>
          inv.status === INVENTORY_ITEM_STATUS.IN_INVENTORY &&
          !usedInventoryIds.has(Number(inv.id))
      );

      const autoSelection = selectSlabsForRequirement({
        sortedAvailableInventory: availableInventory as any[],
        unitType: "slabs",
        requiredCount: Number(reqItem.requiredCount),
        autoAllocate: true,
      });

      const requirement: any = await salesOrderRequirementRepository.createRequirementLine(
        {
          clientId,
          salesOrderId: salesOrder.id,
          productId: reqItem.productId,
          unitType: "slabs",
          requiredCount: reqItem.requiredCount,
          allocatedCount: 0,
          unitPrice: reqItem.unitPrice,
          lineDiscountPercentage: 0,
          status: "PENDING",
          locationId,
        },
        transaction
      );

      let allocatedForLine = 0;

      for (const inv of autoSelection.selectedInventory) {
        const invId = Number((inv as any).id);
        let receivingAreaSqFt = null;
        if ((inv as any).isSlabType) {
          const slab: any = await slabRepository.getSlabByInventoryProductId(invId, transaction);
          if (slab) {
            receivingAreaSqFt = slab.receivedSqrFt;
          }
        }

        await salesOrderProductRepository.createSalesOrderProduct(
          {
            salesOrderId: salesOrder.id,
            inventoryProductId: invId,
            unitPrice: reqItem.unitPrice,
            lineDiscountPercentage: 0,
            soDiscountPercentage: Number(salesOrder.discountPercentage) || 0,
            taxPercentage,
            isSlabType: Boolean((inv as any).isSlabType),
            receivingAreaSqFt,
            stage: SALE_ORDER_PRODUCT_STAGES.SALES_ORDER,
            requirementLineId: requirement.id,
            clientId,
            locationId,
          },
          transaction
        );

        await inventoryProductRepository.updateInventoryProductStatusById(
          invId,
          INVENTORY_ITEM_STATUS.ALLOCATED,
          transaction
        );

        usedInventoryIds.add(invId);
        allocatedForLine += 1;
        allocatedFromRequirementsCount += 1;
      }

      const reqStatus =
        allocatedForLine >= Number(reqItem.requiredCount)
          ? "COMPLETE"
          : allocatedForLine > 0
            ? "PARTIAL"
            : "PENDING";

      await salesOrderRequirementRepository.updateRequirementLine(
        requirement.id,
        clientId,
        {
          allocatedCount: allocatedForLine,
          status: reqStatus,
        },
        transaction
      );
    }

    await guestSelectionRepository.updateGuestSelectionStatus(id, clientId, "converted", transaction);

    return {
      salesOrder,
      allocatedFromRequirementsCount,
      requirementLinesCount: requirementRequests.length,
    };
  });
};

export const convertGuestSelectionToQuotation = async (
  id: number,
  clientId: number,
  accountId: number,
  defaultLocationId: number | undefined,
  payload: ConvertGuestSelectionToQuotationInput
) => {
  return await withAuditEvent(
    AUDIT_EVENTS.GUEST_SELECTION_CONVERT_TO_QUOTATION,
    async ({ transaction }) => {
      const selectionModel: any = await guestSelectionRepository.getGuestSelectionById(id, clientId);
      if (!selectionModel) {
        throw new AppError("Guest Selection not found", 404);
      }
      const selection = selectionModel.get ? selectionModel.get({ plain: true }) : selectionModel;

      if (selection.status === "cancelled") {
        throw new AppError("Cannot create a Quotation from a cancelled guest selection", 400);
      }
      if (selection.status === "converted") {
        throw new AppError("This guest selection has already been converted", 400);
      }

      const specificProducts = payload.products || [];
      const requirementRequests = payload.requirements || [];

      if (specificProducts.length === 0 && requirementRequests.length === 0) {
        throw new AppError("Please select at least one product to create a Quotation", 400);
      }

      const customer: any = await scoped(models.Customer).findOne({
        where: { id: payload.customerId, clientId },
        transaction,
      });
      if (!customer) {
        throw new AppError("Customer not found", 404);
      }

      let taxRate = 0;
      if (!customer.taxExempt && customer.salesTaxId) {
        const tax = SALES_TAX.find((t) => t.id === customer.salesTaxId);
        if (tax) taxRate = tax.value;
      }

      const opportunityName =
        payload.opportunityName?.trim() ||
        `Guest Selection #${selection.id} - ${selection.guestName}`;

      const notes =
        payload.notes !== undefined && payload.notes !== null
          ? payload.notes
          : selection.choiceDescription || "";

      const opportunity: any = await opportunityRepository.createOpportunity(
        {
          clientId,
          createdById: accountId,
          customerId: payload.customerId,
          contactPerson: selection.guestName,
          phone: selection.guestMobile,
          opportunityName,
          notes,
          status: "OPEN",
          taxRate,
        },
        transaction
      );

      const usedInventoryIds = new Set<number>();
      const quotationItems: Array<{
        inventoryProductId: number;
        sellingRate: number;
        amount: number;
        priceSource: string;
      }> = [];

      // 1. Handle specific inventory products grouped by productId
      const groupedSpecific = new Map<
        number,
        Array<{ invProd: any; unitPrice: number }>
      >();

      for (const item of specificProducts) {
        const invId = Number(item.inventoryProductId);
        if (usedInventoryIds.has(invId)) continue;

        const invProd: any = await scoped(models.InventoryProduct).findOne({
          where: { id: invId, clientId },
          include: [
            { association: "slab" },
            { association: "genericProduct" },
          ],
          transaction,
        });

        if (!invProd) {
          throw new AppError(`Inventory product #${invId} not found`, 404);
        }

        if (invProd.status !== INVENTORY_ITEM_STATUS.IN_INVENTORY) {
          const itemCode = invProd.combinedNumber || `#${invId}`;
          throw new AppError(
            `Inventory product ${itemCode} is not in inventory (status: ${invProd.status})`,
            400
          );
        }

        usedInventoryIds.add(invId);
        const prodId = Number(invProd.productId);
        const list = groupedSpecific.get(prodId) || [];
        list.push({ invProd, unitPrice: Number(item.unitPrice) || 0 });
        groupedSpecific.set(prodId, list);
      }

      for (const [productId, entries] of groupedSpecific.entries()) {
        const requirement: any = await opportunityRepository.createRequirementProduct(
          {
            clientId,
            opportunityId: opportunity.id,
            productId,
            unitType: "slabs",
            requiredCount: entries.length,
            allocatedCount: entries.length,
            status: "COMPLETE",
          },
          transaction
        );

        await opportunityRepository.createAllocations(
          entries.map((e) => ({
            clientId,
            opportunityId: opportunity.id,
            requirementProductId: requirement.id,
            inventoryProductId: e.invProd.id,
            status: "RESERVED",
          })),
          transaction
        );

        for (const e of entries) {
          const area = computeInventoryItemArea(e.invProd);
          const rate = e.unitPrice;
          const amount = Number((area > 0 ? rate * area : rate).toFixed(2));
          quotationItems.push({
            inventoryProductId: e.invProd.id,
            sellingRate: rate,
            amount,
            priceSource: "Standard",
          });
        }
      }

      // 2. Handle product quantity queries via alphanumeric auto-allocation
      for (const reqItem of requirementRequests) {
        const availableInventoryAll = await getAvailableInventoryProductsForProduct(
          reqItem.productId,
          clientId,
          undefined,
          defaultLocationId,
          undefined,
          undefined,
          transaction
        );

        const availableInventory = availableInventoryAll.filter(
          (inv: any) =>
            inv.status === INVENTORY_ITEM_STATUS.IN_INVENTORY &&
            !usedInventoryIds.has(Number(inv.id))
        );

        const autoSelection = selectSlabsForRequirement({
          sortedAvailableInventory: availableInventory as any[],
          unitType: "slabs",
          requiredCount: Number(reqItem.requiredCount),
          autoAllocate: true,
        });

        const selected = autoSelection.selectedInventory as any[];
        const reqStatus =
          selected.length >= Number(reqItem.requiredCount)
            ? "COMPLETE"
            : selected.length > 0
              ? "PARTIAL"
              : "PENDING";

        const requirement: any = await opportunityRepository.createRequirementProduct(
          {
            clientId,
            opportunityId: opportunity.id,
            productId: reqItem.productId,
            unitType: "slabs",
            requiredCount: reqItem.requiredCount,
            allocatedCount: selected.length,
            status: reqStatus,
          },
          transaction
        );

        if (selected.length > 0) {
          await opportunityRepository.createAllocations(
            selected.map((inv) => ({
              clientId,
              opportunityId: opportunity.id,
              requirementProductId: requirement.id,
              inventoryProductId: inv.id,
              status: "RESERVED",
            })),
            transaction
          );

          for (const inv of selected) {
            usedInventoryIds.add(Number(inv.id));
            const area = computeInventoryItemArea(inv);
            const rate = Number(reqItem.unitPrice) || 0;
            const amount = Number((area > 0 ? rate * area : rate).toFixed(2));
            quotationItems.push({
              inventoryProductId: inv.id,
              sellingRate: rate,
              amount,
              priceSource: "Standard",
            });
          }
        }
      }

      if (quotationItems.length === 0) {
        throw new AppError(
          "No available in-inventory products found to create a quotation. Please check inventory availability.",
          400
        );
      }

      const subtotal = Number(
        quotationItems.reduce((sum, item) => sum + (Number(item.amount) || 0), 0).toFixed(2)
      );

      const quotation = await quotationRepository.createQuotation(
        {
          clientId,
          opportunityId: opportunity.id,
          quoteNumber: `QUO-OPP-${opportunity.id}-V1`,
          version: 1,
          status: "DRAFT",
          subtotal,
          taxAmount: 0,
          grandTotal: subtotal,
          notes,
          validityDays: payload.validityDays ?? null,
        },
        quotationItems,
        transaction
      );

      await opportunityRepository.updateOpportunity(
        opportunity.id,
        clientId,
        { status: "QUOTATION" },
        transaction
      );

      await guestSelectionRepository.updateGuestSelectionStatus(
        id,
        clientId,
        "converted",
        transaction
      );

      return { opportunity, quotation };
    }
  );
};
