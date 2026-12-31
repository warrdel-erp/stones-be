import DeliveryAddress from "./DeliveryAddress.model";
import DeliveryItem from "./DeliveryItem.model";
import Bill from "./bill.model";
import BillItem from "./billItem.model";
import Bin from "./bin.model";
import Area from "./area.model";
import Client from "./client.model";
import Company from "./company.model";
import Container from "./container.model";
import Customer from "./customer.model";
import CustomerAddress from "./customerAddress.model";
import FreightDetail from "./freightDetail";
import InventoryProduct from "./inventoryProduct.model";
import LedgerAccount from "./ledgerAccount.model";
import PackagingList from "./packagingList.model";
import Location from "./location.model";
import Notes from "./note.model";
import LoadingOrder from "./loadingOrder.model";
import PackagingListProduct from "./packagingListProduct.model";
import Payment from "./payment.model";
import PaymentBill from "./paymentBills.model";
import Product from "./product.model";
import ProductSubCategory from "./productSubCategory";
import PurchaseOrder from "./purchaseOrder.model";
import RequestedPurchaseProduct from "./requestedPurchaseProduct";
import SalesOrder from "./salesOrder.model";
import SalesOrderProduct from "./salesOrderProduct.model";
import SIPL from "./sipl.model";
import SIPLProduct from "./siplProduct.model";
import Slab from "./slab.model";
import SlabRemeasurement from "./slabRemeasurement.model";
import JournalEntry from "./journalEntry.model";
import User from "./user.model";
import Vendor from "./vendor.model";
import Warehouse from "./warehouse.model";
import SalesOrderInvoice from "./salesOrderInvoice.model";
import Truck from "./truck.model";
import Account from "./Account.model";
import CartItem from "./cartItem.model";
import { CUSTOMER_ADDRESS_TYPES, JOURNAL_ENTRY_SUB_REFERENCE_TYPES, LEDGER_ACCOUNT_REFERENCE_TYPES, PAYMENT_BILL_REFERENCE_TYPES } from "../constants/tableTypes";
import ProductGroup from "./productGroup.model";
import ProductBaseColor from "./productBaseColor.model";
import ProductFinish from "./productFinish.model";
import AdvancedDeposit from "./advancedDeposit.model";
import AdvancedDepositSettlement from "./advancedDepositSettlement.model";
import Return from "./return.model";
import ReturnProduct from "./returnProduct.model";
import Delivery from "./Delivery.model";

import ServiceCategory from "./serviceCategory.model";
import Service from "./service.model";
import TradeService, { TRADE_SERVICE_REFERENCE_TYPES } from "./tradeService.model";
import SalesOrderInvoiceService from "./salesOrderInvoiceService.model";
import GenericProduct from "./genericProduct.model";
import CreditDebitNote from "./creditDebitNote.model";
import CreditDebitNoteSettlement from "./creditDebitNoteSettlement.model";
import SoProductSwapHistory from "./soProductSwapHistory.model";
import InventoryProductHold from "./inventoryProductHold.model";
import Hold from "./hold.model";
import HoldExpiryLog from "./holdExpiryLog.model";
import SelectionSheet from "./selectionSheet.model";
import ModelSequence from "./modelSequence.model";
import DocumentNumberingConfig from "./documentNumberingConfig.model";
import SelectionSheetItem from "./selectionSheetItem.model";
import GuestSelection from "./guestSelection.model";
import GuestSelectionItem from "./guestSelectionItem.model";
import TempAiExtractedSiplItem from "./tempAiExtractedSiplItem.model";
import AccountPermission from "./AccountPermission.model";
import Role from "./role.model";
import RolePermission from "./rolePermission.model";
import TermsCondition from "./termsCondition.model";
import VendorContact from "./vendorContact.model";
import WiringInstruction from "./wiringInstruction.model";
import CustomerExternalAgedInvoice from "./customerExternalAgedInvoice.model";
import CustomerExternalInvoice from "./customerExternalInvoice.model";
import InventoryProductMetaData from "./inventoryProductMetaData.model";
import S3File from "./s3File.model";
import SiplFile from "./siplFile.model";
import InventoryProductImage from "./inventoryProductImage.model";
import ProductImage from "./productImage.model";
import Activity from "./activity.model";
import Opportunity from "./opportunity.model";
import OpportunityRequirementProduct from "./opportunityRequirementProduct.model";
import OpportunityInventoryProduct from "./opportunityInventoryProduct.model";
import OpportunityQuotation from "./opportunityQuotation.model";
import OpportunityQuotationInventoryProduct from "./opportunityQuotationInventoryProduct.model";
import SalesOrderRequirementLine from "./salesOrderRequirementLine.model";
import Event from "./event.model";
import EventLog from "./eventLog.model";
import PasswordResetToken from "./passwordResetToken.model";
import StockTransfer from "./stockTransfer.model";
import StockTransferItem from "./stockTransferItem.model";
import UserReadStatus from "./userReadStatus.model";

// Event & EventLog associations
Event.hasMany(EventLog, { foreignKey: "eventId", as: "logs" });
EventLog.belongsTo(Event, { foreignKey: "eventId", as: "event" });
Event.belongsTo(User, { foreignKey: "userId", as: "user" });
User.hasMany(Event, { foreignKey: "userId", as: "events" });
Event.belongsTo(Client, { foreignKey: "clientId", as: "client" });
Client.hasMany(Event, { foreignKey: "clientId", as: "events" });

// PasswordResetToken associations
Account.hasMany(PasswordResetToken, { foreignKey: "accountId", as: "passwordResetTokens" });
PasswordResetToken.belongsTo(Account, { foreignKey: "accountId", as: "account" });
User.hasMany(PasswordResetToken, { foreignKey: "userId", as: "passwordResetTokens" });
PasswordResetToken.belongsTo(User, { foreignKey: "userId", as: "user" });
Client.hasMany(PasswordResetToken, { foreignKey: "clientId", as: "passwordResetTokens" });
PasswordResetToken.belongsTo(Client, { foreignKey: "clientId", as: "client" });

// Opportunity associations
Opportunity.belongsTo(Client, { foreignKey: "clientId", as: "client" });
Opportunity.belongsTo(Customer, { foreignKey: "customerId", as: "customer" });
Opportunity.belongsTo(Account, { foreignKey: "createdById", as: "createdBy" });
Opportunity.belongsTo(Account, { foreignKey: "salespersonId", as: "salesperson" });
Opportunity.belongsTo(Account, { foreignKey: "assignedToId", as: "assignedToUser" });

Opportunity.hasMany(OpportunityRequirementProduct, { foreignKey: "opportunityId", as: "requirementProducts" });
OpportunityRequirementProduct.belongsTo(Opportunity, { foreignKey: "opportunityId", as: "opportunity" });
OpportunityRequirementProduct.belongsTo(Product, { foreignKey: "productId", as: "product" });
OpportunityRequirementProduct.hasMany(OpportunityInventoryProduct, { foreignKey: "requirementProductId", as: "inventoryAllocations" });

OpportunityInventoryProduct.belongsTo(OpportunityRequirementProduct, { foreignKey: "requirementProductId", as: "requirementProduct" });
OpportunityInventoryProduct.belongsTo(InventoryProduct, { foreignKey: "inventoryProductId", as: "inventoryProduct" });

// Opportunity Quotation associations (OpportunityQuotation -> OpportunityQuotationInventoryProduct -> InventoryProduct)
Opportunity.hasMany(OpportunityQuotation, { foreignKey: "opportunityId", as: "quotations" });
OpportunityQuotation.belongsTo(Opportunity, { foreignKey: "opportunityId", as: "opportunity" });
OpportunityQuotation.hasMany(OpportunityQuotationInventoryProduct, { foreignKey: "quotationId", as: "quotationInventoryProducts" });
OpportunityQuotation.hasMany(SalesOrder, { foreignKey: "quotationId", as: "salesOrders" });
SalesOrder.belongsTo(OpportunityQuotation, { foreignKey: "quotationId", as: "quotation" });

OpportunityQuotationInventoryProduct.belongsTo(OpportunityQuotation, { foreignKey: "quotationId", as: "quotation" });
OpportunityQuotationInventoryProduct.belongsTo(InventoryProduct, { foreignKey: "inventoryProductId", as: "inventoryProduct" });

// Opportunity-Hold association
Opportunity.hasOne(Hold, { foreignKey: "opportunityId", as: "hold" });
Hold.belongsTo(Opportunity, { foreignKey: "opportunityId", as: "opportunity" });

// Client-User relation (one 'Client' have multiple 'Users') (one 'User' can have one 'Client')
// Client-User relation (one 'Client' have multiple 'Users') (one 'User' can have one 'Client')
Client.hasMany(User, { foreignKey: "clientId", as: "users" });
User.belongsTo(Client, { foreignKey: "clientId", as: "client" });

// User-AccountPermission relation
Account.hasMany(AccountPermission, { foreignKey: "accountId", as: "permissions" });
AccountPermission.belongsTo(Account, { foreignKey: "accountId", as: "account" });

// Role & RolePermission associations
Role.hasMany(RolePermission, { foreignKey: "roleId", as: "permissions" });
RolePermission.belongsTo(Role, { foreignKey: "roleId", as: "role" });

// User-Role association
User.belongsTo(Role, { foreignKey: "roleId", as: "userRole" });
Role.hasMany(User, { foreignKey: "roleId", as: "users" });

// Company associations
Company.belongsTo(Location, { foreignKey: "defaultLocationId", as: "defaultLocation" });
Company.belongsTo(S3File, { foreignKey: "s3FileId", as: "logo" });
Company.hasMany(User, { foreignKey: "companyId", as: "companyUsers" });

