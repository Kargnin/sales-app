import { z } from 'zod';
import { UserRole, UserStatus } from '../types/enums';
import {
  entityIdSchema,
  isoDateSchema,
  listQuery,
  paginationSchema,
  submissionSchema,
  tenantClosureSchema,
} from './common.schemas';

const phone = z
  .string()
  .trim()
  .max(20, 'Phone number cannot exceed 20 digits')
  .regex(/^\+?[0-9 ()-]+$/, 'Enter a valid phone number')
  .refine(
    (value) => value.replace(/\D/g, '').length >= 10,
    'Phone number must be at least 10 digits',
  );
const email = z
  .string()
  .trim()
  .email('Invalid email address')
  .max(255)
  .toLowerCase();
const registration = z
  .object({
    username: z
      .string()
      .trim()
      .min(3, 'Username must be at least 3 characters')
      .max(100),
    phone: z.preprocess(
      (value) => (value === '' ? undefined : value),
      phone.optional(),
    ),
  })
  .strict();

// Only the Admin names a recipient. Signup and acceptance use the verified
// address on the live provider session and never accept an identity or role.
export const createEmployeeSchema = registration.extend({ email });
export type CreateEmployeeInput = z.infer<typeof createEmployeeSchema>;
export const createEmployeeCommandSchema = createEmployeeSchema.extend(
  submissionSchema.shape,
);
export type CreateEmployeeCommand = z.infer<typeof createEmployeeCommandSchema>;
export const registerBusinessSchema = registration.extend({
  businessName: z
    .string()
    .trim()
    .min(2, 'Business name must be at least 2 characters')
    .max(255),
});
export type RegisterBusinessInput = z.infer<typeof registerBusinessSchema>;

export const generateInviteSchema = z.object({ email }).strict();
export const generateInviteCommandSchema = generateInviteSchema.extend(
  submissionSchema.shape,
);
export const manageInviteSchema = submissionSchema;
export const invitationSchema = z
  .object({
    id: entityIdSchema,
    email,
    expiresAt: isoDateSchema,
  })
  .strict();
export type Invitation = z.infer<typeof invitationSchema>;
export const inviteResponseSchema = invitationSchema.extend({
  inviteUrl: z
    .string()
    .url()
    .regex(/^https?:\/\/[^/]+\/invite#[\w-]{43}$/),
});
export const verifyInviteSchema = z
  .object({
    token: z.string().regex(/^[\w-]{43}$/, 'Invalid invitation token'),
  })
  .strict();
export const verifiedInviteSchema = z
  .object({
    tenantId: entityIdSchema,
    tenantName: z.string().min(1),
    role: z.literal(UserRole.SALESMAN),
  })
  .strict();
export const registerSalesmanSchema = registration.extend(
  verifyInviteSchema.shape,
);
export type RegisterSalesmanInput = z.infer<typeof registerSalesmanSchema>;

export const updateProfileSchema = submissionSchema.extend({
  phone: phone.nullable(),
});
export const updateEmployeeSchema = submissionSchema
  .extend({
    status: z.nativeEnum(UserStatus).optional(),
    phone: phone.nullable().optional(),
  })
  .refine(
    ({ status, phone }) => status !== undefined || phone !== undefined,
    'Provide an employee edit',
  );
export type UpdateEmployeeInput = z.infer<typeof updateEmployeeSchema>;

export const offboardSalesmanSchema = submissionSchema.extend({
  confirm: z.literal(true),
});
export const requestClosureSchema = submissionSchema.extend({
  confirm: z.literal(true),
});
export const cancelClosureSchema = submissionSchema.extend({
  closureId: entityIdSchema,
});
export type OffboardSalesmanInput = z.infer<typeof offboardSalesmanSchema>;
export type RequestClosureInput = z.infer<typeof requestClosureSchema>;
export type CancelClosureInput = z.infer<typeof cancelClosureSchema>;

export const memberSchema = z
  .object({
    id: entityIdSchema,
    tenantId: entityIdSchema,
    username: z.string().min(1),
    email,
    phone: phone.nullable(),
    role: z.nativeEnum(UserRole),
    status: z.nativeEnum(UserStatus),
    createdAt: isoDateSchema,
  })
  .strict();
export type Member = z.infer<typeof memberSchema>;

export const salesmanSchema = memberSchema.extend({
  role: z.literal(UserRole.SALESMAN),
  pendingActivation: z.boolean(),
  joinedBy: z.enum(['direct', 'invitation']),
});
export type Salesman = z.infer<typeof salesmanSchema>;
export const teamQuerySchema = listQuery({
  search: z.string().trim().max(100).optional(),
  status: z.enum(['active', 'pending', 'inactive']).optional(),
});
export type TeamQuery = z.infer<typeof teamQuerySchema>;
export const RECENT_EXPIRED_INVITATIONS = 10;
const count = z.number().int().nonnegative();
export const teamSchema = z
  .object({
    admin: memberSchema.extend({
      role: z.literal(UserRole.ADMIN),
      status: z.literal(UserStatus.ACTIVE),
    }),
    salesmen: z.array(salesmanSchema),
    invitations: z.array(invitationSchema),
    expiredInvitations: z
      .array(invitationSchema)
      .max(RECENT_EXPIRED_INVITATIONS),
    counts: z
      .object({ active: count, pending: count, inactive: count })
      .strict(),
    maxSalesmen: z.number().int().positive(),
    remainingSeats: count,
    pagination: paginationSchema,
  })
  .strict();
export type Team = z.infer<typeof teamSchema>;

export const userSchema = memberSchema.extend({
  tenantName: z.string().min(1),
  status: z.literal(UserStatus.ACTIVE),
});
export type User = z.infer<typeof userSchema>;

export const authProviderSchema = z.enum(['google', 'apple']);
export const accountSecuritySchema = z
  .object({
    user: userSchema,
    provider: authProviderSchema,
    signedInAt: isoDateSchema,
    expiresAt: isoDateSchema,
    otherSessionCount: z.number().int().nonnegative(),
  })
  .strict();
export type AccountSecurity = z.infer<typeof accountSecuritySchema>;

// The only optional profile is a local development run with real Google OAuth.
// Neither missing Apple credentials nor a demo project selects it implicitly.
export function isGoogleLocalProfile(settings: {
  profile: string | undefined;
  development: boolean;
  apiUrl: string | undefined;
  projectId: string | undefined;
  authHost: string | undefined;
  dbHost: string | undefined;
}) {
  if (settings.profile === undefined) return false;
  const loopback = /^127\.0\.0\.1:\d+$/;
  if (
    settings.profile !== 'google-local' ||
    !settings.development ||
    settings.apiUrl !== 'http://localhost:3001' ||
    settings.projectId !== 'demo-sales-app' ||
    !settings.authHost ||
    !loopback.test(settings.authHost) ||
    !settings.dbHost ||
    !loopback.test(settings.dbHost)
  )
    throw new Error(
      'The google-local auth profile requires development mode, http://localhost:3001 and both demo-sales-app emulators on loopback.',
    );
  return true;
}

export const firebaseTokenSchema = z
  .object({ token: z.string().min(1) })
  .strict();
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
  z
    .object({
      status: z.literal('membershipRequired'),
      identityId: entityIdSchema,
    })
    .strict(),
  z
    .object({
      status: z.literal('tenantClosing'),
      identityId: entityIdSchema,
      closure: tenantClosureSchema,
    })
    .strict(),
  z.object({ status: z.literal('signedIn'), user: userSchema }).strict(),
]);
export type AuthState = z.infer<typeof authStateSchema>;
