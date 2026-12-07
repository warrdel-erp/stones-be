import { Transaction } from "sequelize";
import * as models from "../models";
import { scoped } from "../utils/scoped";

export const create = async (data: any, transaction?: Transaction) => {
    return await scoped(models.ProductBaseColor).create(data, { transaction });
};

export const findAll = async (clientId: number) => {
    return await scoped(models.ProductBaseColor).findAll({
        include: [
            {
                model: models.User,
                as: "creator",
                attributes: [],
                where: {
                    clientId
                },
                required: true
            }
        ]
    });
};

export const findById = async (id: number, clientId: number, transaction?: Transaction) => {
    return await models.ProductBaseColor.findByPk(id, {
        transaction,
        include: [
            {
                model: models.User,
                as: "creator",
                attributes: [],
                where: {
                    clientId
                },
                required: true
            }
        ]
    });
};

export const update = async (id: number, data: any, transaction?: Transaction) => {
    const baseColor = await models.ProductBaseColor.findByPk(id, { transaction });
    if (!baseColor) return null;
    return await baseColor.update(data, { transaction });
};

export const remove = async (id: number, clientId: number, transaction?: Transaction) => {
    const baseColor = await findById(id, clientId, transaction);
    if (!baseColor) return false;
    await baseColor.destroy({ transaction });
    return true;
};