// Define associations
User.belongsTo(Account, { foreignKey: 'accountId', as: 'account' });
Account.hasOne(User, { foreignKey: 'accountId', as: 'user' });

// Define associations
Client.belongsTo(Account, { foreignKey: 'accountId', as: 'account' });
Account.hasOne(Client, { foreignKey: 'accountId', as: 'client' });

// User createdBy reference to Account
User.belongsTo(Account, { foreignKey: 'createdById', as: 'createdBy' });
Account.hasMany(User, { foreignKey: 'createdById', as: 'createdUsers' });

// CartItem reverse associations (hasMany/hasOne defined here for Account, InventoryProduct, and Client)
Account.hasMany(CartItem, { foreignKey: "accountId", as: "cartItems" });
InventoryProduct.hasOne(CartItem, { foreignKey: "inventoryProductId", as: "cartItem" });
Client.hasMany(CartItem, { foreignKey: "clientId", as: "cartItems" });

// Client-Company relation (one-to-one)
Client.hasOne(Company, { foreignKey: "clientId", as: "company" });
Company.belongsTo(Client, { foreignKey: "clientId", as: "client" });

// Client-Location relation (one 'Client' have multiple 'Location') (one 'Location' have one 'Client')
Client.hasMany(Location, { foreignKey: "clientId", as: 'locations' });
Location.belongsTo(Client, { foreignKey: "clientId", as: "client" });

// User-Location relation (one 'User' have multiple 'Location') (one 'Location' have multiple 'User')
User.belongsToMany(Location, {
  through: "user_locations",
  foreignKey: "userId",
  as: "locations",
});

Location.belongsToMany(User, {
  through: "user_locations",
  foreignKey: "locationId",
});

// PurchaseOrder-Location (one 'PurchaseOrder' have one 'location')
PurchaseOrder.belongsTo(Location, {
  as: "purchaseLocation",
  foreignKey: "locationId",
});

// PurchaseOrder-ShipmentLocation (one 'PurchaseOrder' have one 'shipmentLocation')
PurchaseOrder.belongsTo(Location, {
  as: "shipmentLocation",
  foreignKey: "shipmentLocationId",
});

// SILO-Location (one 'SIPL' have one 'location')
SIPL.belongsTo(Location, {
  as: "purchaseLocation",
  foreignKey: "locationId",
});

// SILO-ShipmentLocation (one 'SIPL' have one 'shipmentLocation')
SIPL.belongsTo(Location, {
  as: "shipmentLocation",
  foreignKey: "shipmentLocationId",
});

// (one PO have one Supplier) , (one Vendor as (Supplier) has many POs).
PurchaseOrder.belongsTo(Vendor, { foreignKey: "supplierId", as: "supplier" });
Vendor.hasMany(PurchaseOrder, { foreignKey: "supplierId", as: "purchaseOrder" });

// Ledger account belongs to one Vendor and one vendor has one ledger account.
LedgerAccount.belongsTo(Vendor, { foreignKey: "referenceId", as: "vendor", constraints: false });
Vendor.hasOne(LedgerAccount, { foreignKey: "referenceId", as: "ledgerAccount", constraints: false, scope: { referenceType: LEDGER_ACCOUNT_REFERENCE_TYPES.VENDOR } });

// Ledger account belongs to one Vendor and one vendor has one ledger account.
Customer.hasOne(LedgerAccount, { foreignKey: "referenceId", as: "ledgerAccount", constraints: false, scope: { referenceType: LEDGER_ACCOUNT_REFERENCE_TYPES.CUSTOMER } });
Customer.hasOne(LedgerAccount, { foreignKey: "referenceId", as: "advanceLedgerAccount", constraints: false, scope: { referenceType: LEDGER_ACCOUNT_REFERENCE_TYPES.CUSTOMER_ADVANCE } });

// PurchaseOrder-User (one 'User' have multiple 'PurchaseOrder') (one 'PurchaseOrder' have one 'User')
User.hasMany(PurchaseOrder, { foreignKey: "userId" });
PurchaseOrder.belongsTo(User, { foreignKey: "userId" });

// PurchaseOrder-InternalNote (A 'PurchaseOrder' has ONE 'Note' as internalNote)
PurchaseOrder.hasMany(Notes, {
  foreignKey: "referenceId",
  as: "notes",
  constraints: false,
});

Notes.belongsTo(PurchaseOrder, {
  foreignKey: "referenceId",
  as: "purchaseOrder",
  constraints: false,
});

// Vender-Notes (one vendor can have one internal note)
Vendor.hasMany(Notes, {
  foreignKey: "referenceId",
  as: "notes",
  constraints: false,
});

Notes.belongsTo(Vendor, {
  foreignKey: "referenceId",
  as: "vendor",
  constraints: false,
});

// Vender-Notes (one vendor can have one internal note)
Bill.hasMany(Notes, {
  foreignKey: "referenceId",
  constraints: false,
});

Notes.belongsTo(Bill, {
  foreignKey: "referenceId",
  constraints: false,
});

// PurchaseOrder-SIPL (one 'PurchaseOrder' have multiple 'SIPL') (one 'SIPL' have one 'PurchaseOrder')
SIPL.belongsTo(PurchaseOrder, { foreignKey: "purchaseOrderId", as: "purchaseOrder" });
PurchaseOrder.hasMany(SIPL, { foreignKey: "purchaseOrderId", as: "sipls" });

// SILO-User (SIPL have one 'User' as createdBy) (SIPL have one 'User' as updatedBy)
SIPL.belongsTo(User, { foreignKey: "createdBy" });
SIPL.belongsTo(User, { foreignKey: "updatedBy" });

// FreightDetail optionally belongs to a SIPL
FreightDetail.belongsTo(SIPL, { foreignKey: "siplId" });
SIPL.hasOne(FreightDetail, { foreignKey: "siplId", as: "freightDetail" });

// FreightDetail-PurchaseOrder ('FreightDetail' have one 'PurchaseOrder')
FreightDetail.belongsTo(PurchaseOrder, { foreignKey: "purchaseOrderId" });
PurchaseOrder.hasOne(FreightDetail, { foreignKey: "purchaseOrderId", as: "freightDetail" });

// FreightDetail-Vendor ('FreightDetail' have one 'Vendor' as freightForwarder)
FreightDetail.belongsTo(Vendor, { foreignKey: "freightForwarderId", as: "freightForwarder" });
Vendor.hasMany(FreightDetail, { foreignKey: "freightForwarderId" });

// PurchaseOrder-requestedPurchaseProduct (one 'PurchaseOrder' have multiple 'RequestedPurchaseProduct')
PurchaseOrder.hasMany(RequestedPurchaseProduct, {
  foreignKey: "purchaseOrderId",
  as: "requestedPurchaseProducts",
});

RequestedPurchaseProduct.belongsTo(PurchaseOrder, {
  foreignKey: "purchaseOrderId",
});

// Product-RequestedPurchaseProduct (RequestedPurchaseProduct belongs to one Product) ();
Product.hasMany(RequestedPurchaseProduct, { foreignKey: "productId" });
RequestedPurchaseProduct.belongsTo(Product, { foreignKey: "productId" });

// Product-ProductSubCategory (one 'Product' have one 'SubCategory') (one 'SubCategory' have multiple 'Product')
Product.belongsTo(ProductSubCategory, { foreignKey: "subCategoryId", as: "subCategory" });
ProductSubCategory.hasMany(Product, { foreignKey: "subCategoryId" });

// Product-User (One 'Product' Belongs to one User) (One User can have multiple 'Products')
Product.belongsTo(User, { foreignKey: "createdBy" });
User.hasMany(Product, { foreignKey: "createdBy" });

Product.belongsTo(User, { foreignKey: "updatedBy" });
User.hasMany(Product, { foreignKey: "updatedBy" });

// SILO-SIPLProduct (one 'SIPLProduct' can have belongs to one 'SIPL') (one 'SIPL' have multiple 'SIPLProduct')
SIPL.hasMany(SIPLProduct, { foreignKey: "siplId", as: "siplProducts" });
SIPLProduct.belongsTo(SIPL, { foreignKey: "siplId", as: "sipl" });

// Product.hasMany(SIPLProduct, { foreignKey: "productId" });
// SIPLProduct.belongsTo(Product, { foreignKey: "productId", as: "product" });

// Slab-Product (one 'Slab' belongs to one 'Product') (one 'Product' can have multiple 'Slabs')
Slab.belongsTo(Product, { foreignKey: "productId" });
Product.hasMany(Slab, { foreignKey: "productId" });

// Slab-SIPL (one 'Slab' belongs to one 'SIPL') (one 'SIPL' have multiple 'Slabs' )
Slab.belongsTo(SIPL, { foreignKey: "siplId", as: "sipl" });
SIPL.hasMany(Slab, { foreignKey: "siplId", as: "slabs" });

// Slab self-reference (parent-child relationship for broken slabs)
Slab.belongsTo(Slab, { foreignKey: "parentSlabId", as: "parentSlab" });
Slab.hasMany(Slab, { foreignKey: "parentSlabId", as: "childSlabs" });

// One Location has One Warehouse
Location.hasOne(Warehouse, { foreignKey: "locationId" });
Warehouse.belongsTo(Location, { foreignKey: "locationId", as: "location" });

// One Warehouse has Many Bins
Warehouse.hasMany(Bin, { foreignKey: "warehouseId" });
Bin.belongsTo(Warehouse, { foreignKey: "warehouseId" });

