import bcrypt from "bcryptjs";
import * as userRepository from "../repositories/user.repository";
import { findClientByEmail } from "../repositories/client.repository";
import { AppError } from "../helper/appError";
import jwt from "jsonwebtoken";
import * as accountService from "./account.service";
import { sequelize } from "../config/database";
import * as clientRepository from "../repositories/client.repository";
import * as locationRepository from "../repositories/location.repository";
import * as roleRepository from "../repositories/role.repository";
import { USER_ROLES } from "../constants/tableTypes";
import { withAuditEvent } from "../utils/withAuditEvent";
import { AUDIT_EVENTS } from "../constants/auditEvents";

type UserRegistrationData = {
  username: string;
  userid: string;
  password: string;
  phone: string;
  email: string;
  clientId: number;
};

type CreateUserByAccountData = {
  username: string;
  userid: string;
  email: string;
  password: string;
  phone: string;
  clientId: number;
  defaultLocationId?: number;
  role?: string;
  roleId?: number;
  locationScope?: "location" | "company";
};

// Register User
export const registerUser = async (userData: UserRegistrationData) => {
  return await withAuditEvent(AUDIT_EVENTS.USER_REGISTER, async ({ transaction }) => {
    // Validate client exists
    const client = await clientRepository.checkClientExists(userData.clientId);
    if (!client) {
      throw new AppError("Client not found", 404);
    }

    // Check user limit
    const existingUsersCount = await userRepository.countUsersByClientId(
      userData.clientId,
      transaction
    );

    const limit = client.getDataValue("userCount");

    if (existingUsersCount >= limit) {
      throw new AppError(
        `User limit exceeded. Maximum ${limit} users allowed.`,
        400
      );
    }

    console.log("existingUsersCount =", existingUsersCount);
    console.log("userCount limit =", client.getDataValue("userCount"));

    // Check if userid or phone already exists
    const existingUserById = await userRepository.getUserByUserId(userData.userid);
    if (existingUserById) {
      throw new AppError("User ID already exists", 400);
    }

    const existingUserByPhone = await userRepository.getUserByPhone(userData.phone);
    if (existingUserByPhone) {
      throw new AppError("Phone number already exists", 400);
    }

    // Extract account data
    const { email, password } = userData;

    // Create account (account service handles its own transaction)
    const account = await accountService.createAccount({ email, password }, transaction);

    // Create user with account reference within transaction
    const user = await userRepository.createUser({
      username: userData.username,
      userid: userData.userid,
      phone: userData.phone,
      clientId: userData.clientId,
      accountId: account.getDataValue('id')
    }, transaction);

    return user;
  });
};

const resolveLegacyRoleFromRoleId = async (roleId: number, clientId?: number): Promise<string> => {
  const roleRecord: any = await roleRepository.getRoleById(roleId);
  if (!roleRecord) {
    throw new AppError("Selected role not found", 400);
  }
  if (clientId && roleRecord.clientId !== null && roleRecord.clientId !== clientId) {
    throw new AppError("Selected role does not belong to this company", 403);
  }
  return roleRecord.systemRoleKey === "DRIVER" ? USER_ROLES.DRIVER : USER_ROLES.ADMIN;
};

