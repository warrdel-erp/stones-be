import * as vendorContactRepository from "../repositories/vendorContact.repository";
import * as vendorRepository from "../repositories/vendor.repository";
import { AppError } from "../helper/appError";
import { withAuditEvent } from "../utils/withAuditEvent";
import { AUDIT_EVENTS } from "../constants/auditEvents";

/**
 * Create a new vendor contact
 */
export const createVendorContact = async (data: any, clientId: number) => {
  return await withAuditEvent(AUDIT_EVENTS.VENDOR_CONTACT_CREATE, async ({ transaction }) => {
    // Validate vendor exists and belongs to client
    const vendor: any = await vendorRepository.findVendorById(data.vendorId);
    if (!vendor) {
      throw new AppError("Vendor not found", 404);
    }

    if (vendor.clientId !== clientId) {
      throw new AppError("Vendor does not belong to your client", 403);
    }

    // If this is set as primary, reset others
    if (data.isPrimary) {
      await vendorContactRepository.resetPrimaryContacts(data.vendorId, transaction);
    }

    const contact = await vendorContactRepository.createVendorContact({ ...data, clientId }, transaction);
    return contact;
  });
};

/**
 * Update vendor contact
 */
export const updateVendorContact = async (id: number, data: any, clientId: number) => {
  return await withAuditEvent(AUDIT_EVENTS.VENDOR_CONTACT_UPDATE, async ({ transaction }) => {
    const contact: any = await vendorContactRepository.findVendorContactById(id, transaction);
    if (!contact) {
      throw new AppError("Contact not found", 404);
    }

    if (contact.clientId !== clientId) {
      throw new AppError("Contact does not belong to your client", 403);
    }

    // If setting this as primary, reset others
    if (data.isPrimary) {
      await vendorContactRepository.resetPrimaryContacts(contact.vendorId, transaction);
    }

    await vendorContactRepository.updateVendorContact(id, data, transaction);

    return await vendorContactRepository.findVendorContactById(id, transaction);
  });
};

/**
 * Delete vendor contact
 */
export const deleteVendorContact = async (id: number, clientId: number) => {
  return await withAuditEvent(AUDIT_EVENTS.VENDOR_CONTACT_DELETE, async ({ transaction }) => {
    const contact: any = await vendorContactRepository.findVendorContactById(id, transaction);
    if (!contact) {
      throw new AppError("Contact not found", 404);
    }

    if (contact.clientId !== clientId) {
      throw new AppError("Contact does not belong to your client", 403);
    }

    await vendorContactRepository.deleteVendorContact(id, transaction);
    return { message: "Contact deleted successfully" };
  });
};

/**
 * Get all vendor contacts
 */
export const getAllVendorContacts = async (page: number, limit: number, filter: any = {}) => {
    return await vendorContactRepository.getAllVendorContacts(page, limit, filter);
};

/**
 * Get contacts for a specific vendor
 */
export const getContactsByVendorId = async (vendorId: number) => {
    return await vendorContactRepository.findContactsByVendorId(vendorId);
};
