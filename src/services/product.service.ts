import { INVENTORY_ITEM_STATUS, PRODUCT_KIND, UNITS_OF_MEASUREMENT } from "../constants";
import { COUNTRIES } from "../constants/countries";
import { AppError } from "../helper/appError";
import { sequelize } from "../config/database";
import * as productRepository from "../repositories/product.repository";
import * as slabRepository from "../repositories/slab.repository";
import * as inventoryProductRepository from "../repositories/inventoryProduct.repository";
import * as ledgerAccountRepository from "../repositories/ledgerAccount.repository";
import * as productSubCategoryRepository from "../repositories/productSubCategory.repository";
import { DEFAULT_LEDGER_ACCOUNT_KEYS } from "../constants/coa";
import _ from "lodash";
import * as XLSX from "xlsx";
import { productSchema } from "../validators/product.validator";
import * as models from "../models";
import * as s3FileService from "./s3File.service";
import { generateSignedGetUrl } from "./s3File.service";
import { withAuditEvent } from "../utils/withAuditEvent";
import { AUDIT_EVENTS } from "../constants/auditEvents";

// Create a new product.
export const addProduct = async (productData: any, userId: number, clientId: number) => {
  return await withAuditEvent(AUDIT_EVENTS.PRODUCT_CREATE, async ({ transaction }) => {
    if (!productData.subCategoryId) {
      throw new AppError("Subcategory (subCategoryId) is required", 400);
    }

    const subCategory: any = await productSubCategoryRepository.getProductSubCategoryById(
      Number(productData.subCategoryId),
      clientId,
      transaction
    );

    if (!subCategory) {
      throw new AppError("Invalid subcategory for this client", 400);
    }

    const isSlabType = Boolean(subCategory.getDataValue("isSlabType"));

    // Get ledger account for finished goods.
    const ledgerAccountForFinishedGoods: any = await ledgerAccountRepository.getLedgerAccountByFilter({
      key: DEFAULT_LEDGER_ACCOUNT_KEYS.FINISHED_GOODS,
      clientId,
    });

    const ledgerAccountForCogs: any = await ledgerAccountRepository.getLedgerAccountByFilter({
      key: DEFAULT_LEDGER_ACCOUNT_KEYS.COGS,
      clientId,
    });

    const incomeAccount: any = await ledgerAccountRepository.getLedgerAccountByFilter({
      key: DEFAULT_LEDGER_ACCOUNT_KEYS.GOODS_SOLD,
      clientId,
    });

    const { categoryId: _categoryId, isSlabType: _ignoredIsSlabType, ...cleanProductData } = productData;

    // Append created by and updated by as userId; always derive isSlabType from subcategory
    return await productRepository.createProduct({
      ...cleanProductData,
      subCategoryId: Number(productData.subCategoryId),
      isSlabType,
      createdBy: userId,
      updatedBy: userId,
      inventoryLinkAccountId: ledgerAccountForFinishedGoods.id,
      incomeAccountId: incomeAccount.id,
      costOfGoodsAccountId: ledgerAccountForCogs.id,
    }, transaction);
  });
};

// Fetch all products with minimal data
export const fetchAllProducts = async (
  page: number,
  limit: number,
  search?: string,
  filter?: any
) => {
  const result = await productRepository.getAllProductsMinimal(page, limit, search, filter);

  result.products = await Promise.all(
    result.products.map(async (product: any) => {
      const plainProduct = typeof product.get === "function" ? product.get({ plain: true }) : product;

      if (plainProduct.images && plainProduct.images.length > 0) {
        const primaryImg = plainProduct.images[0];
        if (primaryImg.s3File?.s3Bucket && primaryImg.s3File?.s3Key) {
          primaryImg.s3File.url = await generateSignedGetUrl(primaryImg.s3File.s3Bucket, primaryImg.s3File.s3Key);
        }
        plainProduct.primaryImage = primaryImg;
      } else {
        plainProduct.primaryImage = null;
      }
      delete plainProduct.images;

      return plainProduct;
    })
  );

  return result;
};

// Fetch all products
export const fetchAllProductsWithCompactData = async (
  page: number,
  limit: number,
  search?: string,
  filter?: any,
  onlyWithSlabs?: boolean
) => {
  const products = await productRepository.getAllProductsWithCompactData(page, limit, search, filter, onlyWithSlabs);

  products.products = await Promise.all(
    products.products.map(async (product: any) => {
      product = product.get({ plain: true });

      const totalAvailableQuantity = (
        _.sumBy(product?.inventoryProducts, (item: any) => item.status == INVENTORY_ITEM_STATUS.IN_INVENTORY && !item.hold ? item.slab?.receivingLength * item.slab?.receivingWidth : 0)
        / 144
      ).toFixed(2);

      const totalAvailableUnits = product?.inventoryProducts?.filter((item: any) => item.status == INVENTORY_ITEM_STATUS.IN_INVENTORY && !item.hold).length;

      if (product.images && product.images.length > 0) {
        const primaryImg = product.images[0];
        if (primaryImg.s3File?.s3Bucket && primaryImg.s3File?.s3Key) {
          primaryImg.s3File.url = await generateSignedGetUrl(primaryImg.s3File.s3Bucket, primaryImg.s3File.s3Key);
        }
        product.primaryImage = primaryImg;
      } else {
        product.primaryImage = null;
      }
      delete product.images;

      return {
        ...product,
        totalAvailableQuantity,
        totalAvailableUnits,
      };
    })
  );

  return products;
};