Warehouse.hasMany(Area, { foreignKey: "warehouseId", as: "areas" });
Area.belongsTo(Warehouse, { foreignKey: "warehouseId", as: "warehouse" });

Area.hasMany(Bin, { foreignKey: "areaId", as: "bins" });
Bin.belongsTo(Area, { foreignKey: "areaId", as: "area" });

// one Bin has many slabs.
// Slab.belongsTo(Bin, { foreignKey: "binId" });
// Bin.hasMany(Slab, { foreignKey: "binId" });

// one Bin has many slabs.
// GenericProduct.belongsTo(Bin, { foreignKey: "binId" });
// Bin.hasMany(GenericProduct, { foreignKey: "binId" });

// one Bin has many slabs.
// Slab.belongsTo(Location, { foreignKey: "locationId" });
// Location.hasMany(Slab, { foreignKey: "locationId" });

// (one Vendor has many Bills) (One Bill belongs to one Ven)
Vendor.hasMany(Bill, { foreignKey: "vendorId", as: "bills" });
Bill.belongsTo(Vendor, { foreignKey: "vendorId", as: "vendor" });

// Bill have reference to SIPL
SIPL.hasMany(Bill, {
  foreignKey: "referenceId",
  constraints: false,
  scope: { referenceType: "sipl" },
  as: "bills",
});

Bill.belongsTo(SIPL, {
  foreignKey: "referenceId",
  constraints: false,
  as: "sipl",
});

// user have one default location ,One location could be default for many users.
User.belongsTo(Location, { foreignKey: "defaultLocationId", as: "defaultLocation" });
Location.hasMany(User, { foreignKey: "defaultLocationId" });

// client have one default location ,One location could be default for many clients.
Client.belongsTo(Location, { foreignKey: "defaultLocationId", as: "defaultLocation" });
Location.hasMany(Client, { foreignKey: "defaultLocationId" });

// User can have multiple bills
Bill.belongsTo(User, { foreignKey: "createdBy", as: "creator" });
User.hasMany(Bill, { foreignKey: "createdBy", as: "bills" });

// User can have multiple vendors (One vendor belongs to one User)
Vendor.belongsTo(User, { foreignKey: "createdBy", as: "user" });
User.hasMany(Vendor, { foreignKey: "createdBy", as: "vendors" });

// One Bin can have multiple products.
Bin.hasMany(InventoryProduct, { foreignKey: "binId" });
InventoryProduct.belongsTo(Bin, { foreignKey: "binId" });

// One product can have multiple inventory products.
Product.hasMany(InventoryProduct, { foreignKey: "productId", as: "inventoryProducts" });
InventoryProduct.belongsTo(Product, { foreignKey: "productId", as: 'product' });

// One sipl can have multiple inventory products.
SIPL.hasMany(InventoryProduct, { foreignKey: "siplId", as: "inventoryProducts" });
InventoryProduct.belongsTo(SIPL, { foreignKey: "siplId", as: 'sipl' });

// InventoryProduct-InventoryProductMetaData relation
InventoryProduct.hasOne(InventoryProductMetaData, { foreignKey: "inventoryProductId", as: "metaData" });
InventoryProductMetaData.belongsTo(InventoryProduct, { foreignKey: "inventoryProductId", as: "inventoryProduct" });

// InventoryProduct-InventoryProductImage relation
InventoryProduct.hasMany(InventoryProductImage, { foreignKey: "inventoryProductId", as: "images" });
InventoryProductImage.belongsTo(InventoryProduct, { foreignKey: "inventoryProductId", as: "inventoryProduct" });
InventoryProductImage.belongsTo(S3File, { foreignKey: "s3FileId", as: "s3File" });

// Product-ProductImage relation
Product.hasMany(ProductImage, { foreignKey: "productId", as: "images" });
ProductImage.belongsTo(Product, { foreignKey: "productId", as: "product" });
ProductImage.belongsTo(S3File, { foreignKey: "s3FileId", as: "s3File" });

// SIPL-S3File relation (legacy single file)
SIPL.belongsTo(S3File, { foreignKey: "s3FileId", as: "s3File" });

// SIPL-SiplFile multi-file relations
SIPL.hasMany(SiplFile, { foreignKey: "siplId", as: "files" });
SiplFile.belongsTo(SIPL, { foreignKey: "siplId", as: "sipl" });
SiplFile.belongsTo(S3File, { foreignKey: "s3FileId", as: "s3File" });
SiplFile.belongsTo(Bill, { foreignKey: "billId", as: "bill" });
Bill.hasMany(SiplFile, { foreignKey: "billId", as: "files" });
SiplFile.belongsTo(Account, { foreignKey: "uploadedById", as: "uploadedBy" });
SiplFile.belongsTo(Client, { foreignKey: "clientId", as: "client" });
SiplFile.hasMany(TempAiExtractedSiplItem, { foreignKey: "siplFileId", as: "tempAiItems" });
TempAiExtractedSiplItem.belongsTo(SiplFile, { foreignKey: "siplFileId", as: "siplFile" });

// Client-InventoryProductMetaData relation
Client.hasMany(InventoryProductMetaData, { foreignKey: "clientId", as: "inventoryProductMetaData" });
InventoryProductMetaData.belongsTo(Client, { foreignKey: "clientId", as: "client" });

// One to One relation.
Slab.belongsTo(InventoryProduct, { foreignKey: "inventoryProductId", as: "inventoryProduct" });
InventoryProduct.hasOne(Slab, { foreignKey: "inventoryProductId" });

// One Ledger account have multiple transaction (one transaction belongs to one Account)
LedgerAccount.hasMany(JournalEntry, { foreignKey: "ledgerId", as: "transactions" });
JournalEntry.belongsTo(LedgerAccount, { foreignKey: "ledgerId", as: "ledgerAccount" });

LedgerAccount.belongsTo(LedgerAccount, { as: "parent", foreignKey: "parentId" });
LedgerAccount.hasMany(LedgerAccount, { as: "children", foreignKey: "parentId" });

SIPL.hasMany(JournalEntry, { foreignKey: "referenceId", as: "journalEntries", constraints: false });
JournalEntry.belongsTo(SIPL, { foreignKey: "referenceId", as: "sipl", constraints: false });

Slab.hasMany(JournalEntry, {
  foreignKey: "subReferenceId",
  constraints: false,
  scope: { subReferenceType: JOURNAL_ENTRY_SUB_REFERENCE_TYPES.SLAB },
  as: "journalEntries",
});

JournalEntry.belongsTo(Slab, {
  foreignKey: "subReferenceId",
  constraints: false,
  as: "slab",
});

Product.hasMany(JournalEntry, {
  foreignKey: "subReferenceId",
  constraints: false,
  scope: { subReferenceType: JOURNAL_ENTRY_SUB_REFERENCE_TYPES.PRODUCT },
  as: "journalEntries",
});

JournalEntry.belongsTo(Product, {
  foreignKey: "subReferenceId",
  constraints: false,
  as: "product",
});

// User can create multiple customers (Customer can belongs to one User)
User.hasMany(Customer, { foreignKey: "createdBy", as: "customers" });
Customer.belongsTo(User, { foreignKey: "createdBy", as: "user" });

// SO-Account (one 'Account' have multiple 'SO') (one 'SO' have one 'Account')
Account.hasMany(SalesOrder, { foreignKey: "accountId", as: "salesOrders" });
SalesOrder.belongsTo(Account, { foreignKey: "createdById", as: "createdBy" });

// One Customer has Many SalesOrders, One SalesOrder belongs to One Customer
Customer.hasMany(SalesOrder, { foreignKey: "customerId" });
SalesOrder.belongsTo(Customer, { foreignKey: "customerId", as: "customer" });

// SalesOrder-InternalNote (A 'SalesOrder' has ONE 'Note' as internalNote)
SalesOrder.hasMany(Notes, {
  foreignKey: "referenceId",
  as: "notes",
  constraints: false,
});

Notes.belongsTo(SalesOrder, {
  foreignKey: "referenceId",
  as: "salesOrder",
  constraints: false,
});

// Customer can have multiple addresses (one address belongs to one Customer)

// Sales Order can have one shipping address (Customer Address can used in many Sales Orders)
SalesOrder.belongsTo(CustomerAddress, { foreignKey: "shippingAddressId", as: "shippingAddress" });
CustomerAddress.hasMany(SalesOrder, { foreignKey: "shippingAddressId" });

// Packaging List can have one shipping address (Customer Address can be used in many Packaging Lists)
PackagingList.belongsTo(CustomerAddress, { foreignKey: "shippingAddressId", as: "shippingAddress" });
CustomerAddress.hasMany(PackagingList, { foreignKey: "shippingAddressId" });

SalesOrder.belongsTo(Location, { foreignKey: "locationId", as: "soLocation" });
Location.hasMany(SalesOrder, { foreignKey: "locationId", as: "salesOrders" });

// One Customer can have multiple addresses
CustomerAddress.belongsTo(Customer, { foreignKey: "customerId", as: "customer" });
Customer.hasMany(CustomerAddress, { foreignKey: "customerId", as: "addresses" });

