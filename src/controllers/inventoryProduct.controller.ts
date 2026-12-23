import { Response } from "express";
import { AppError } from "../helper/appError";
import catchAsync from "../helper/asyncCatch";
import { SuccessResponse } from "../helper/response";
import { AuthRequest } from "../middleware/authMiddleware";
import * as inventoryProductService from "../services/inventoryProduct.service";
import { bulkUploadInventoryProducts as bulkUploadInventoryProductsService } from "../services/inventoryProductBulkUpload.service";
import { parseInventoryStatusVisibility } from "../utils/inventoryStatusFilter.util";

export const getInventoryProductsBySIPLCombinedNumber = catchAsync(async (req: AuthRequest, res: Response) => {
    const { siplId, bundle, block, productId, binId } = req.query;
    const statusVisibility = parseInventoryStatusVisibility(req.query);
    const prodId = productId && !isNaN(Number(productId)) ? Number(productId) : undefined;

    // Count how many filters are provided
    const filtersProvided = [siplId, bundle, block, binId].filter(Boolean).length;

    // Check if more than one filter is provided - only one should be used at a time
    if (filtersProvided > 1) {
        return res.status(400).json({ error: "Only one filter can be used at a time. Use either siplId OR lot OR block OR binId, not multiple." });
    }

    // Check if at least one filter is provided
    if (filtersProvided === 0) {
        return res.status(400).json({ error: "Either siplId, lot, block, or binId filter is required" });
    }

    let data;

    if (bundle) {
        // Get inventory products by lot filter only
        data = await inventoryProductService.getInventoryProductsBySlabField(req, "lot", bundle as string, statusVisibility, prodId);
    } else if (block) {
        // Get inventory products by block filter only
        data = await inventoryProductService.getInventoryProductsBySlabField(req, "block", block as string, statusVisibility, prodId);
    } else if (binId) {
        // Get inventory products by binId filter only
        data = await inventoryProductService.getInventoryProductsByBinId(req, Number(binId), statusVisibility, prodId);
    } else {
        // Get inventory products by SIPL combined number only
        data = await inventoryProductService.getInventoryProductsBySIPLCombinedNumber(req, Number(siplId), statusVisibility, prodId);
    }

    if (!data.length) {
        return SuccessResponse(res, 200, "No inventory products found", []);
    }

    SuccessResponse(res, 200, "Inventory products fetched successfully", data);
});

export const updateInventoryProductsSellingPrice = catchAsync(async (req: AuthRequest, res: Response) => {
    const { ids, sellingPrice } = req.body;

    if (!ids || !Array.isArray(ids) || ids.length === 0) {
        return res.status(400).json({ error: "IDs array is required and must not be empty" });
    }

    if (sellingPrice === undefined || sellingPrice === null) {
        return res.status(400).json({ error: "Selling price is required" });
    }

    if (typeof sellingPrice !== 'number' || sellingPrice < 0) {
        return res.status(400).json({ error: "Selling price must be a positive number" });
    }

    // Update selling price of inventory products
    const result = await inventoryProductService.updateInventoryProductsSellingPrice(ids, sellingPrice);

    if (result[0] === 0) {
        return res.status(404).json({ error: "No inventory products found with the provided IDs" });
    }

    SuccessResponse(res, 200, `Successfully updated selling price for ${result[0]} inventory product(s)`, {
        updatedCount: result[0],
        ids: ids,
        newSellingPrice: sellingPrice
    });
});

export const getAllocatedInventoryProductsAccordingToCustomer = catchAsync(async (req: AuthRequest, res: Response) => {
    const { customerId } = req.query;

    if (!customerId) {
        return res.status(400).json({ error: "customerId is required" });
    }

    const data = await inventoryProductService.getAllocatedInventoryProductsAccordingToCustomer(Number(customerId));

    return SuccessResponse(res, 200, "Allocated inventory products fetched successfully", data);
});

export const getAllocatedInventoryProductDetails = catchAsync(async (req: AuthRequest, res: Response) => {
    const { id } = req.params;

    if (!Number(id)) {
        throw new AppError('inventoryProductId is required', 400);
    }

    const data = await inventoryProductService.getAllocatedInventoryProductDetails(Number(id));

    return SuccessResponse(res, 200, "Allocated inventory products with sales order and customer fetched successfully", data);
});

