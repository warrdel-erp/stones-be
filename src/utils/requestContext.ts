import { AsyncLocalStorage } from "node:async_hooks";

export interface RequestContextStore {
  clientId?: number;
  companyId?: number;
  locationId?: number;
  accountId?: number;
  locationScope?: "location" | "company";
  roleId?: number;
  userId?: number;
}

export const requestContext = new AsyncLocalStorage<RequestContextStore>();
