import { Request, Response } from "express";
import catchAsync from "../helper/asyncCatch";
import * as clientService from "../services/client.service";
import { SuccessResponse } from "../helper/response";
import { AppError } from "../helper/appError";

export const registerClientHandler = catchAsync(async (req: Request, res: Response) => {
  const client = await clientService.registerClient(req.body);
  SuccessResponse(res, 201, "Client registered successfully", client);
});

export const getDefaultLedgerAccountsTemplateHandler = catchAsync(async (_req: Request, res: Response) => {
  const accounts = clientService.getDefaultLedgerAccountsTemplate();
  SuccessResponse(res, 200, "Default ledger accounts retrieved successfully", accounts);
});

export const parseLedgerUploadHandler = catchAsync(async (req: Request, res: Response) => {
  if (!req.file) {
    throw new AppError("No file uploaded. Please upload a CSV or Excel file.", 400);
  }
  const parsedAccounts = clientService.parseLedgerAccountsFile(req.file.buffer);
  SuccessResponse(res, 200, "File parsed successfully", parsedAccounts);
});

/**
 * Controller to get all clients with pagination.
 * Supports optional search filtering.
 */
export const getClients = catchAsync(async (req, res) => {
  const { page = 1, limit = 10, search } = req.query;

  // Fetch paginated clients list
  const result = await clientService.fetchAllClients(Number(page), Number(limit), search as string);

  SuccessResponse(res, 200, "Clients retrieved successfully", result.clients, {
    total: result.total,
    page: result.page,
    limit: result.limit,
  });
});

/**
 * Controller to update an existing client.
 * Updates the client details based on the provided ID and body.
 */
export const updateClient = catchAsync(async (req, res) => {
  const clientId = Number(req.params.id);
  const updateData = req.body;

  // Attempt to update the client
  const updatedClient = await clientService.modifyClient(clientId, updateData);

  if (!updatedClient) {
    return res.status(404).json({
      success: false,
      message: "Client not found or update failed",
    });
  }

  return SuccessResponse(res, 200, "Client updated successfully", updatedClient);
});

export const getClientById = catchAsync(async (req, res) => {
  const clientId = Number(req.params.id);
  const client = await clientService.getClientById(clientId);
  
  if (!client) {
    return res.status(404).json({
      success: false,
      message: "Client not found",
    });
  }

  return SuccessResponse(res, 200, "Client retrieved successfully", client);
});

/**
 * Public controller to permanently delete a client's account.
 * Expects { email, password } in the request body.
 * The client must provide valid credentials to confirm the deletion.
 * Input is validated upstream by Zod middleware.
 */
import { AuthRequest } from "../middleware/authMiddleware";

export const getMyQrCodeHandler = catchAsync(async (req: AuthRequest, res: Response) => {
  const clientId = req.user?.clientId;
  if (!clientId) {
    return res.status(400).json({ success: false, message: "Client ID not found" });
  }
  const data = await clientService.getClientQrCode(clientId);
  return SuccessResponse(res, 200, "Client QR Code retrieved successfully", data);
});

export const deleteClientAccountHandler = catchAsync(async (req: Request, res: Response) => {
  const { email, password } = req.body;

  await clientService.deleteClientAccount(email, password);

  return SuccessResponse(res, 200, "Account deleted successfully", null);
});
export const getCompanyProfileHandler = catchAsync(async (req: AuthRequest, res: Response) => {
  const clientId = req.user?.clientId;
  if (!clientId) {
    return res.status(400).json({ success: false, message: "Client ID not found" });
  }
  const company = await clientService.getCompanyProfileData(clientId);
  return SuccessResponse(res, 200, "Company profile retrieved successfully", company);
});

export const updateCompanyProfileHandler = catchAsync(async (req: AuthRequest, res: Response) => {
  const clientId = req.user?.clientId;
  if (!clientId) {
    return res.status(400).json({ success: false, message: "Client ID not found" });
  }
  const updatedCompany = await clientService.updateCompanyProfileData(clientId, req.body);
  return SuccessResponse(res, 200, "Company profile updated successfully", updatedCompany);
});

export const getSalesSettingsHandler = catchAsync(async (req: AuthRequest, res: Response) => {
  const clientId = req.user?.clientId;
  if (!clientId) {
    return res.status(400).json({ success: false, message: "Client ID not found" });
  }
  const client: any = await clientService.getClientById(clientId);
  return SuccessResponse(res, 200, "Sales settings retrieved successfully", { defaultPaymentTerms: client?.defaultPaymentTerms, defaultQuotationValidity: client?.defaultQuotationValidity });
});

export const updateSalesSettingsHandler = catchAsync(async (req: AuthRequest, res: Response) => {
  const clientId = req.user?.clientId;
  if (!clientId) {
    return res.status(400).json({ success: false, message: "Client ID not found" });
  }
  const { defaultPaymentTerms, defaultQuotationValidity } = req.body;
  const updatedClient: any = await clientService.modifyClient(clientId, { defaultPaymentTerms, defaultQuotationValidity });
  return SuccessResponse(res, 200, "Sales settings updated successfully", { defaultPaymentTerms: updatedClient?.defaultPaymentTerms, defaultQuotationValidity: updatedClient?.defaultQuotationValidity });
});