// One SO can have multiple Packaging Lists (one Loading Order belongs to just one SO)
SalesOrder.hasMany(PackagingList, { foreignKey: "salesOrderId", as: "packagingLists" });
SalesOrder.hasMany(LoadingOrder, { foreignKey: "salesOrderId", as: "actualLoadingOrders" });
LoadingOrder.belongsTo(SalesOrder, { foreignKey: "salesOrderId", as: "salesOrder" });
LoadingOrder.belongsTo(Account, { foreignKey: "createdById", as: "createdBy" });
Account.hasMany(LoadingOrder, { foreignKey: "createdById" });
SalesOrder.hasMany(PackagingList, { foreignKey: "salesOrderId", as: "loadingOrders" });
PackagingList.belongsTo(Account, { foreignKey: "createdById", as: "createdBy" });
Account.hasMany(PackagingList, { foreignKey: "createdById" });
PackagingList.belongsTo(SalesOrder, { foreignKey: "salesOrderId", as: "salesOrder" });

// Packaging List have many PackagingListProduct
PackagingList.hasMany(PackagingListProduct, { foreignKey: "packagingListId", as: "packagingListProducts" });
PackagingListProduct.belongsTo(PackagingList, { foreignKey: "packagingListId", as: "packagingList" });

// Inventory product can have multiple PackagingListProduct because maybe one is canceled
InventoryProduct.hasMany(PackagingListProduct, { foreignKey: "inventoryProductId", as: "packagingListProducts" });
PackagingListProduct.belongsTo(InventoryProduct, { foreignKey: "inventoryProductId", as: "inventoryProduct" });

// One PackagingList has multiple LoadingOrders.
PackagingList.hasMany(LoadingOrder, { foreignKey: "packagingListId", as: "loadingOrders" });
LoadingOrder.belongsTo(PackagingList, { foreignKey: "packagingListId", as: "packagingList" });

// SalesOrder have many SalesOrderProduct (one SalesOrderProduct belongs to one Sales Order)
SalesOrderProduct.belongsTo(SalesOrder, { foreignKey: "salesOrderId", as: "salesOrder" });
SalesOrder.hasMany(SalesOrderProduct, { foreignKey: "salesOrderId", as: "salesOrderProducts" });

// One sales Order belongs to inventory product.
SalesOrderProduct.belongsTo(InventoryProduct, { foreignKey: "inventoryProductId", as: "inventoryProduct" });
InventoryProduct.hasMany(SalesOrderProduct, { foreignKey: "inventoryProductId", as: "salesOrderProducts" });

// SalesOrder ↔ SalesOrderRequirementLine
SalesOrder.hasMany(SalesOrderRequirementLine, { foreignKey: "salesOrderId", as: "requirementLines" });
SalesOrderRequirementLine.belongsTo(SalesOrder, { foreignKey: "salesOrderId", as: "salesOrder" });
SalesOrderRequirementLine.belongsTo(Product, { foreignKey: "productId", as: "product" });
SalesOrderRequirementLine.hasMany(SalesOrderProduct, { foreignKey: "requirementLineId", as: "allocatedProducts" });
SalesOrderProduct.belongsTo(SalesOrderRequirementLine, { foreignKey: "requirementLineId", as: "requirementLine" });

// One Payment belongs to one user (One user can have multiple payments)
Payment.belongsTo(User, { foreignKey: "userId", as: "createdBy" });
User.hasMany(Payment, { foreignKey: "userId", as: "payments" });

// One Payment belongs to one user (One user can have multiple payments)
Payment.belongsTo(Client, { foreignKey: "clientId", as: "client" });
Client.hasMany(Payment, { foreignKey: "clientId", as: "payments" });

// One Payment belongs to one user (One user can have multiple payments)
Payment.belongsTo(Vendor, { foreignKey: "payeeId", as: "vendor", constraints: false });
Vendor.hasMany(Payment, { foreignKey: "payeeId", as: "payments", constraints: false });

// One Payment belongs to one user (One user can have multiple payments)
Payment.belongsTo(Customer, { foreignKey: "payeeId", as: "customer" });
Customer.hasMany(Payment, { foreignKey: "payeeId", as: "payments" });

Payment.belongsTo(Location, { foreignKey: "locationId", as: "location" });
Location.hasMany(Payment, { foreignKey: "locationId", as: "payments" });

PaymentBill.belongsTo(Location, { foreignKey: "locationId", as: "location" });
Location.hasMany(PaymentBill, { foreignKey: "locationId", as: "paymentBills" });

Vendor.belongsTo(Location, { foreignKey: "parentLocationId", as: "parentLocation" });
Location.hasMany(Vendor, { foreignKey: "parentLocationId", as: "vendors" });

// SIPLProduct belongs to one RequestedPurchaseProduct (One RequestedPurchaseProduct can have one SIPLProducts)
SIPLProduct.belongsTo(RequestedPurchaseProduct, {
  foreignKey: "requestedPurchaseProductId",
  as: "requestedPurchaseProduct",
});

RequestedPurchaseProduct.hasMany(SIPLProduct, { foreignKey: "requestedPurchaseProductId", as: "siplProducts" });

// Slab belongs to one SIPLProduct (One SIPLProduct can have multiple Slabs)
Slab.belongsTo(SIPLProduct, { foreignKey: "siplProductId", as: "siplProduct" });
SIPLProduct.hasMany(Slab, { foreignKey: "siplProductId", as: "slabs" });

// Establish one-to-many relationship.
Slab.hasMany(SlabRemeasurement, { foreignKey: "slabId", as: "remeasurements" });
SlabRemeasurement.belongsTo(Slab, { foreignKey: "slabId", as: "slab" });

// 🔹 One Bill can have Many items.
Bill.hasMany(BillItem, { foreignKey: "billId", as: "billItems" });
BillItem.belongsTo(Bill, { foreignKey: "billId", as: "bill" });

// Many bill items could be created against one ledger account.
LedgerAccount.hasMany(BillItem, { foreignKey: "ledgerAccountId", as: "billItems" });
BillItem.belongsTo(LedgerAccount, { foreignKey: "ledgerAccountId", as: "ledgerAccount" });

// One SIPL can have multiple Container.
SIPL.hasMany(Container, { foreignKey: "siplId", as: "containers" });
Container.belongsTo(SIPL, { foreignKey: "siplId", as: "sipl" });

// Container belongs to Client
Container.belongsTo(Client, { foreignKey: "clientId", as: "client" });
Client.hasMany(Container, { foreignKey: "clientId", as: "containers" });

Product.belongsTo(Bin, { foreignKey: "binId", as: "bin" });
Bin.hasMany(Product, { foreignKey: "binId", as: "products" });

// payment can have multiple bills and one bill can have multiple payments so this is an association table.
PaymentBill.belongsTo(Payment, { foreignKey: "paymentId", as: "payment" });
Payment.hasMany(PaymentBill, { foreignKey: "paymentId", as: "paymentBills" });

PaymentBill.belongsTo(SIPL, { foreignKey: "referenceId", as: "sipl", constraints: false, });
SIPL.hasMany(PaymentBill, { foreignKey: "referenceId", as: "paymentBills", constraints: false, scope: { referenceType: PAYMENT_BILL_REFERENCE_TYPES.SIPL } });

PaymentBill.belongsTo(Bill, { foreignKey: "referenceId", as: "bill", constraints: false, });
Bill.hasMany(PaymentBill, { foreignKey: "referenceId", as: "paymentBills", constraints: false, scope: { referenceType: PAYMENT_BILL_REFERENCE_TYPES.BILL } });

PaymentBill.belongsTo(SalesOrderInvoice, { foreignKey: "referenceId", as: "soInvoice", constraints: false, });
SalesOrderInvoice.hasMany(PaymentBill, { foreignKey: "referenceId", as: "paymentBills", constraints: false, scope: { referenceType: PAYMENT_BILL_REFERENCE_TYPES.SO_INVOICE } });

PaymentBill.belongsTo(AdvancedDeposit, { foreignKey: "referenceId", as: "advancedDeposit", constraints: false, });
AdvancedDeposit.hasOne(PaymentBill, { foreignKey: "referenceId", as: "paymentBill", constraints: false, scope: { referenceType: PAYMENT_BILL_REFERENCE_TYPES.ADVANCED_DEPOSIT } });

// AdvancedDepositSettlement associations
AdvancedDepositSettlement.belongsTo(SalesOrderInvoice, { foreignKey: "soInvoiceId", as: "soInvoice" });
SalesOrderInvoice.hasMany(AdvancedDepositSettlement, { foreignKey: "soInvoiceId", as: "advancedDepositSettlements" });

AdvancedDepositSettlement.belongsTo(AdvancedDeposit, { foreignKey: "advancedDepositId", as: "advancedDeposit" });
AdvancedDeposit.hasMany(AdvancedDepositSettlement, { foreignKey: "advancedDepositId", as: "settlements" });

// Packaging list belongs to one SalesOrderProduct (one SalesOrderProduct can have one packagingListProduct)
PackagingListProduct.belongsTo(SalesOrderProduct, { foreignKey: "salesOrderProductId", as: "salesOrderProduct" });
SalesOrderProduct.hasOne(PackagingListProduct, { foreignKey: "salesOrderProductId", as: "packagingListProduct" });

// SalesOrderProduct belongs to one PackagingList (one PackagingList can have many SalesOrderProduct)
SalesOrderProduct.belongsTo(PackagingList, { foreignKey: "packagingListId", as: "packagingList" });
PackagingList.hasMany(SalesOrderProduct, { foreignKey: "packagingListId", as: "salesOrderProducts" });

// SalesOrderProduct belongs to one LoadingOrder (one LoadingOrder can have many SalesOrderProduct)
SalesOrderProduct.belongsTo(LoadingOrder, { foreignKey: "loadingOrderId", as: "loadingOrder" });
LoadingOrder.hasMany(SalesOrderProduct, { foreignKey: "loadingOrderId", as: "salesOrderProducts" });

