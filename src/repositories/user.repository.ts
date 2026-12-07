import { Op, Transaction, Model } from "sequelize";
import { sequelize } from "../config/database";
import * as models from "../models";
import User from "../models/user.model";
import { scoped } from "../utils/scoped";

type UserAttributes = {
  username: string;
  userid: string;
  phone: string;
  clientId: number;
  accountId: number;
  companyId?: number;
  roleId?: number;
  locationScope?: "location" | "company";
  defaultLocationId?: number;
};

// Create a new user
export const createUser = async (userData: UserAttributes, transaction?: Transaction) => {
  return await scoped(models.User).create(userData as any, { transaction });
};

// Get User by Email
export const getUserByEmail = async (email: string) => {
  return await scoped(models.User).findOne({ where: { email }, include: [{ model: models.Client, as: "client" }] });
};

// Get User by Id
export const getUserByUserId = async (userid: string) => {
  return await scoped(models.User).findOne({ where: { userid } });
};

// Get User by Phone
export const getUserByPhone = async (phone: string) => {
  return await scoped(models.User).findOne({ where: { phone } });
};

// Adds a location to a user by inserting a record into the user_locations table.
export const addUserLocation = async (userId: number, locationId: number, transaction?: Transaction) => {
  const user = await models.User.findByPk(userId, { transaction });
  const location = await models.Location.findByPk(locationId, { transaction });

  if (!user || !location) {
    return null; // Handle in service layer
  }

  await sequelize.models.user_locations.create({
    userId: userId,
    locationId: locationId,
  }, { transaction });

  // await User.add; // Sequelize auto-generated method
  return { userId, locationId };
};
// Adds a location to a user by inserting a record into the user_locations table.
export const removeUserLocation = async (userId: number, locationId: number, transaction?: Transaction) => {
  const user = await models.User.findByPk(userId, { transaction });
  const location = await models.Location.findByPk(locationId, { transaction });

  if (!user || !location) {
    return null; // Handle in service layer
  }

  await sequelize.models.user_locations.destroy({
    where: {
      userId: userId,
      locationId: locationId,
    },
    transaction,
    individualHooks: true,
  });

  // await User.add; // Sequelize auto-generated method
  return { userId, locationId };
};

// Get All users
export const getAllUsers = async (page: number, limit: number, search?: string) => {
  const offset = (page - 1) * limit;

  const whereClause = search
    ? {
      [Op.or]: [
        { username: { [Op.like]: `%${search}%` } },
        { email: { [Op.like]: `%${search}%` } },
        { phone: { [Op.like]: `%${search}%` } },
      ],
    }
    : {};

  const { rows: users, count: total } = await scoped(models.User).findAndCountAll({
    where: whereClause,
    limit,
    offset,
    order: [["createdAt", "DESC"]],
  });

  return { users, total, page, limit };
};

// Update User
export const updateUser = async (id: number, updateData: any, transaction?: Transaction) => {
  const [updatedRows] = await scoped(models.User).update(updateData, { where: { id }, transaction, individualHooks: true });

  if (!updatedRows) return null;
  return await models.User.findByPk(id, { transaction });
};

// get User By userID
export const findUserById = async (userId: number) => {
  return await models.User.findByPk(userId, {
    attributes: { exclude: ["password"] },
    include: [
      {
        model: models.Client,
        as: "client",
        include: [
          {
            model: models.Company,
            as: "company"
          }
        ]
      },
      {
        model: models.Account,
        as: "account",
        attributes: ['email']
      },
      {
        model: models.Role,
        as: "userRole",
        include: [
          {
            model: models.RolePermission,
            as: "permissions"
          }
        ]
      }
    ]
  });
};

export const findUserByAccountId = async (accountId: number) => {
  return await models.User.findOne({
    where: { accountId },
    attributes: { exclude: ["password"] },
    include: [
      {
        model: models.Client,
        as: "client",
        include: [
          {
            model: models.Company,
            as: "company"
          }
        ]
      },
      {
        model: models.Account,
        as: "account",
        attributes: ['email']
      },
      {
        model: models.Role,
        as: "userRole",
        include: [
          {
            model: models.RolePermission,
            as: "permissions"
          }
        ]
      }
    ]
  });
};

// Get all locations that are assigned to user.
export const getUserLocations = async (id: number) => {
  const user: any = await models.User.findByPk(id, {
    include: [{ model: models.Location, as: "locations" }],
  });

  return user?.locations;
};

// update user's default location.
export const updateUserDefaultLocation = async (
  userId: number,
  locationId: number,
  options: any = {}
) => {
  return await scoped(models.User).update(
    { defaultLocationId: locationId },
    { where: { id: userId }, individualHooks: true, ...options }
  );
};

// Check does user have access to given location
export const doesUserHaveLocation = async (locationId: number, userId: number) => {
  const user = await models.User.findByPk(userId, {
    include: {
      model: models.Location,
      as: "locations",
      where: { id: locationId }, // Ensure the location is associated
    },
  });

  return !!user; // Returns true if user is found, otherwise false
};

// Get Users by Client ID
export const getUsersByClientId = async (clientId: number) => {
  return await scoped(models.User).findAll({
    where: { clientId },
    attributes: { exclude: ['password'] },
    include: [
      { model: models.Account, attributes: ['email'], as: "account" },
      { model: models.Location, as: "locations", attributes: ['id', 'locationName'] },
      { 
        model: models.Role, 
        as: "userRole",
        include: [
          { model: models.RolePermission, as: "permissions" }
        ]
      },
    ]
  });
};

export const countUsersByRoleId = async (roleId: number) => {
  return await models.User.count({
    where: { roleId },
  });
};


export const countUsersByClientId = async (
  clientId: number,
  transaction?: any
) => {
  return await models.User.count({
    where: { clientId },
    transaction,
  });
};

// Get Users by Client ID filtered by role (e.g. for driver dropdown in truck form)
export const getUsersByClientIdAndRole = async (clientId: number, role: string) => {
  return await scoped(models.User).findAll({
    where: { clientId, role },
    attributes: ['id', 'username', 'userid', 'role'],
    include: [
      { model: models.Account, attributes: ['email'], as: "account" },
    ]
  });
};

export const getAvailableDriversByClientId = async (clientId: number) => {
  const assignedTrucks = await scoped(models.Truck).findAll({
    where: { 
      clientId, 
      driverUserId: { [Op.ne]: null } 
    },
    attributes: ['driverUserId'],
    raw: true
  });
  
  const assignedDriverIds = assignedTrucks.map((t: any) => t.driverUserId).filter(Boolean);
  
  const whereClause: any = { 
    clientId, 
    role: "driver"
  };
  
  if (assignedDriverIds.length > 0) {
    whereClause.id = { [Op.notIn]: assignedDriverIds };
  }

  return await scoped(models.User).findAll({
    where: whereClause,
    attributes: ['id', 'username', 'userid', 'role'],
    include: [
      { model: models.Account, attributes: ['email'], as: "account" },
    ]
  });
};