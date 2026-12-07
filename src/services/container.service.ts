import * as containerRepository from "../repositories/container.repository";
import { withAuditEvent } from "../utils/withAuditEvent";
import { AUDIT_EVENTS } from "../constants/auditEvents";

export const createContainer = async (data: any) => {
  return await withAuditEvent(AUDIT_EVENTS.CONTAINER_CREATE, async ({ transaction }) => {
    return await containerRepository.createContainer(data, transaction);
  });
};

export const getAllContainers = async () => {
  return await containerRepository.getAllContainers();
};

export const getContainerById = async (id: number) => {
  return await containerRepository.getContainerById(id);
};

export const updateContainer = async (id: number, data: any) => {
  return await withAuditEvent(AUDIT_EVENTS.CONTAINER_UPDATE, async ({ transaction }) => {
    return await containerRepository.updateContainer(id, data, transaction);
  });
};

export const deleteContainer = async (id: number) => {
  return await withAuditEvent(AUDIT_EVENTS.CONTAINER_DELETE, async ({ transaction }) => {
    return await containerRepository.deleteContainer(id, transaction);
  });
};

export const getContainersBySiplId = async (siplId: number) => {
  return await containerRepository.getContainersBySiplId(siplId);
};