// Create User by Authenticated Account
export const createUserByAccount = async (
  userData: CreateUserByAccountData,
  createdByAccountId: number
) => {
  return await withAuditEvent(AUDIT_EVENTS.USER_CREATE, async ({ transaction }) => {
    // Validate client exists
    const client = await clientRepository.checkClientExists(userData.clientId);
    if (!client) {
      throw new AppError("Client not found", 404);
    }

    // Check user limit  (IMPORTANT PART)
    const existingUsersCount = await userRepository.countUsersByClientId(
      userData.clientId,
      transaction
    );

    const limit = client.getDataValue("userCount");

    if (existingUsersCount >= limit) {
      throw new AppError(
        `User limit exceeded. Maximum ${limit} users allowed.`,
        400
      );
    }

    console.log("existingUsersCount =", existingUsersCount);
    console.log("userCount limit =", limit);

    // Check if userid or phone already exists
    const existingUserById = await userRepository.getUserByUserId(userData.userid);
    if (existingUserById) {
      throw new AppError("User ID already exists", 400);
    }

    const existingUserByPhone = await userRepository.getUserByPhone(userData.phone);
    if (existingUserByPhone) {
      throw new AppError("Phone number already exists", 400);
    }

    // Extract account data
    const { email, password } = userData;

    // Create account
    const account = await accountService.createAccount(
      { email, password },
      transaction
    );

    // Resolve role and roleId consistently
    let resolvedRole = userData.role || USER_ROLES.ADMIN;
    let resolvedRoleId = userData.roleId || (resolvedRole === USER_ROLES.DRIVER ? 2 : 1);

    if (userData.roleId) {
      resolvedRole = await resolveLegacyRoleFromRoleId(userData.roleId, userData.clientId);
      resolvedRoleId = userData.roleId;
    }

    // Create user
    const user = await userRepository.createUser(
      {
        username: userData.username,
        userid: userData.userid,
        phone: userData.phone,
        clientId: userData.clientId,
        companyId: userData.clientId,
        accountId: account.getDataValue("id"),
        defaultLocationId: userData.defaultLocationId,
        createdById: createdByAccountId,
        role: resolvedRole,
        roleId: resolvedRoleId,
        locationScope: userData.locationScope || (resolvedRole === USER_ROLES.DRIVER ? "location" : "company"),
      } as any,
      transaction
    );

    return user;
  });
};

/**
 * Assigns a location to a user after validation.
 */
export const assignLocationToUser = async (userId: number, locationId: number) => {
  if (!userId || !locationId) {
    throw new Error("User ID and Location ID are required");
  }

  return await withAuditEvent(AUDIT_EVENTS.USER_LOCATION_ASSIGN, async ({ transaction }) => {
    // Get user's existing assigned locations
    const existingLocations = await userRepository.getUserLocations(userId);

    const result = await userRepository.addUserLocation(userId, locationId, transaction);
    if (!result) {
      throw new Error("User or Location not found");
    }

    // If this is the user's first assigned location, make it their default
    if (!existingLocations || existingLocations.length === 0) {
      await userRepository.updateUserDefaultLocation(userId, locationId, { transaction });
    }

    return result;
  });
};

/**
 * Assigns a location to a user after validation.
 */
export const removeLocationToUser = async (userId: number, locationId: number) => {
  if (!userId || !locationId) {
    throw new Error("User ID and Location ID are required");
  }

  return await withAuditEvent(AUDIT_EVENTS.USER_LOCATION_REMOVE, async ({ transaction }) => {
    const result = await userRepository.removeUserLocation(userId, locationId, transaction);
    if (!result) {
      throw new Error("User or Location not found");
    }

    return result;
  });
};

// Authenticate user
const authenticateUser = async (email: string, password: string) => {
  const user: any = await userRepository.getUserByEmail(email);
  if (!user) return null;

  const isMatch = await bcrypt.compare(password, user.password);
  if (!isMatch) return null;

  if (!process.env.JWT_SECRET) {
    throw new Error("env does not exists.");
  }

  const token = jwt.sign(
    {
      id: user.id,
      userid: user.userid,
      email: user.email,
      clientId: user.client?.id,
      role: user.role,
      accountType: "user"
    },
    process.env.JWT_SECRET
  );

  return {
    token,
    user: {
      id: user.id,
      username: user.username,
      email: user.email,
      clientId: user.client?.id,
      role: user.role,
      accountType: "user"
    }
  };
};

// Authenticate client
const authenticateClient = async (email: string, password: string) => {
  const client: any = await findClientByEmail(email);
  if (!client) return null;

  const isMatch = await bcrypt.compare(password, client.password);
  if (!isMatch) return null;

  if (!process.env.JWT_SECRET) {
    throw new Error("env does not exists.");
  }

  const token = jwt.sign(
    {
      id: client.id,
      email: client.email,
      firstName: client.firstName,
      lastName: client.lastName,
      clientId: client.id,
      accountType: "client"
    },
    process.env.JWT_SECRET
  );

  return {
    token,
    user: {
      id: client.id,
      firstName: client.firstName,
      lastName: client.lastName,
      email: client.email,
      accountType: "client"
    }
  };
};

