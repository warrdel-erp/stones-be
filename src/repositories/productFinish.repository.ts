import { Transaction } from "sequelize";
import * as models from "../models";
import { scoped } from "../utils/scoped";

export const create = async (data: any, transaction?: Transaction) => {
    return await scoped(models.ProductFinish).create(data, { transaction });
};

export const findAll = async (clientId: number) => {
    return await scoped(models.ProductFinish).findAll({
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

export const findById = async (id: string, clientId: number, transaction?: Transaction) => {
    return await models.ProductFinish.findByPk(id, {
        transaction,
        include: [
            {
                model: models.User,
                as: "creator",
                attributes: [],
                where: { clientId },
                required: true
            }
        ]
    });
};

export const update = async (id: string, data: any, transaction?: Transaction) => {
    const finish = await models.ProductFinish.findByPk(id, { transaction });
    if (!finish) return null;
    return await finish.update({ ...data }, { transaction });
};

export const removeById = async (id: string, clientId: number, transaction?: Transaction) => {
    const finish = await findById(id, clientId, transaction);
    if (!finish) return false;
    await finish.destroy({ transaction });
    return true;
};