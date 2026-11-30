import { Transaction } from "sequelize";
import * as models from "../models";
import ProductGroup from "../models/productGroup.model";
import { scoped } from "../utils/scoped";

export const create = async (data: any, transaction?: Transaction) => {
    return await scoped(ProductGroup).create(data, { transaction });
};

export const findAll = async (clientId: number) => {
    return await scoped(ProductGroup).findAll({
        include: [
            {
                model: models.User,
                as: "createdByUser",
                attributes: [],
                where: {
                    clientId
                },
                required: true
            }
        ]
    });
};

export const findById = async (id: string, clientId: number, transaction?: Transaction) => {
    return await ProductGroup.findByPk(id, {
        transaction,
        include: [
            {
                model: models.User,
                as: "createdByUser",
                attributes: [],
                where: { clientId },
                required: true
            }
        ]
    });
};

export const update = async (id: string, data: any, transaction?: Transaction) => {
    const group = await ProductGroup.findByPk(id, { transaction });
    if (!group) return null;
    return await group.update({ ...data }, { transaction });
};

export const removeById = async (id: string, clientId: number, transaction?: Transaction) => {
    const group = await findById(id, clientId, transaction);
    if (!group) return false;
    await group.destroy({ transaction });
    return true;
};