// Login User or Client
export const loginUser = async (email: string, password: string) => {
  // Try to authenticate as user first
  const userResult = await authenticateUser(email, password);
  if (userResult) {
    return userResult;
  }

  // If not a user, try to authenticate as client
  const clientResult = await authenticateClient(email, password);
  if (clientResult) {
    return clientResult;
  }

  // If neither authentication succeeded
  throw new AppError("Invalid credentials", 401);
};

// Get all Users.
export const fetchAllUsers = async (page: number, limit: number, search?: string) => {
  return await userRepository.getAllUsers(page, limit, search);
};

// Update User
export const modifyUser = async (id: number, updateData: any, clientId?: number) => {
  return await withAuditEvent(AUDIT_EVENTS.USER_UPDATE, async ({ transaction }) => {
    const payload = { ...updateData };
    if (payload.roleId !== undefined && payload.roleId !== null) {
      payload.role = await resolveLegacyRoleFromRoleId(Number(payload.roleId), clientId);
    }

    const updatedUser = await userRepository.updateUser(id, payload, transaction);
    if (!updatedUser) throw new AppError("User not found or update failed", 400);
    return updatedUser;
  });
};

// Ger user locations
// Update User
export const userLocations = async (id: number) => {
  const userLocations = await userRepository.getUserLocations(id);
  return userLocations;
};

export const assignDefaultLocation = async (userId: number, locationId: number) => {
  return await withAuditEvent(AUDIT_EVENTS.ACCOUNT_SET_DEFAULT_LOCATION, async ({ transaction }) => {
    // Check if user exists
    const user = await userRepository.findUserById(userId);
    if (!user) {
      throw new AppError("User not found", 400);
    }

    const userHaveLocation = await userRepository.doesUserHaveLocation(locationId, userId);

    if (!userHaveLocation) {
      throw new AppError("User does not have access to this location", 400);
    }

    // Update default location
    const [updated] = await userRepository.updateUserDefaultLocation(userId, locationId, {
      transaction,
      individualHooks: true,
    });

    if (!updated) {
      throw new AppError("Failed to update default location", 400);
    }
    return updated;
  });
};

// Fetch User by ID.
export const fetchUserById = async (userId: number) => {
  const user = await userRepository.findUserById(userId);
  if (!user) {
    throw new AppError("User not found", 400);
  }

  // Convert to plain object and format the response
  const userData = user.get({ plain: true });

  // Ensure we have a clean response structure
  return {
    ...userData,
    client: userData.client ? {
      ...userData.client,
      company: userData.client.company || null
    } : null
  };
};

// Check if user has access to given location.
export const checkUserLocationAccess = async (locationId: number, user: any) => {
  if (user.locationScope === "company" || user.accountType === "client") {
    const location = await locationRepository.getLocationById(locationId, user.clientId);
    if (!location) throw new AppError("Location does not belong to this company", 400);
  } else {
    const userHasLocation = await userRepository.doesUserHaveLocation(Number(locationId), user.id);
    if (!userHasLocation) throw new AppError("User does not have access to given location", 400);
  }
};

// Get user profile
export const getUserProfile = async (userId: number) => {
  const user = (await userRepository.findUserById(userId))?.get({ plain: true });
  if (!user) {
    throw new AppError("User not found", 404);
  }
  return { ...user, userType: 'user' };
};

// Get Users by Client ID
export const getUsersByClientId = async (clientId: number) => {
  const users = await userRepository.getUsersByClientId(clientId);
  const totalUsers = users.length;

  const client = await clientRepository.checkClientExists(clientId);
  if (!client) {
    throw new AppError("Client not found", 404);
  }

  const userLimit = client.getDataValue("userCount");

  return {
    users,
    totalUsers,
    userLimit,
    remainingUsers: userLimit - totalUsers
  };
};

// Get only driver users for a client (used in truck creation form)
export const getDriversByClientId = async (clientId: number) => {
  return userRepository.getAvailableDriversByClientId(clientId);
};