import { z } from 'zod';
import { optionalPhoneSchema, requiredPhoneSchema } from './phone.validator';

export const createLocationSchema = z.object({
    locationName: z.string({
        required_error: 'Location name is required',
        invalid_type_error: 'Location name must be a string',
    }).min(1, 'Location name cannot be empty'),

    locationCode: z.string({
        required_error: 'Location code is required',
        invalid_type_error: 'Location code must be a string',
    }).min(1, 'Location code cannot be empty')
        .max(10, 'Location code must be less than 10 characters'),

    contactName: z.string({
        required_error: 'Contact name is required',
        invalid_type_error: 'Contact name must be a string',
    }).min(1, 'Contact name cannot be empty'),

    contactNumber: requiredPhoneSchema('Contact number'),

    contactMail: z.string({
        required_error: 'Contact email is required',
        invalid_type_error: 'Contact email must be a string',
    }).email('Invalid email format'),

    address: z.string({
        required_error: 'Address is required',
        invalid_type_error: 'Address must be a string',
    }).min(1, 'Address cannot be empty'),

    addressLine: z.string({
        invalid_type_error: 'Address line must be a string',
    }).optional(),

    lat: z.number({
        invalid_type_error: 'Latitude must be a number',
    }).optional(),

    long: z.number({
        invalid_type_error: 'Longitude must be a number',
    }).optional(),

    status: z.enum(['active', 'inactive'], {
        invalid_type_error: 'Status must be either "active" or "inactive"',
    }).optional(),
});

export type CreateLocationInput = z.infer<typeof createLocationSchema>;

export const updateLocationSchema = z.object({
    contactName: z.preprocess(
        (val) => (typeof val === 'string' ? val.trim() : val),
        z.string({
            invalid_type_error: 'Contact name must be a string',
        }).min(1, 'Contact name cannot be empty')
    ).optional(),

    contactNumber: optionalPhoneSchema('Contact number'),

    contactMail: z.preprocess(
        (val) => (typeof val === 'string' ? val.trim() : val),
        z.string({
            invalid_type_error: 'Contact email must be a string',
        }).email('Invalid email format')
    ).optional(),
}).strict('Location code, name, address, and map coordinates cannot be modified');

export type UpdateLocationInput = z.infer<typeof updateLocationSchema>;


