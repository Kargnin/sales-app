import { z } from 'zod';
import { UserRole, UserStatus } from '../types/enums';
import {
  entityIdSchema,
  isoDateSchema,
  paginationSchema,
} from './common.schemas';

const emptyToUndefined = (val: unknown) => (val === '' ? undefined : val);
const phone = z
  .string()
  .trim()
  .min(10, 'Phone number must be at least 10 digits')
  .max(20, 'Phone number cannot exceed 20 digits');
const email = z.string().trim().email('Invalid email address').max(255);
const password = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128);

export const createEmployeeSchema = z
  .object({
    username: z
      .string()
      .trim()
      .min(3, 'Username must be at least 3 characters')
      .max(100),
    email: z.preprocess(emptyToUndefined, email.optional()),
    phone: z.preprocess(emptyToUndefined, phone.optional()),
    password,
  })
  .strict();
export type CreateEmployeeInput = z.infer<typeof createEmployeeSchema>;

export const registerBusinessSchema = createEmployeeSchema.extend({
  businessName: z
    .string()
    .trim()
    .min(2, 'Business name must be at least 2 characters')
    .max(255),
  email,
});
export type RegisterBusinessInput = z.infer<typeof registerBusinessSchema>;

export const loginSchema = z
  .object({
    username: z.string().min(1, 'Username or email is required'),
    password: z.string().min(1, 'Password is required'),
  })
  .strict();
export type LoginInput = z.infer<typeof loginSchema>;

export const generateInviteSchema = z.object({}).strict().optional();
export const inviteResponseSchema = z
  .object({ inviteToken: z.string().min(1) })
  .strict();
export const verifyInviteSchema = z
  .object({ token: z.string().min(1, 'Invite token is required') })
  .strict();
export const verifiedInviteSchema = z
  .object({
    tenantId: entityIdSchema,
    tenantName: z.string().min(1),
    role: z.literal(UserRole.SALESMAN),
  })
  .strict();

export const registerSalesmanSchema = createEmployeeSchema.extend(
  verifyInviteSchema.shape,
);
export type RegisterSalesmanInput = z.infer<typeof registerSalesmanSchema>;

export const resetPasswordSchema = z
  .object({
    email: z.string().email('Enter a valid email address'),
  })
  .strict();
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

export const updateProfileSchema = z
  .object({
    phone: phone.nullable().optional(),
    currentPassword: z.string().optional(),
    newPassword: password.optional(),
  })
  .strict();

export const updateEmployeeSchema = z
  .object({
    status: z.nativeEnum(UserStatus).optional(),
    phone: phone.nullable().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'Provide an employee edit');

export const memberSchema = z
  .object({
    id: entityIdSchema,
    tenantId: entityIdSchema,
    username: z.string().min(1),
    email: email.nullable(),
    phone: phone.nullable(),
    role: z.nativeEnum(UserRole),
    status: z.nativeEnum(UserStatus),
    createdAt: isoDateSchema,
  })
  .strict();
export type Member = z.infer<typeof memberSchema>;

export const salesmanSchema = memberSchema.extend({
  role: z.literal(UserRole.SALESMAN),
});
export const teamSchema = z
  .object({
    admin: memberSchema.extend({
      role: z.literal(UserRole.ADMIN),
      status: z.literal(UserStatus.ACTIVE),
    }),
    salesmen: z.array(salesmanSchema),
    pagination: paginationSchema,
  })
  .strict();
export type Team = z.infer<typeof teamSchema>;

export const userSchema = memberSchema.extend({
  tenantName: z.string().min(1),
  status: z.literal(UserStatus.ACTIVE),
});
export type User = z.infer<typeof userSchema>;

export const refreshSchema = z
  .object({ refreshToken: z.string().min(1) })
  .strict();
export const tokenPairSchema = refreshSchema.extend({
  accessToken: z.string().min(1),
});
export const loginResponseSchema = tokenPairSchema.extend({ user: userSchema });
export type LoginResponse = z.infer<typeof loginResponseSchema>;
export const logoutResponseSchema = z
  .object({ message: z.string().min(1) })
  .strict();

// Provider and session metadata are distinct from credentials and Firebase grants.
export const authProviderSchema = z.enum(['google', 'apple']);
export const sessionSchema = z
  .object({
    user: userSchema,
    expiresAt: isoDateSchema,
  })
  .strict();

// An offline hydration cannot establish access or discard the saved session.
export const authStateSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('loading') }).strict(),
  z.object({ status: z.literal('signedOut') }).strict(),
  z.object({ status: z.literal('offline') }).strict(),
  z.object({ status: z.literal('signedIn'), user: userSchema }).strict(),
]);
export type AuthState = z.infer<typeof authStateSchema>;
