import { DataTypes } from "sequelize";
import { sequelize } from "../config/database";
import User from "./user.model"; // Adjust the path if needed
import Client from "./client.model";

const ProductBaseColor = sequelize.define(
    "ProductBaseColor",
    {
        id: {
            type: DataTypes.INTEGER,
            autoIncrement: true,
            primaryKey: true,
        },
        name: {
            type: DataTypes.STRING,
            allowNull: false,
        },
        createdBy: {
            type: DataTypes.INTEGER,
            allowNull: false,
            references: {
                model: User,
                key: "id",
            },
            onUpdate: "CASCADE",
            onDelete: "RESTRICT",
        },

        updatedBy: {
            type: DataTypes.INTEGER,
            allowNull: true,
            references: {
                model: User,
                key: "id",
            },
            onUpdate: "CASCADE",
            onDelete: "SET NULL",
        },
        clientId: {
            type: DataTypes.INTEGER,
            allowNull: false,
            references: {
                model: Client,
                key: "id",
            },
            onUpdate: "CASCADE",
            onDelete: "RESTRICT",
        },
    },
    {
        tableName: "product_base_colors",
        timestamps: true,
        indexes: [
            {
                unique: true,
                fields: ["name", "clientId"],
                name: "unique_name_clientId_product_base_colors",
            },
        ],
    }
);

// Scope configuration for ProductBaseColor model
(ProductBaseColor as any).scopeConfig = {
    client: true,
    location: false,
};

export default ProductBaseColor;