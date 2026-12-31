import { Request, Response } from "express";
import catchAsync from "../helper/asyncCatch";
import * as siplService from "../services/sipl.service";
import * as siplFileService from "../services/siplFile.service";
import * as poService from "../services/purchaseOrder.service";
import * as siplProductService from "../services/siplProduct.service";
import { SuccessResponse } from "../helper/response";
import { AppError } from "../helper/appError";
import { AuthRequest } from "../middleware/authMiddleware";
import { sequelize } from "../config/database";
import { withAuditEvent } from "../utils/auditContext";
import { AUDIT_EVENTS } from "../constants/auditEvents";

// Controller to submit or update receiving info (receiving dimensions & optional bin) for an SIPL before inventory is received.
export const submitReceivingInfoController = catchAsync(async (req: AuthRequest, res: Response) => {
  const { id } = req.params;

  if (!id || isNaN(Number(id))) {
    throw new AppError("Valid SIPL ID is required.", 400);
  }

  const result = await siplService.submitSiplReceivingInfo(Number(id), req.body, req.user?.id);

  SuccessResponse(res, 200, "Receiving info submitted successfully.", result);
});

// Controller to handle receiving inventory (updating slabs to IN_INVENTORY).
export const receiveInventoryController = catchAsync(async (req: AuthRequest, res: Response) => {
  const { id } = req.params; // Get SIPL ID from request parameters

  const clientId = req.user?.clientId; // Get client ID from request
  const locationId = req.user?.defaultLocationId;
  const receivedDate = req.body.receivedDate;

  if (!receivedDate) {
    throw new AppError("Received date is required.", 400);
  }

  if (!id) {
    throw new AppError("SIPL ID is required.", 400);
  }

  const updatedCount = await siplService.receiveInventory(Number(id), receivedDate, clientId!, Number(locationId));

  if (updatedCount === 0) {
    throw new AppError("No slabs found or already in inventory.", 404);
  }

  SuccessResponse(res, 200, `Successfully updated ${updatedCount} slabs to IN_INVENTORY.`, updatedCount);
});

// Create SIPL
export const createSIPLController = catchAsync(async (req: AuthRequest, res: Response) => {
  const userId = req.user?.id;
  const clientId = req.user?.clientId;
  const locationId = req.user?.defaultLocationId;

  const data = {
    ...req.body,
    clientId: clientId,
    createdBy: userId,
    updatedBy: userId,
  };

  const sipl = await siplService.createSIPLService(data, Number(locationId));
  res.status(201).json({ success: true, data: sipl });
});

export const addContainer = catchAsync(async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  const clientId = req.user?.clientId;

  if (!clientId) {
    throw new AppError("Client ID is required.", 400);
  }

  const container = await siplService.addContainer(req.body, Number(id), clientId);
  SuccessResponse(res, 201, "Container added successfully", container);
});

// Get all barcode
export const getAllBarcode = catchAsync(async (req: Request, res: Response) => {
  const { siplId } = req.params;

  const container = await siplService.getAllBarcode(Number(siplId));
  SuccessResponse(res, 201, "Barcode fetched successfully", container);
});

// Get all QR codes
export const getAllQrCodes = catchAsync(async (req: Request, res: Response) => {
  const { siplId } = req.params;

  const qrCodes = await siplService.getAllQrCodes(Number(siplId));
  SuccessResponse(res, 201, "QR codes fetched successfully", qrCodes);
});

/**
 * create Direct SIPL meaning (first create PO)
 * 1. create PO
 * 2. create SIPL with PO data
 */