// SalesOrderInvoice belongs to one Customer (one Customer can have many SalesOrderInvoice)
SalesOrderInvoice.belongsTo(Customer, { foreignKey: "customerId", as: "customer" });
Customer.hasMany(SalesOrderInvoice, { foreignKey: "customerId", as: "salesOrderInvoices" });

// SalesOrderInvoice belongs to one SsalesOrder (one SalesOrder can have many SalesOrderInvoice)
SalesOrderInvoice.belongsTo(SalesOrder, { foreignKey: "salesOrderId", as: "salesOrder" });
SalesOrder.hasMany(SalesOrderInvoice, { foreignKey: "salesOrderId", as: "salesOrderInvoices" });

// SalesOrderInvoice belongs to one PackagingList (one PackagingList can have one SalesOrderInvoice)
SalesOrderInvoice.belongsTo(PackagingList, { foreignKey: "packagingListId", as: "packagingList" });
PackagingList.hasOne(SalesOrderInvoice, { foreignKey: "packagingListId", as: "salesOrderInvoice" });

// SalesOrderInvoice belongs to one LoadingOrder (one LoadingOrder can have one SalesOrderInvoice)
SalesOrderInvoice.belongsTo(LoadingOrder, { foreignKey: "loadingOrderId", as: "loadingOrder" });
LoadingOrder.hasOne(SalesOrderInvoice, { foreignKey: "loadingOrderId", as: "salesOrderInvoice" });

// SalesOrderInvoice belongs to one Client (one Client can have many SalesOrderInvoice)
SalesOrderInvoice.belongsTo(Client, { foreignKey: "clientId", as: "client" });
Client.hasMany(SalesOrderInvoice, { foreignKey: "clientId", as: "salesOrderInvoices" });

// SalesOrderInvoice has many SalesOrderProduct
SalesOrderInvoice.hasMany(SalesOrderProduct, { foreignKey: "salesOrderInvoiceId", as: "salesOrderProducts" });
SalesOrderProduct.belongsTo(SalesOrderInvoice, { foreignKey: "salesOrderInvoiceId", as: "salesOrderInvoice" });

// SalesOrderInvoice has many SalesOrderInvoiceService (immutable snapshot of invoiced services)
SalesOrderInvoice.hasMany(SalesOrderInvoiceService, { foreignKey: "salesOrderInvoiceId", as: "invoiceServices" });
SalesOrderInvoiceService.belongsTo(SalesOrderInvoice, { foreignKey: "salesOrderInvoiceId", as: "salesOrderInvoice" });
SalesOrderInvoiceService.belongsTo(Service, { foreignKey: "serviceId", as: "service" });
Service.hasMany(SalesOrderInvoiceService, { foreignKey: "serviceId", as: "salesOrderInvoiceServices" });
SalesOrderInvoiceService.belongsTo(TradeService, { foreignKey: "sourceTradeServiceId", as: "sourceTradeService" });
SalesOrderInvoiceService.belongsTo(Client, { foreignKey: "clientId", as: "client" });

// Truck belongs to One Client (One Client can have many Trucks)
Truck.belongsTo(Client, { foreignKey: "clientId", as: "client" });
Client.hasMany(Truck, { foreignKey: "clientId", as: "trucks" });

// Truck belongs to one User (driver), one User (driver) can drive at most one Truck
Truck.belongsTo(User, { foreignKey: "driverUserId", as: "driver" });
User.hasOne(Truck, { foreignKey: "driverUserId", as: "assignedTruck" });

JournalEntry.belongsTo(User, { foreignKey: "createdBy", as: "user" });
User.hasMany(JournalEntry, { foreignKey: "createdBy", as: "journalEntries" });

ProductGroup.belongsTo(User, { foreignKey: "createdBy", as: "createdByUser" });
User.hasMany(ProductGroup, { foreignKey: "createdBy", as: "productGroups" });

Product.belongsTo(ProductGroup, { foreignKey: "groupId", as: "group" });
ProductGroup.hasMany(Product, { foreignKey: "groupId", as: "products" });

Product.belongsTo(ProductFinish, { foreignKey: "finishId", as: "finish" });
ProductFinish.hasMany(Product, { foreignKey: "finishId", as: "products" });

Product.belongsTo(ProductBaseColor, { foreignKey: "baseColorId", as: "baseColor" });
ProductBaseColor.hasMany(Product, { foreignKey: "baseColorId", as: "products" });

// Product finish belongs to one User (One user can have multiple product finishes)
ProductFinish.belongsTo(User, { foreignKey: "createdBy", as: "creator" });
User.hasMany(ProductFinish, { foreignKey: "createdBy", as: "productFinishes" });

ProductBaseColor.belongsTo(User, { foreignKey: "createdBy", as: "creator" });
User.hasMany(ProductBaseColor, { foreignKey: "createdBy", as: "productBaseColors" });

JournalEntry.belongsTo(Location, { foreignKey: "locationId", as: "location" });
Location.hasMany(JournalEntry, { foreignKey: "locationId", as: "journalEntries" });

JournalEntry.belongsTo(LedgerAccount, { foreignKey: "partyLedgerAccountId", as: "partyLedgerAccount" });

SalesOrderInvoice.belongsTo(Truck, { foreignKey: "truckId", as: "truck" });
Truck.hasMany(SalesOrderInvoice, { foreignKey: "truckId", as: "salesOrderInvoices" });

// Product belongs to one LedgerAccount (one LedgerAccount can have multiple products)
Product.belongsTo(LedgerAccount, { foreignKey: "inventoryLinkAccountId", as: "inventoryLinkAccount" });

// Product belongs to one LedgerAccount (one LedgerAccount can have multiple products)
Product.belongsTo(LedgerAccount, { foreignKey: "incomeAccountId", as: "incomeAccount" });

// Product belongs to one LedgerAccount (one LedgerAccount can have multiple products)
Product.belongsTo(LedgerAccount, { foreignKey: "costOfGoodsAccountId", as: "costOfGoodsAccount" });

// Define the association
Customer.belongsTo(User, {
  foreignKey: "primarySalesPersonId",
  as: "primarySalesPerson",
});

User.hasMany(Customer, {
  foreignKey: "primarySalesPersonId",
  as: "primarySalesCustomers",
});

Customer.hasOne(CustomerAddress, { foreignKey: 'customerId', as: 'billingAddress', scope: { addressType: CUSTOMER_ADDRESS_TYPES.REMIT } })

// Associations
AdvancedDeposit.belongsTo(SalesOrder, { foreignKey: "salesOrderId", as: 'salesOrder' });
SalesOrder.hasMany(AdvancedDeposit, { foreignKey: "salesOrderId", as: 'advancedDeposits' });

// Return associations
Return.hasMany(ReturnProduct, {
  foreignKey: "returnId",
  as: "returnProducts",
});

ReturnProduct.belongsTo(Return, {
  foreignKey: "returnId",
  as: "return",
});

ReturnProduct.belongsTo(SalesOrderProduct, {
  foreignKey: "salesOrderProductId",
  as: "salesOrderProduct",
});

SalesOrderProduct.hasMany(ReturnProduct, {
  foreignKey: "salesOrderProductId",
  as: "returnProduct",
});

SalesOrderProduct.hasMany(ReturnProduct, {
  foreignKey: "salesOrderProductId",
  as: "returnProducts",
});

// Return associations
SalesOrderInvoice.hasMany(Return, {
  foreignKey: "invoiceId",
  as: "returns",
});

// Return associations
Return.belongsTo(SalesOrderInvoice, {
  foreignKey: "invoiceId",
  as: "soInvoice",
});

Return.belongsTo(Location, { foreignKey: "locationId", as: "location" });
Location.hasMany(Return, { foreignKey: "locationId", as: "returns" });

ReturnProduct.belongsTo(Location, { foreignKey: "locationId", as: "location" });
Location.hasMany(ReturnProduct, { foreignKey: "locationId", as: "returnProducts" });

// one truck can have multiple deliveries, one delivery can one truck.
Delivery.belongsTo(Truck, { foreignKey: "truckId", as: "truck" });
Truck.hasMany(Delivery, { foreignKey: "truckId", as: "deliveries" });

// one packaging list can have multiple invoice deliveries, one invoice delivery belongs to one packaging list



// one delivery can have multiple invoice deliveries, one invoice delivery belongs to one delivery



// ServiceCategory-Client relation (many ServiceCategory to one Client)
ServiceCategory.belongsTo(Client, { foreignKey: "clientId", as: "client" });
Client.hasMany(ServiceCategory, { foreignKey: "clientId", as: "serviceCategories" });

// Service-ServiceCategory relation (many Service to one ServiceCategory)
Service.belongsTo(ServiceCategory, { foreignKey: "serviceCategoryId", as: "serviceCategory" });
ServiceCategory.hasMany(Service, { foreignKey: "serviceCategoryId", as: "services" });

// Service-LedgerAccount relation (many Service to one LedgerAccount)
Service.belongsTo(LedgerAccount, { foreignKey: "ledgerAccountId", as: "ledgerAccount" });
LedgerAccount.hasMany(Service, { foreignKey: "ledgerAccountId", as: "services" });

TradeService.belongsTo(Service, { foreignKey: "serviceId", as: 'service' })

// Register associations for GenericProduct
GenericProduct.belongsTo(User, { foreignKey: "createdById", as: "createdBy" });
GenericProduct.belongsTo(User, { foreignKey: "updatedById", as: "updatedBy" });
GenericProduct.belongsTo(Product, { foreignKey: "productId", as: "product" });
GenericProduct.belongsTo(SIPL, { foreignKey: "siplId", as: "sipl" });
GenericProduct.belongsTo(InventoryProduct, { foreignKey: "inventoryProductId", as: "inventoryProduct" });
GenericProduct.belongsTo(SIPLProduct, { foreignKey: "siplProductId", as: "siplProduct" });

