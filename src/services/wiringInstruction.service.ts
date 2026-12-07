import * as wiringInstructionRepository from "../repositories/wiringInstruction.repository";
import * as vendorRepository from "../repositories/vendor.repository";
import { AppError } from "../helper/appError";
import { withAuditEvent } from "../utils/withAuditEvent";
import { AUDIT_EVENTS } from "../constants/auditEvents";

/**
 * Create a new wiring instruction
 */
export const createWiringInstruction = async (data: any, clientId: number, accountId: number) => {
    return await withAuditEvent(AUDIT_EVENTS.WIRING_INSTRUCTION_CREATE, async ({ transaction }) => {
        // Validate vendor exists and belongs to client
        const vendor: any = await vendorRepository.findVendorById(data.vendorId, transaction);
        if (!vendor) {
            throw new AppError("Vendor not found", 404);
        }

        if (vendor.clientId !== clientId) {
            throw new AppError("Vendor does not belong to your client", 403);
        }

        const wiringInstruction = await wiringInstructionRepository.createWiringInstruction({
            ...data,
            clientId,
            createdBy: accountId,
            updatedBy: accountId
        }, transaction);

        return wiringInstruction;
    });
};

/**
 * Update wiring instruction
 */
export const updateWiringInstruction = async (id: number, data: any, clientId: number, accountId: number) => {
    return await withAuditEvent(AUDIT_EVENTS.WIRING_INSTRUCTION_UPDATE, async ({ transaction }) => {
        const instruction: any = await wiringInstructionRepository.findWiringInstructionById(id, transaction);
        if (!instruction) {
            throw new AppError("Wiring instruction not found", 404);
        }

        if (instruction.clientId !== clientId) {
            throw new AppError("Wiring instruction does not belong to your client", 403);
        }

        await wiringInstructionRepository.updateWiringInstruction(id, { ...data, updatedBy: accountId }, transaction);

        return await wiringInstructionRepository.findWiringInstructionById(id, transaction);
    });
};

/**
 * Delete wiring instruction
 */
export const deleteWiringInstruction = async (id: number, clientId: number) => {
    return await withAuditEvent(AUDIT_EVENTS.WIRING_INSTRUCTION_DELETE, async ({ transaction }) => {
        const instruction: any = await wiringInstructionRepository.findWiringInstructionById(id, transaction);
        if (!instruction) {
            throw new AppError("Wiring instruction not found", 404);
        }

        if (instruction.clientId !== clientId) {
            throw new AppError("Wiring instruction does not belong to your client", 403);
        }

        await wiringInstructionRepository.deleteWiringInstruction(id, transaction);
        return { message: "Wiring instruction deleted successfully" };
    });
};

/**
 * Get all wiring instructions with pagination
 */
export const getAllWiringInstructions = async (page: number, limit: number, clientId: number, filter: any = {}) => {
    return await wiringInstructionRepository.getAllWiringInstructions(page, limit, { ...filter, clientId });
};

/**
 * Find wiring instruction by ID
 */
export const findWiringInstructionById = async (id: number, clientId: number) => {
    const instruction: any = await wiringInstructionRepository.findWiringInstructionById(id);
    if (!instruction) {
        throw new AppError("Wiring instruction not found", 404);
    }

    if (instruction.clientId !== clientId) {
        throw new AppError("Wiring instruction does not belong to your client", 403);
    }

    return instruction;
};