export const createDirectSIPLController = catchAsync(async (req: AuthRequest, res: Response) => {
  const {
    poDate,
    locationId,
    shipmentLocationId,
    supplierId,
    userId,
    products,
    freightDetail,
    container,
    description,
    supplierNotes,
    clientInvoiceDate,
    supplierInvoiceNumber,
    supplierInvoiceDate,
    etaDate,
    expiryDate,
    dueDate,
    shipDate,
    paymentTermId
  } = req.body;
  const { internalNote, printableNote } = req.body; // Extract notes separately

  const createdBy = req.user?.id; // Get user ID from request
  const clientId = req.user?.clientId;
  const userLocationId = req.user?.defaultLocationId;

  // There is problem in adding transaction that sipl product needs id of requestedProductId but it is not been created

  // Validate required fields
  if (
    !poDate ||
    !locationId ||
    !shipmentLocationId ||
    !supplierId ||
    !products ||
    !freightDetail ||
    !clientInvoiceDate ||
    !supplierInvoiceNumber ||
    !supplierInvoiceDate ||
    !shipDate ||
    !dueDate
  ) {
    throw new AppError(
      "Missing required fields: poDate, supplierInvoiceDate,  supplierInvoiceNumber, locationId, shipmentLocationId, supplierId, clientInvoiceDate, dueDate, shipDate",
      400
    );
  }

  const { sipl, newPO } = await withAuditEvent(AUDIT_EVENTS.SIPL_CREATE_DIRECT, async ({ transaction }) => {
    const poData = {
      poDate,
      locationId,
      shipmentLocationId,
      supplierId,
      userId,
      products,
      freightDetail,
      clientId,
      etaDate,
      container,
      expiryDate,
      paymentTermId
    };

    const notesData = { internal: internalNote, printable: printableNote };

    // Call service function
    const newPO = await poService.registerPurchaseOrder(poData, notesData, transaction);

    // Set products payload as function expect.
    newPO.requestedPurchaseProduct = newPO.requestedPurchaseProduct.map((e: any) => {
      const { id, ...plain } = e.get({ plain: true });

      return {
        ...plain,
        requestedPurchaseProductId: id,
      };
    });

    const siplData = {
      purchaseOrderId: newPO.id,
      clientId,
      products: newPO.requestedPurchaseProduct,
      freightDetail,
      description,
      supplierNotes,
      createdBy,
      container,
      clientInvoiceDate,
      supplierInvoiceNumber,
      supplierInvoiceDate,
      updatedBy: createdBy,
      locationId,
      shipmentLocationId,
      dueDate,
      shipDate,
      paymentTermId
    };

    const sipl = await siplService.createSIPLService(siplData, Number(userLocationId), transaction);

    return { sipl, newPO };
  });

  SuccessResponse(res, 201, "SIPL with PO is been created successfully", { sipl, newPO });
});

// Create slabs for SIPL
export const createSlabHandler = catchAsync(async (req: AuthRequest, res: Response) => {
  const { siplId } = req.params;
  const userId = req.user?.id;
  const clientId = req.user?.clientId

  const { siplProductId, productId } = req.body;

  if (!siplProductId) {
    throw new AppError("siplProductId is required.", 400);
  }

  const siplProduct: any = await siplProductService.findSiplProductByProductId(
    siplProductId,
    productId,
    Number(siplId)
  );

  if (!siplProduct) {
    throw new AppError(
      `Either SIPL product '${siplProductId}' does not exists, or it does not belongs to given product '${productId}' or SIPL '${siplId}'`,
      400
    );
  }



  if (!siplProduct.requestedPurchaseProduct.product.isSlabType) {

    const genericProduct = await siplService.handleCreateGenericProduct({
      ...req.body,
      siplId: Number(siplId),
      createdById: userId,
      updatedById: userId,
      clientId
    });
    return SuccessResponse(res, 201, "Generic product created successfully", genericProduct);
  }

  const slabs = await siplService.handleCreateSlabs({
    ...req.body,
    siplId: Number(siplId),
    createdBy: userId,
    updatedBy: userId,
    clientId
  });

  SuccessResponse(res, 201, "Slabs created successfully", slabs);
});

// Get new PO number
export const getNewInvoiceNumber = catchAsync(async (req: Request, res: Response) => {
  const data = await siplService.getInvoiceNumber();
  SuccessResponse(res, 200, "New invoice number fetched successfully.", data);
});

// Get SIPL by ID
export const getSIPLById = catchAsync(async (req: Request, res: Response) => {
  const { id } = req.params;

  const sipl = await siplService.getSIPLById(Number(id));

  SuccessResponse(res, 200, "SIPL fetched successfully", sipl);
});

// Get all SIPLs
export const getAllSIPLs = catchAsync(async (req: AuthRequest, res: Response) => {
  const { page = 1, limit = 10, supplierId, inventoryReceived, receivingInfoSubmitted, requiresInspection, search } = req.query;

  const clientId = req.user?.clientId

  const sipls = await siplService.getAllSIPLs(
    Number(page),
    Number(limit),
    Number(clientId),
    supplierId ? Number(supplierId) : undefined,
    inventoryReceived !== undefined ? inventoryReceived === "true" : undefined,
    search ? String(search) : undefined,
    receivingInfoSubmitted !== undefined ? receivingInfoSubmitted === "true" : undefined,
    requiresInspection !== undefined ? requiresInspection === "true" : undefined
  );
  SuccessResponse(res, 200, "SIPLs fetched successfully", sipls.data, {
    page: sipls.page,
    limit: sipls.limit,
    total: sipls.total
  });
});