SIPLProduct.hasMany(GenericProduct, { foreignKey: "siplProductId", as: "genericProducts" });

SIPL.hasMany(GenericProduct, { foreignKey: "siplId", as: "genericProducts" });

InventoryProduct.hasOne(GenericProduct, { foreignKey: "inventoryProductId", as: "genericProduct" });

Product.hasMany(GenericProduct, { foreignKey: "productId", as: "genericProducts" });

AdvancedDeposit.belongsTo(LedgerAccount, { foreignKey: 'accountId', as: 'ledgerAccount' })
LedgerAccount.hasMany(AdvancedDeposit, { foreignKey: 'accountId', as: 'advancedDeposits' })

AdvancedDeposit.hasOne(Payment, { foreignKey: 'paymentForId', as: 'payment' })

// CreditDebitNote associations
CreditDebitNote.belongsTo(Client, { foreignKey: "clientId", as: "client" });
Client.hasMany(CreditDebitNote, { foreignKey: "clientId", as: "creditDebitNotes" });

// CreditDebitNoteSettlement associations
CreditDebitNoteSettlement.belongsTo(CreditDebitNote, { foreignKey: "creditDebitNoteId", as: "creditDebitNote" });
CreditDebitNote.hasMany(CreditDebitNoteSettlement, { foreignKey: "creditDebitNoteId", as: "settlements" });

CreditDebitNoteSettlement.belongsTo(Client, { foreignKey: "clientId", as: "client" });
Client.hasMany(CreditDebitNoteSettlement, { foreignKey: "clientId", as: "creditDebitNoteSettlements" });

Payment.hasOne(CreditDebitNote, {
  foreignKey: "referenceId",
  constraints: false,
  scope: { referenceType: "payment" },
  as: "creditDebitNote",
});
CreditDebitNote.belongsTo(Payment, {
  foreignKey: "referenceId",
  constraints: false,
  as: "payment",
});

Return.hasOne(CreditDebitNote, {
  foreignKey: "referenceId",
  constraints: false,
  scope: { referenceType: "return" },
  as: "creditDebitNote",
});
CreditDebitNote.belongsTo(Return, {
  foreignKey: "referenceId",
  constraints: false,
  as: "return",
});

Customer.hasMany(CreditDebitNote, {
  foreignKey: "entryIdFor",
  constraints: false,
  scope: { entryFor: "customer" },
  as: "creditDebitNotes",
});
CreditDebitNote.belongsTo(Customer, {
  foreignKey: "entryIdFor",
  constraints: false,
  as: "customer",
});


// SoProductSwapHistory associations
SoProductSwapHistory.belongsTo(SalesOrderProduct, { foreignKey: "salesProductId", as: "salesOrderProduct" });
SalesOrderProduct.hasMany(SoProductSwapHistory, { foreignKey: "salesProductId", as: "swapHistories" });

SoProductSwapHistory.belongsTo(InventoryProduct, { foreignKey: "inventoryProductId", as: "inventoryProduct" });
InventoryProduct.hasMany(SoProductSwapHistory, { foreignKey: "inventoryProductId", as: "swapHistories" });

SoProductSwapHistory.belongsTo(Location, { foreignKey: "locationId", as: "location" });
Location.hasMany(SoProductSwapHistory, { foreignKey: "locationId", as: "soProductSwapHistories" });

// Hold associations
Hold.belongsTo(Account, { foreignKey: "createdById", as: "createdBy" });
Account.hasMany(Hold, { foreignKey: "createdById", as: "holds" });

Hold.belongsTo(Customer, { foreignKey: "customerId", as: "customer" });
Customer.hasMany(Hold, { foreignKey: "customerId", as: "holds" });

Hold.belongsTo(Customer, { foreignKey: "fabricatorId", as: "fabricator" });
Customer.hasMany(Hold, { foreignKey: "fabricatorId", as: "fabricatorHolds" });

Hold.belongsTo(Client, { foreignKey: "clientId", as: "client" });
Client.hasMany(Hold, { foreignKey: "clientId", as: "holds" });

Hold.belongsTo(Location, { foreignKey: "locationId", as: "location" });
Location.hasMany(Hold, { foreignKey: "locationId", as: "holds" });

Hold.hasMany(InventoryProductHold, { foreignKey: "holdId", as: "items" });
InventoryProductHold.belongsTo(Hold, { foreignKey: "holdId", as: "hold" });

Hold.hasMany(HoldExpiryLog, { foreignKey: "holdId", as: "expiryLogs" });
HoldExpiryLog.belongsTo(Hold, { foreignKey: "holdId", as: "hold" });
HoldExpiryLog.belongsTo(Account, { foreignKey: "createdById", as: "createdBy" });

// Hold-SalesOrder association
Hold.hasOne(SalesOrder, { foreignKey: "holdId", as: "salesOrder" });
SalesOrder.belongsTo(Hold, { foreignKey: "holdId", as: "hold" });

// Hold-Quotation superseded associations
Hold.belongsTo(OpportunityQuotation, { foreignKey: "supersededByQuotationId", as: "supersededByQuotation" });
OpportunityQuotation.hasMany(Hold, { foreignKey: "supersededByQuotationId", as: "supersededHolds" });
OpportunityQuotation.belongsTo(Hold, { foreignKey: "supersededByHoldId", as: "supersededByHold" });
Hold.hasMany(OpportunityQuotation, { foreignKey: "supersededByHoldId", as: "supersededQuotations" });

// InventoryProductHold associations
InventoryProductHold.belongsTo(InventoryProduct, { foreignKey: "inventoryProductId", as: "inventoryProduct" });
InventoryProduct.hasOne(InventoryProductHold, { foreignKey: "inventoryProductId", as: "holdItem" });
InventoryProduct.hasMany(InventoryProductHold, { foreignKey: "inventoryProductId", as: "holdItems" });

// SelectionSheet associations
SelectionSheet.belongsTo(Account, { foreignKey: "createdById", as: "createdBy" });
Account.hasMany(SelectionSheet, { foreignKey: "createdById", as: "selectionSheets" });

SelectionSheet.belongsTo(Customer, { foreignKey: "customerId", as: "customer" });
Customer.hasMany(SelectionSheet, { foreignKey: "customerId", as: "selectionSheets" });

SelectionSheet.belongsTo(Client, { foreignKey: "clientId", as: "client" });
Client.hasMany(SelectionSheet, { foreignKey: "clientId", as: "selectionSheets" });

SelectionSheet.hasMany(SelectionSheetItem, { foreignKey: "selectionSheetId", as: "items" });

// SelectionSheetItem associations
SelectionSheetItem.belongsTo(SelectionSheet, { foreignKey: "selectionSheetId", as: "selectionSheet" });

SelectionSheetItem.belongsTo(InventoryProduct, { foreignKey: "inventoryProductId", as: "inventoryProduct" });
InventoryProduct.hasMany(SelectionSheetItem, { foreignKey: "inventoryProductId", as: "selectionSheetItems" });

SelectionSheetItem.belongsTo(Client, { foreignKey: "clientId", as: "client" });
Client.hasMany(SelectionSheetItem, { foreignKey: "clientId", as: "selectionSheetItems" });

// GuestSelection associations
GuestSelection.belongsTo(Client, { foreignKey: "clientId", as: "client" });
Client.hasMany(GuestSelection, { foreignKey: "clientId", as: "guestSelections" });

GuestSelection.hasMany(GuestSelectionItem, { foreignKey: "guestSelectionId", as: "items" });
GuestSelectionItem.belongsTo(GuestSelection, { foreignKey: "guestSelectionId", as: "guestSelection" });

GuestSelectionItem.belongsTo(InventoryProduct, { foreignKey: "inventoryProductId", as: "inventoryProduct" });
InventoryProduct.hasMany(GuestSelectionItem, { foreignKey: "inventoryProductId", as: "guestSelectionItems" });

GuestSelectionItem.belongsTo(Product, { foreignKey: "productId", as: "product" });
Product.hasMany(GuestSelectionItem, { foreignKey: "productId", as: "guestSelectionItems" });

PackagingList.hasMany(TradeService, { foreignKey: "referenceId", as: "tradeServices", constraints: false, scope: { referenceType: TRADE_SERVICE_REFERENCE_TYPES.PACKAGING_LIST } })
TradeService.belongsTo(PackagingList, { foreignKey: "referenceId", as: "packagingList", constraints: false, scope: { referenceType: TRADE_SERVICE_REFERENCE_TYPES.PACKAGING_LIST } });

LoadingOrder.hasMany(TradeService, { foreignKey: "referenceId", as: "tradeServices", constraints: false, scope: { referenceType: TRADE_SERVICE_REFERENCE_TYPES.LOADING_ORDER } });
TradeService.belongsTo(LoadingOrder, { foreignKey: "referenceId", as: "loadingOrder", constraints: false, scope: { referenceType: TRADE_SERVICE_REFERENCE_TYPES.LOADING_ORDER } });

SIPL.hasMany(TradeService, { foreignKey: "referenceId", as: "tradeServices", constraints: false, scope: { referenceType: TRADE_SERVICE_REFERENCE_TYPES.SIPL } })
TradeService.belongsTo(SIPL, { foreignKey: "referenceId", as: "sipl", constraints: false, scope: { referenceType: TRADE_SERVICE_REFERENCE_TYPES.SIPL } });