// Fetch all products
export const fetchProductsDataByTabs = async (tab: string, productId: number) => {
  let data: any[] = [];

  if (tab.toLowerCase() === "inventory") {
    data = await slabRepository.getAllSlabs({ productId });
  }

  return data;
};

// Update product details
export const modifyProduct = async (productId: number, updateData: any, userId: number, clientId: number) => {
  return await withAuditEvent(AUDIT_EVENTS.PRODUCT_UPDATE, async ({ transaction }) => {
    const { categoryId: _categoryId, isSlabType: _ignoredIsSlabType, ...cleanUpdateData } = updateData;

    if (cleanUpdateData.subCategoryId !== undefined && cleanUpdateData.subCategoryId !== null) {
      const subCategory: any = await productSubCategoryRepository.getProductSubCategoryById(
        Number(cleanUpdateData.subCategoryId),
        clientId,
        transaction
      );

      if (!subCategory) {
        throw new AppError("Invalid subcategory for this client", 400);
      }

      cleanUpdateData.subCategoryId = Number(cleanUpdateData.subCategoryId);
      cleanUpdateData.isSlabType = Boolean(subCategory.getDataValue("isSlabType"));
    }

    const updatedProduct = await productRepository.updateProduct(productId, cleanUpdateData, userId, transaction);
    if (!updatedProduct) throw new AppError("Product not found or update failed", 400);
    return updatedProduct;
  });
};

// Get product by id
export const fetchProductById = async (id: number) => {
  let product: any = await productRepository.getProductById(id);

  if (!product) {
    throw new AppError("Product not found", 404);
  }

  product = product.get({ plain: true });

  product.inventoryBalance = await getInventoryBalance(id);

  // Fetch product images and sign them
  product.images = await getProductImages(id);

  return product;
};

// get inventory balance.
export const getInventoryBalance = async (productId: number) => {
  const inStock = await slabRepository.getInStockSlabsData(productId);
  const allocated = await slabRepository.getAllocatedSlabsData(productId);
  const hold = await slabRepository.getHoldSlabsData(productId);
  const available = await slabRepository.getAvailableSlabsData(productId);

  return {
    inStock,
    allocated,
    hold,
    available,
  };
};

export const productLandedCosts = async (productId: number) => {
  const averageLandedCost = await inventoryProductRepository.getAverageLandedCost(productId);
  const lastLandedCost = await inventoryProductRepository.getLastLandedCost(productId);
  return { ...averageLandedCost, lastLandedCost: lastLandedCost?.dataValues.landedUnitCost };
};

export const fetchProductsWithEmptyBinInventory = async (page: number, limit: number) => {
  return await productRepository.getProductsWithEmptyBinInventory(page, limit);
};

export const addProductImage = async (productId: number, s3FileId: number) => {
  return await withAuditEvent(AUDIT_EVENTS.PRODUCT_IMAGE_ADD, async ({ transaction }) => {
    const product = await productRepository.getProductByIdSimple(productId, transaction);
    if (!product) {
      throw new AppError("Product not found", 404);
    }

    const count = await productRepository.getProductImageCount(productId, transaction);
    const isPrimary = count === 0;

    const image = await productRepository.createProductImage(productId, s3FileId, isPrimary, transaction);
    return image;
  });
};

export const deleteProductImage = async (imageId: number) => {
  return await withAuditEvent(AUDIT_EVENTS.PRODUCT_IMAGE_DELETE, async ({ transaction }) => {
    const imageLink = await productRepository.findProductImageById(imageId, transaction);

    if (!imageLink) {
      throw new AppError("Image not found", 404);
    }

    const s3FileId = (imageLink as any).s3FileId;
    const wasPrimary = (imageLink as any).isPrimary;
    const productId = (imageLink as any).productId;

    await productRepository.deleteProductImage(imageId, transaction);

    if (wasPrimary) {
      const nextImage = await productRepository.getAnotherProductImage(productId, imageId, transaction);
      if (nextImage) {
        await productRepository.setProductImagePrimary((nextImage as any).id, transaction);
      }
    }

    if (s3FileId) {
      await s3FileService.deleteS3File(s3FileId, transaction);
    }

    return { message: "Image deleted successfully" };
  });
};

export const getProductImages = async (productId: number) => {
  const images = await productRepository.getProductImagesByProductId(productId);

  const plainImages = images.map((img) => img.get({ plain: true }));

  await Promise.all(
    plainImages.map(async (img: any) => {
      if (img.s3File?.s3Bucket && img.s3File?.s3Key) {
        img.s3File.url = await generateSignedGetUrl(img.s3File.s3Bucket, img.s3File.s3Key);
      }
    })
  );

  return plainImages;
};

export const setPrimaryProductImage = async (productId: number, imageId: number) => {
  return await withAuditEvent(AUDIT_EVENTS.PRODUCT_IMAGE_SET_PRIMARY, async ({ transaction }) => {
    const image = await productRepository.findProductImageById(imageId, transaction);
    if (!image || (image as any).productId !== productId) {
      throw new AppError("Image not found for this product", 404);
    }
    await productRepository.clearProductPrimaryImages(productId, transaction);
    await productRepository.setProductImagePrimary(imageId, transaction);
    return { message: "Primary image set successfully" };
  });
};

export const fetchProductInventorySummary = async (
  productId: number,
  clientId: number,
  locationId?: number
) => {
  const summary = await productRepository.getProductInventorySummary(productId, clientId, locationId);
  if (!summary) {
    throw new AppError("Product not found", 404);
  }
  return summary;
};