// Get all SIPLs
export const getReceiveInventoryData = catchAsync(async (req: Request, res: Response) => {
  const { id } = req.params;

  const sipls = await siplService.getSiplCalculations(Number(id));

  SuccessResponse(res, 200, "Inventory data fetched successfully", sipls);
});

// Get new combined slab number
export const getNewCombinedSlabNumberController = catchAsync(async (req: Request, res: Response) => {
  const { siplId } = req.params;

  if (!siplId) {
    throw new AppError("SIPL ID is required.", 400);
  }

  const newCombinedSlabNumber = await siplService.getNewCombinedSlabNumberService(Number(siplId));

  SuccessResponse(res, 200, "New combined slab number fetched successfully.", newCombinedSlabNumber);
});

// Get SIPL by Slab ID
export const getSIPLBySlabIdSimple = catchAsync(async (req: Request, res: Response) => {
  const { id } = req.params;

  if (!id) {
    throw new AppError("SIPL ID is required.", 400);
  }

  const sipl = await siplService.getSIPLByIdSimple(Number(id));

  SuccessResponse(res, 200, "SIPL fetched successfully", sipl);
});

// Get all overdue SIPLs of a vendor
export const getOverdueSIPLsByVendorController = catchAsync(async (req: AuthRequest, res: Response) => {
  const { vendorId } = req.params;
  const { page = 1, limit = 10 } = req.query;
  const clientId = req.user?.clientId;

  if (!vendorId) {
    throw new AppError("Vendor ID is required.", 400);
  }

  const sipls = await siplService.getOverdueSIPLsByVendor(Number(vendorId), Number(clientId), Number(page), Number(limit));

  SuccessResponse(res, 200, "Overdue SIPLs fetched successfully", sipls.data, {
    total: sipls.total,
    page: sipls.page,
    limit: sipls.limit,
  });
});

// Get all containers of a SIPL
export const getSIPLContainers = catchAsync(async (req: Request, res: Response) => {
  const { id } = req.params;

  if (!id) {
    throw new AppError("SIPL ID is required.", 400);
  }

  const containers = await siplService.getSIPLContainers(Number(id));

  SuccessResponse(res, 200, "Containers fetched successfully", containers);
});

// Cancel SIPL
export const cancelSIPLController = catchAsync(async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  const clientId = req.user?.clientId;
  const locationId = req.user?.defaultLocationId;

  if (!id) {
    throw new AppError("SIPL ID is required.", 400);
  }

  if (!clientId || !locationId) {
    throw new AppError("Client ID and Location ID are required.", 400);
  }

  const result = await siplService.cancelSIPLService(Number(id), Number(locationId), Number(clientId));
  SuccessResponse(res, 200, result.message, result);
});

// Get all files attached to a SIPL
export const getSiplFilesController = catchAsync(async (req: AuthRequest, res: Response) => {
  const { siplId } = req.params;
  if (!siplId || isNaN(Number(siplId))) {
    throw new AppError("Valid SIPL ID is required.", 400);
  }
  const files = await siplFileService.getSiplFilesWithDetails(Number(siplId));
  SuccessResponse(res, 200, "SIPL files fetched successfully", files);
});

// Attach one or more uploaded S3 files to a SIPL
export const attachSiplFilesController = catchAsync(async (req: AuthRequest, res: Response) => {
  const { siplId } = req.params;
  const user = req.user!;
  if (!siplId || isNaN(Number(siplId))) {
    throw new AppError("Valid SIPL ID is required.", 400);
  }

  const files = await siplFileService.attachSiplFiles(Number(siplId), req.body, {
    clientId: Number(user.clientId),
    accountId: Number(user.accountId),
  });
  SuccessResponse(res, 201, "SIPL document(s) uploaded successfully", files);
});

// Delete a file attached to a SIPL
export const deleteSiplFileController = catchAsync(async (req: AuthRequest, res: Response) => {
  const { siplId, fileId } = req.params;
  if (!siplId || isNaN(Number(siplId)) || !fileId || isNaN(Number(fileId))) {
    throw new AppError("Valid SIPL ID and File ID are required.", 400);
  }

  const result = await siplFileService.deleteSiplFile(Number(siplId), Number(fileId));
  SuccessResponse(res, 200, "SIPL document deleted successfully", result);
}); 