SalesOrder.hasMany(TradeService, { foreignKey: "referenceId", as: "tradeServices", constraints: false, scope: { referenceType: TRADE_SERVICE_REFERENCE_TYPES.SALES_ORDER } });
TradeService.belongsTo(SalesOrder, { foreignKey: "referenceId", as: "salesOrder", constraints: false, scope: { referenceType: TRADE_SERVICE_REFERENCE_TYPES.SALES_ORDER } });

// Client-TermsCondition relation (one-to-one: one Client has one TermsCondition)
Client.hasOne(TermsCondition, { foreignKey: "clientId", as: "termsCondition" });
TermsCondition.belongsTo(Client, { foreignKey: "clientId", as: "client" });

// Client-Product relation
Client.hasMany(Product, { foreignKey: "clientId", as: "products" });
Product.belongsTo(Client, { foreignKey: "clientId", as: "client" });

// Client-ProductBaseColor relation
Client.hasMany(ProductBaseColor, { foreignKey: "clientId", as: "productBaseColors" });
ProductBaseColor.belongsTo(Client, { foreignKey: "clientId", as: "client" });

// Client-ProductGroup relation
Client.hasMany(ProductGroup, { foreignKey: "clientId", as: "productGroups" });
ProductGroup.belongsTo(Client, { foreignKey: "clientId", as: "client" });

// Client-AdvancedDeposit relation
Client.hasMany(AdvancedDeposit, { foreignKey: "clientId", as: "advancedDeposits" });
AdvancedDeposit.belongsTo(Client, { foreignKey: "clientId", as: "client" });

// Client-AdvancedDepositSettlement relation
Client.hasMany(AdvancedDepositSettlement, { foreignKey: "clientId", as: "advancedDepositSettlements" });
AdvancedDepositSettlement.belongsTo(Client, { foreignKey: "clientId", as: "client" });

// Client-BillItem relation
Client.hasMany(BillItem, { foreignKey: "clientId", as: "billItems" });
BillItem.belongsTo(Client, { foreignKey: "clientId", as: "client" });

// Client-Bin relation
Client.hasMany(Bin, { foreignKey: "clientId", as: "bins" });
Bin.belongsTo(Client, { foreignKey: "clientId", as: "client" });
Area.belongsTo(Client, { foreignKey: "clientId", as: "client" });

// Client-CustomerAddress relation
Client.hasMany(CustomerAddress, { foreignKey: "clientId", as: "customerAddresses" });
CustomerAddress.belongsTo(Client, { foreignKey: "clientId", as: "client" });

// Client-GenericProduct relation
Client.hasMany(GenericProduct, { foreignKey: "clientId", as: "genericProducts" });
GenericProduct.belongsTo(Client, { foreignKey: "clientId", as: "client" });

// Client-InventoryProductHold relation
Client.hasMany(InventoryProductHold, { foreignKey: "clientId", as: "inventoryProductHolds" });
InventoryProductHold.belongsTo(Client, { foreignKey: "clientId", as: "client" });

// Client-JournalEntry relation
Client.hasMany(JournalEntry, { foreignKey: "clientId", as: "journalEntries" });
JournalEntry.belongsTo(Client, { foreignKey: "clientId", as: "client" });

// Client-PackagingListProduct relation
Client.hasMany(PackagingListProduct, { foreignKey: "clientId", as: "packagingListProducts" });
PackagingListProduct.belongsTo(Client, { foreignKey: "clientId", as: "client" });

// Client-Notes relation
Client.hasMany(Notes, { foreignKey: "clientId", as: "notes" });
Notes.belongsTo(Client, { foreignKey: "clientId", as: "client" });

// Client-PaymentBill relation
Client.hasMany(PaymentBill, { foreignKey: "clientId", as: "paymentBills" });
PaymentBill.belongsTo(Client, { foreignKey: "clientId", as: "client" });

// CustomerExternalAgedInvoice associations
CustomerExternalAgedInvoice.belongsTo(Customer, { foreignKey: "customerId", as: "customer" });
Customer.hasMany(CustomerExternalAgedInvoice, { foreignKey: "customerId", as: "externalAgedInvoices" });

CustomerExternalAgedInvoice.belongsTo(User, { foreignKey: "salesRepId", as: "salesRep" });
User.hasMany(CustomerExternalAgedInvoice, { foreignKey: "salesRepId", as: "customerExternalAgedInvoices" });

CustomerExternalAgedInvoice.belongsTo(Client, { foreignKey: "clientId", as: "client" });
Client.hasMany(CustomerExternalAgedInvoice, { foreignKey: "clientId", as: "customerExternalAgedInvoices" });

// CustomerExternalInvoice associations
CustomerExternalInvoice.belongsTo(Product, { foreignKey: "productId", as: "product" });
Product.hasMany(CustomerExternalInvoice, { foreignKey: "productId", as: "externalInvoices" });

CustomerExternalInvoice.belongsTo(Customer, { foreignKey: "customerId", as: "customerRef" });
Customer.hasMany(CustomerExternalInvoice, { foreignKey: "customerId", as: "externalInvoices" });

CustomerExternalInvoice.belongsTo(Client, { foreignKey: "clientId", as: "client" });
Client.hasMany(CustomerExternalInvoice, { foreignKey: "clientId", as: "customerExternalInvoices" });


// Vendor-WiringInstruction relation (one 'Vendor' has multiple 'WiringInstructions')
Vendor.hasMany(WiringInstruction, { foreignKey: "vendorId", as: "wiringInstructions" });
WiringInstruction.belongsTo(Vendor, { foreignKey: "vendorId", as: "vendor" });

// Account-WiringInstruction relation (createdBy/updatedBy)
WiringInstruction.belongsTo(Account, { foreignKey: "createdBy", as: "creator" });
WiringInstruction.belongsTo(Account, { foreignKey: "updatedBy", as: "updater" });

// Client-WiringInstruction relation
Client.hasMany(WiringInstruction, { foreignKey: "clientId", as: "wiringInstructions" });
WiringInstruction.belongsTo(Client, { foreignKey: "clientId", as: "client" });

// Client-RequestedPurchaseProduct relation
Client.hasMany(RequestedPurchaseProduct, { foreignKey: "clientId", as: "requestedPurchaseProducts" });
RequestedPurchaseProduct.belongsTo(Client, { foreignKey: "clientId", as: "client" });

// Client-ReturnProduct relation
Client.hasMany(ReturnProduct, { foreignKey: "clientId", as: "returnProducts" });
ReturnProduct.belongsTo(Client, { foreignKey: "clientId", as: "client" });

// Client-SalesOrderProduct relation
Client.hasMany(SalesOrderProduct, { foreignKey: "clientId", as: "salesOrderProducts" });
SalesOrderProduct.belongsTo(Client, { foreignKey: "clientId", as: "client" });

// Client-Service relation
Client.hasMany(Service, { foreignKey: "clientId", as: "services" });
Service.belongsTo(Client, { foreignKey: "clientId", as: "client" });

// Client-SIPLProduct relation
Client.hasMany(SIPLProduct, { foreignKey: "clientId", as: "siplProducts" });
SIPLProduct.belongsTo(Client, { foreignKey: "clientId", as: "client" });

// Client-SlabRemeasurement relation
Client.hasMany(SlabRemeasurement, { foreignKey: "clientId", as: "slabRemeasurements" });
SlabRemeasurement.belongsTo(Client, { foreignKey: "clientId", as: "client" });

// Client-SoProductSwapHistory relation
Client.hasMany(SoProductSwapHistory, { foreignKey: "clientId", as: "soProductSwapHistories" });
SoProductSwapHistory.belongsTo(Client, { foreignKey: "clientId", as: "client" });

// Client-Warehouse relation
Client.hasMany(Warehouse, { foreignKey: "clientId", as: "warehouses" });
Warehouse.belongsTo(Client, { foreignKey: "clientId", as: "client" });

// Client-FreightDetail relation
Client.hasMany(FreightDetail, { foreignKey: "clientId", as: "freightDetails" });
FreightDetail.belongsTo(Client, { foreignKey: "clientId", as: "client" });

// Client-InvoiceDelivery relation

// Delivery -> DeliveryAddress (one-to-many)
Delivery.hasMany(DeliveryAddress, { foreignKey: 'deliveryId', as: 'deliveryAddresses' });
DeliveryAddress.belongsTo(Delivery, { foreignKey: 'deliveryId', as: 'delivery' });

// DeliveryAddress -> DeliveryItem (one-to-many)
DeliveryAddress.hasMany(DeliveryItem, { foreignKey: 'deliveryAddressId', as: 'deliveryItems' });
DeliveryItem.belongsTo(DeliveryAddress, { foreignKey: 'deliveryAddressId', as: 'deliveryAddress' });

// DeliveryItem -> SalesOrderProduct
DeliveryItem.belongsTo(SalesOrderProduct, { foreignKey: 'salesOrderProductId', as: 'salesOrderProduct' });
SalesOrderProduct.hasMany(DeliveryItem, { foreignKey: 'salesOrderProductId', as: 'deliveryItems' });

// Delivery -> DeliveryItem shortcut
Delivery.hasMany(DeliveryItem, { foreignKey: 'deliveryId', as: 'deliveryItems' });
DeliveryItem.belongsTo(Delivery, { foreignKey: 'deliveryId', as: 'delivery' });

// Client associations
DeliveryAddress.belongsTo(Client, { foreignKey: 'clientId', as: 'client' });
DeliveryItem.belongsTo(Client, { foreignKey: 'clientId', as: 'client' });