export const getInventoryProducts = catchAsync(async (req: AuthRequest, res: Response) => {
    const filter = req.query as Record<string, string>;

    const requestedLocationId = filter.locationId ? Number(filter.locationId) : undefined;
    const locationId =
        req.user?.locationScope === "company" && requestedLocationId
            ? requestedLocationId
            : req.user?.defaultLocationId;

    const data = await inventoryProductService.getInventoryProducts(filter, Number(locationId));

    return SuccessResponse(res, 200, "Inventory products fetched successfully", data);
});

export const getInventoryProductsPaginated = catchAsync(async (req: AuthRequest, res: Response) => {
    const { page = 1, limit = 10, ...filter } = req.query;

    const locationId = req.user?.defaultLocationId;
    const offset = (Number(page) - 1) * Number(limit);

    const result = await inventoryProductService.getInventoryProductsPaginated(
        filter,
        Number(locationId),
        Number(limit),
        offset
    );

    return SuccessResponse(res, 200, "Inventory products fetched successfully", result.data, {
        total: result.total,
        page: Number(page),
        limit: Number(limit),
    });
});


export const assignbinInventoryProducts = catchAsync(async (req: AuthRequest, res: Response) => {

    const inventoryProduct = req.body;

    const affectedRows = await inventoryProductService.assignbinInventoryProducts(inventoryProduct);
    console.log(affectedRows);

    if (affectedRows === 0) {
        throw new AppError("No Inventory Products were updated. Check if IDs exist.", 404);
    }

    return SuccessResponse(res, 200, `${affectedRows} Inventory Products updated successfully.`, affectedRows);
}
);


export const updateInventoryProductCartStatus = catchAsync(async (req: AuthRequest, res: Response) => {
    const { inventoryProductId } = req.params;
    const { isInCart } = req.body;

    if (typeof isInCart !== "boolean") {
        return res.status(400).json({ error: "`isInCart` must be true or false" });
    }

    const result = await inventoryProductService.updateInventoryProductCartStatus(Number(inventoryProductId), isInCart);

    return SuccessResponse(res, 200, "Inventory Product Cart status Updated successfully", result);
});



export const getInventoryProductsWithEmptyBin = catchAsync(async (req: AuthRequest, res: Response) => {
    const { productId } = req.query;

    const data = await inventoryProductService.getInventoryProductsWithEmptyBin(
        productId ? Number(productId) : undefined
    );

    return SuccessResponse(res, 200, "Inventory products with empty bin fetched successfully", data);
});

export const getInventoryProductByQrCode = catchAsync(async (req: AuthRequest, res: Response) => {
    const { qrCode } = req.params;

    if (!qrCode) {
        throw new AppError("QR code is required", 400);
    }

    const data = await inventoryProductService.getInventoryProductByQrCode(qrCode);

    return SuccessResponse(res, 200, "Inventory product details fetched successfully", data);
});


export const bulkUploadInventoryProducts = catchAsync(async (req: AuthRequest, res: Response) => {
    if (!req.file) {
        throw new AppError("No file uploaded.", 400);
    }

    const userId = req.user?.id;
    const clientId = req.user?.clientId;
    const accountId = req.user?.accountId;

    if (!userId || !clientId || !accountId) {
        throw new AppError("User not authenticated or client ID missing.", 401);
    }

    const result = await bulkUploadInventoryProductsService(req.file.buffer, Number(userId), Number(clientId), Number(accountId));

    return SuccessResponse(res, 200, "Inventory products uploaded successfully.", result);
});

export const addInventoryProductImage = catchAsync(async (req: AuthRequest, res: Response) => {
    const { id } = req.params;
    const { s3FileId } = req.body;

    if (!s3FileId) {
        throw new AppError("s3FileId is required", 400);
    }

    const result = await inventoryProductService.addInventoryProductImage(Number(id), Number(s3FileId));

    return SuccessResponse(res, 200, "Image added successfully", result);
});

export const deleteInventoryProductImage = catchAsync(async (req: AuthRequest, res: Response) => {
    const { imageId } = req.params;

    const result = await inventoryProductService.deleteInventoryProductImage(Number(imageId));

    return SuccessResponse(res, 200, "Image deleted successfully", result);
});

export const getInventoryProductImages = catchAsync(async (req: AuthRequest, res: Response) => {
    const { id } = req.params;

    const result = await inventoryProductService.getInventoryProductImages(Number(id));

    return SuccessResponse(res, 200, "Images fetched successfully", result);
});

export const setPrimaryImage = catchAsync(async (req: AuthRequest, res: Response) => {
    const { id, imageId } = req.params;

    const result = await inventoryProductService.setPrimaryInventoryProductImage(Number(id), Number(imageId));

    return SuccessResponse(res, 200, "Primary image updated successfully", result);
});