// PackagingList -> DeliveryAddress (polymorphic-style, constraints: false)
DeliveryAddress.belongsTo(PackagingList, { foreignKey: 'referenceId', as: 'packagingList', constraints: false });
PackagingList.hasMany(DeliveryAddress, { foreignKey: 'referenceId', as: 'deliveryAddresses', constraints: false });

// LoadingOrder -> DeliveryAddress (polymorphic-style, constraints: false)
DeliveryAddress.belongsTo(LoadingOrder, { foreignKey: 'referenceId', as: 'loadingOrder', constraints: false });
LoadingOrder.hasMany(DeliveryAddress, { foreignKey: 'referenceId', as: 'deliveryAddresses', constraints: false });



// Location-InventoryProduct relation
Location.hasMany(InventoryProduct, { foreignKey: "locationId", as: "inventoryProducts" });
InventoryProduct.belongsTo(Location, { foreignKey: "locationId", as: "location" });

// CLIENT - VendorContact RELATION (one Client has multiple VendorContacts)
Client.hasMany(VendorContact, { foreignKey: "clientId", as: "vendorContacts" });
VendorContact.belongsTo(Client, { foreignKey: "clientId", as: "client" });

// VENDOR - VendorContact RELATION (one Vendor has multiple VendorContacts)
Vendor.hasMany(VendorContact, { foreignKey: "vendorId", as: "contacts" });
VendorContact.belongsTo(Vendor, { foreignKey: "vendorId", as: "vendor" });

// S3File associations
Client.hasMany(S3File, { foreignKey: "clientId", as: "s3Files" });
S3File.belongsTo(Client, { foreignKey: "clientId", as: "client" });
Client.belongsTo(S3File, { foreignKey: "s3FileId", as: "logo" });

Account.hasMany(S3File, { foreignKey: "uploadedById", as: "uploadedS3Files" });
S3File.belongsTo(Account, { foreignKey: "uploadedById", as: "uploadedBy" });

// Customer-S3File association (customer profile/logo image)
Customer.belongsTo(S3File, { foreignKey: "imageFileId", as: "image" });
S3File.hasMany(Customer, { foreignKey: "imageFileId", as: "customers" });

// Vendor-S3File association (vendor/supplier profile/logo image)
Vendor.belongsTo(S3File, { foreignKey: "imageFileId", as: "image" });
S3File.hasMany(Vendor, { foreignKey: "imageFileId", as: "vendors" });

// Activity associations
Client.hasMany(Activity, { foreignKey: "clientId", as: "activities" });
Activity.belongsTo(Client, { foreignKey: "clientId", as: "client" });

Account.hasMany(Activity, { foreignKey: "accountId", as: "activities" });
Activity.belongsTo(Account, { foreignKey: "accountId", as: "account" });

Location.hasMany(Activity, { foreignKey: "locationId", as: "activities" });
Activity.belongsTo(Location, { foreignKey: "locationId", as: "location" });

SIPL.hasMany(TempAiExtractedSiplItem, { foreignKey: "siplId", as: "tempAiItems" });
TempAiExtractedSiplItem.belongsTo(SIPL, { foreignKey: "siplId", as: "sipl" });

SIPLProduct.hasMany(TempAiExtractedSiplItem, { foreignKey: "siplProductId", as: "tempAiItems" });
TempAiExtractedSiplItem.belongsTo(SIPLProduct, { foreignKey: "siplProductId", as: "siplProduct" });

Client.hasMany(ModelSequence, { foreignKey: "clientId", as: "modelSequences" });
ModelSequence.belongsTo(Client, { foreignKey: "clientId", as: "client" });

Client.hasMany(DocumentNumberingConfig, { foreignKey: "clientId", as: "documentNumberingConfigs" });
DocumentNumberingConfig.belongsTo(Client, { foreignKey: "clientId", as: "client" });

// StockTransfer & StockTransferItem associations
Client.hasMany(StockTransfer, { foreignKey: "clientId", as: "stockTransfers" });
StockTransfer.belongsTo(Client, { foreignKey: "clientId", as: "client" });

Location.hasMany(StockTransfer, { foreignKey: "fromLocationId", as: "outgoingStockTransfers" });
StockTransfer.belongsTo(Location, { foreignKey: "fromLocationId", as: "fromLocation" });

Location.hasMany(StockTransfer, { foreignKey: "toLocationId", as: "incomingStockTransfers" });
StockTransfer.belongsTo(Location, { foreignKey: "toLocationId", as: "toLocation" });

Account.hasMany(StockTransfer, { foreignKey: "createdById", as: "createdStockTransfers" });
StockTransfer.belongsTo(Account, { foreignKey: "createdById", as: "createdBy" });

Account.hasMany(StockTransfer, { foreignKey: "submittedById", as: "submittedStockTransfers" });
StockTransfer.belongsTo(Account, { foreignKey: "submittedById", as: "submittedBy" });

Account.hasMany(StockTransfer, { foreignKey: "confirmedById", as: "confirmedStockTransfers" });
StockTransfer.belongsTo(Account, { foreignKey: "confirmedById", as: "confirmedBy" });

Account.hasMany(StockTransfer, { foreignKey: "cancelledById", as: "cancelledStockTransfers" });
StockTransfer.belongsTo(Account, { foreignKey: "cancelledById", as: "cancelledBy" });

StockTransfer.hasMany(StockTransferItem, { foreignKey: "stockTransferId", as: "items" });
StockTransferItem.belongsTo(StockTransfer, { foreignKey: "stockTransferId", as: "stockTransfer" });

Client.hasMany(StockTransferItem, { foreignKey: "clientId", as: "stockTransferItems" });
StockTransferItem.belongsTo(Client, { foreignKey: "clientId", as: "client" });

InventoryProduct.hasMany(StockTransferItem, { foreignKey: "inventoryProductId", as: "transferHistory" });
StockTransferItem.belongsTo(InventoryProduct, { foreignKey: "inventoryProductId", as: "inventoryProduct" });

Product.hasMany(StockTransferItem, { foreignKey: "productId", as: "stockTransferItems" });
StockTransferItem.belongsTo(Product, { foreignKey: "productId", as: "product" });

Location.hasMany(StockTransferItem, { foreignKey: "fromLocationId", as: "outgoingTransferItems" });
StockTransferItem.belongsTo(Location, { foreignKey: "fromLocationId", as: "fromLocation" });

Location.hasMany(StockTransferItem, { foreignKey: "toLocationId", as: "incomingTransferItems" });
StockTransferItem.belongsTo(Location, { foreignKey: "toLocationId", as: "toLocation" });

Bin.hasMany(StockTransferItem, { foreignKey: "fromBinId", as: "outgoingTransferItems" });
StockTransferItem.belongsTo(Bin, { foreignKey: "fromBinId", as: "fromBin" });

Bin.hasMany(StockTransferItem, { foreignKey: "toBinId", as: "incomingTransferItems" });
StockTransferItem.belongsTo(Bin, { foreignKey: "toBinId", as: "toBin" });

// UserReadStatus associations
Account.hasMany(UserReadStatus, { foreignKey: "accountId", as: "readStatuses" });
UserReadStatus.belongsTo(Account, { foreignKey: "accountId", as: "account" });
Client.hasMany(UserReadStatus, { foreignKey: "clientId", as: "readStatuses" });
UserReadStatus.belongsTo(Client, { foreignKey: "clientId", as: "client" });

export {
  DeliveryAddress,
  DeliveryItem,
  TempAiExtractedSiplItem,
  Client,
  User,
  Location,
  PurchaseOrder,
  Vendor,
  Bin,
  Area,
  Notes,
  FreightDetail,
  Product,
  RequestedPurchaseProduct,
  SIPL,
  SIPLProduct,
  Slab,
  Warehouse,
  Bill,
  ProductSubCategory,
  InventoryProduct,
  LedgerAccount,
  JournalEntry,
  Customer,
  CustomerAddress,
  PackagingList,
  LoadingOrder,
  PackagingListProduct,
  SalesOrder,
  SalesOrderProduct,
  Payment,
  SlabRemeasurement,
  BillItem,
  Container,
  PaymentBill,
  SalesOrderInvoice,
  Truck,
  ProductGroup,
  ProductBaseColor,
  ProductFinish,
  Account,
  Company,
  AdvancedDeposit,
  AdvancedDepositSettlement,
  Return,
  ReturnProduct,
  Delivery,
  
  ServiceCategory,
  Service,
  TradeService,
  SalesOrderInvoiceService,
  GenericProduct,
  CreditDebitNote,
  CreditDebitNoteSettlement,
  CartItem,
  SoProductSwapHistory,
  InventoryProductHold,
  Hold,
  HoldExpiryLog,
  SelectionSheet,
  SelectionSheetItem,
  GuestSelection,
  GuestSelectionItem,
  AccountPermission,
  TermsCondition,
  VendorContact,
  WiringInstruction,
  CustomerExternalAgedInvoice,
  CustomerExternalInvoice,
  InventoryProductMetaData,
  S3File,
  SiplFile,
  ProductImage,
  InventoryProductImage,
  Activity,
  Opportunity,
  OpportunityRequirementProduct,
  OpportunityInventoryProduct,
  OpportunityQuotation,
  OpportunityQuotationInventoryProduct,
  SalesOrderRequirementLine,
  ModelSequence,
  DocumentNumberingConfig,
  Role,
  RolePermission,
  Event,
  EventLog,
  PasswordResetToken,
  StockTransfer,
  StockTransferItem,
  UserReadStatus,
};
