import { describe, expect, it } from 'vitest';
import {
  apiErrorSchema,
  authStateSchema,
  createEmployeeSchema,
  dashboardMetricsSchema,
  dashboardQuerySchema,
  generateInviteSchema,
  inviteResponseSchema,
  invitationSchema,
  manageInviteSchema,
  verifyInviteSchema,
  isoDateSchema,
  moneySchema,
  pageQuerySchema,
  registerSalesmanSchema,
  sanitizeTelemetry,
  telemetryRequestSchema,
  salesmanSchema,
  sessionSchema,
  teamQuerySchema,
  updateEmployeeSchema,
  userSchema,
} from '../index';

const user = {
  username: 'member',
  id: '4e91d304-2f1a-4d95-a044-157cccb92d76',
  tenantId: '6cff938e-28f2-4d6e-91d8-cd243e46493a',
  tenantName: 'Soap Co',
  role: 'admin',
  status: 'active',
  email: 'admin@example.org',
  phone: null,
  createdAt: '2026-12-16T18:30:00.000Z',
};

describe('Common wire values', () => {
  it('requires decimal INR strings, including zero and large paise amounts', () => {
    for (const input of ['0.00', '1.03', '987654321987654321.99'])
      expect(moneySchema.parse(input)).toBe(input);
    for (const input of [1.05, '1', '1.5', '00.50', '-2.00', '1e5', '0.001'])
      expect(moneySchema.safeParse(input).success).toBe(false);
  });

  it('requires UTC dates and validates page bounds', () => {
    expect(isoDateSchema.parse(user.createdAt)).toBe(user.createdAt);
    expect(isoDateSchema.safeParse(new Date()).success).toBe(false);
    expect(isoDateSchema.safeParse('2026-12-17T00:00:00').success).toBe(false);
    expect(pageQuerySchema.parse({ page: '2' })).toEqual({
      page: 2,
      limit: 10,
    });
    expect(pageQuerySchema.safeParse({ limit: '101' }).success).toBe(false);
  });

  it('retains nested field paths and conflict data in errors', () => {
    const body = {
      error: 'Invalid',
      fields: { 'items.0.quantity': ['Must be positive'] },
      current: { version: 3 },
    };
    expect(apiErrorSchema.parse(body)).toEqual(body);
  });
});

describe('Dashboard contract', () => {
  it('keeps the scope fixed and requires exactly four metrics with exact INR and whole counts', () => {
    expect(dashboardQuerySchema.parse({})).toEqual({});
    for (const filters of [{ from: user.createdAt }, { salesmanId: user.id }])
      expect(dashboardQuerySchema.safeParse(filters).success).toBe(false);

    const metrics = {
      totalRevenue: '9007199254740993.01',
      activeSalesmen: 2,
      pendingApprovals: 0,
      totalVisits: 3,
    };
    expect(dashboardMetricsSchema.parse(metrics)).toEqual(metrics);
    for (const invalid of [
      { totalRevenue: 10 },
      { activeSalesmen: -1 },
      { pendingApprovals: 1.5 },
      { totalVisits: undefined },
      { trend: '+5%' },
    ])
      expect(
        dashboardMetricsSchema.safeParse({ ...metrics, ...invalid }).success,
      ).toBe(false);
  });
});

describe('Membership and session contracts', () => {
  it('keeps pending as a filter and restricts edits to access and phone', () => {
    expect(teamQuerySchema.parse({ status: 'pending' }).status).toBe('pending');
    const edit = { submissionId: user.id, phone: '+91 98765 43210' };
    expect(updateEmployeeSchema.parse(edit)).toEqual(edit);
    expect(
      updateEmployeeSchema.parse({ ...edit, phone: null }).phone,
    ).toBeNull();
    for (const extra of [
      { role: 'admin' },
      { status: 'pending' },
      { pendingActivation: false },
      { email: user.email },
      { phone: 'abcdefghijk' },
      { phone: '123 456 78' },
    ])
      expect(
        updateEmployeeSchema.safeParse({ ...edit, ...extra }).success,
      ).toBe(false);
  });

  it('reports how a Salesman joined without exposing a private invitation identifier', () => {
    const { tenantName, ...member } = user;
    const salesman = {
      ...member,
      role: 'salesman',
      pendingActivation: false,
      joinedBy: 'invitation',
    };
    expect(salesmanSchema.parse(salesman)).toEqual(salesman);
    expect(
      salesmanSchema.safeParse({ ...salesman, invitationId: user.id }).success,
    ).toBe(false);
    expect(
      salesmanSchema.safeParse({ ...salesman, role: 'admin' }).success,
    ).toBe(false);
  });

  it.each(['admin', 'salesman'])(
    'rejects a %s role in member and invitation inputs',
    (role) => {
      const username = 'employee';
      const email = 'employee@example.org';
      expect(
        createEmployeeSchema.safeParse({ username, email, role }).success,
      ).toBe(false);
      expect(generateInviteSchema.safeParse({ email, role }).success).toBe(
        false,
      );
      expect(
        manageInviteSchema.safeParse({ submissionId: user.id, role }).success,
      ).toBe(false);
      expect(
        registerSalesmanSchema.safeParse({
          username,
          token: 'x'.repeat(43),
          role,
        }).success,
      ).toBe(false);
    },
  );

  it('keeps the one-time link out of invitation listings', () => {
    const token = 'x'.repeat(43);
    const reply = {
      id: user.id,
      email: user.email,
      expiresAt: user.createdAt,
      inviteUrl: 'https://test.example.org/invite#' + token,
    };
    expect(inviteResponseSchema.parse(reply)).toEqual(reply);
    expect(invitationSchema.safeParse(reply).success).toBe(false);
    expect(verifyInviteSchema.safeParse({ token }).success).toBe(true);
    expect(verifyInviteSchema.safeParse({ token: 'not-a-token' }).success).toBe(
      false,
    );
    expect(generateInviteSchema.safeParse({}).success).toBe(false);
    expect(manageInviteSchema.safeParse({}).success).toBe(false);
    expect(
      manageInviteSchema.safeParse({ submissionId: user.id }).success,
    ).toBe(true);
  });

  it('requires the verified identity on an unbound session without granting a member profile', () => {
    const error = { error: 'Membership required', code: 'MEMBERSHIP_REQUIRED' };
    const state = { status: 'membershipRequired', identityId: user.id };
    expect(
      apiErrorSchema.parse({ ...error, identityId: user.id }),
    ).toMatchObject(error);
    expect(apiErrorSchema.safeParse(error).success).toBe(false);
    expect(
      apiErrorSchema.safeParse({ ...error, identityId: user.email }).success,
    ).toBe(false);
    expect(
      apiErrorSchema.safeParse({ error: 'Other', identityId: user.id }).success,
    ).toBe(false);
    expect(authStateSchema.parse(state)).toEqual(state);
    expect(
      authStateSchema.safeParse({ status: 'membershipRequired' }).success,
    ).toBe(false);
    expect(authStateSchema.safeParse({ ...state, user }).success).toBe(false);
  });

  it('keeps credentials and inactive members out of the authorized profile', () => {
    expect(userSchema.safeParse({ ...user, email: null }).success).toBe(false);
    expect(userSchema.safeParse({ ...user, tokenVersion: 3 }).success).toBe(
      false,
    );
    expect(
      sessionSchema.safeParse({ user, expiresAt: user.createdAt }).success,
    ).toBe(true);
    expect(
      sessionSchema.safeParse({
        user: { ...user, status: 'inactive' },
        expiresAt: user.createdAt,
      }).success,
    ).toBe(false);
    expect(
      authStateSchema.safeParse({ status: 'signedIn', user }).success,
    ).toBe(true);
    expect(authStateSchema.safeParse({ status: 'signedIn' }).success).toBe(
      false,
    );
    expect(authStateSchema.safeParse({ status: 'offline', user }).success).toBe(
      false,
    );
  });
});

describe('Umami payload allowlist', () => {
  const privateData = {
    email: 'admin@example.org',
    phone: '+919876543210',
    token: 'credential',
    gps: [12, 73],
    order: { total: '985.00' },
    url: 'https://example.org/private',
    photo: 'file://private',
    error: new Error('Private message'),
    stack: 'includes private details',
  };

  it('projects only approved event and diagnostic fields', () => {
    const submission = { event: 'order_submission', outcome: 'success' };
    const diagnostic = {
      event: 'app_error',
      component: 'orders',
      category: 'network',
      kind: 'UnhandledError',
      release: '1.0.0',
    };
    expect(sanitizeTelemetry({ ...submission, ...privateData })).toEqual(
      submission,
    );
    expect(sanitizeTelemetry({ ...diagnostic, ...privateData })).toEqual(
      diagnostic,
    );
  });

  it('keeps only a random salt, platform and bounded diagnostic fields', () => {
    const frame = { line: 1, column: 1234567 };
    const report = {
      event: 'app_error',
      component: 'app',
      category: 'render',
      kind: 'RenderError',
      release: '1.0.0',
      frames: [frame],
    };
    const envelope = {
      salt: '4e91d304-2f1a-4d95-a044-157cccb92d76',
      platform: 'web',
      report,
    };
    expect(
      telemetryRequestSchema.parse({
        ...envelope,
        ...privateData,
        report: {
          ...report,
          ...privateData,
          frames: [{ ...frame, ...privateData }],
        },
      }),
    ).toEqual(envelope);
    for (const extra of [
      { salt: privateData.email },
      { platform: privateData.url },
      { report: { ...report, kind: privateData.token } },
      { report: { ...report, release: privateData.url } },
      { report: { ...report, frames: Array(25).fill(frame) } },
      ...[-1, 0.5, 100_000_000, '12'].map((line) => ({
        report: { ...report, frames: [{ ...frame, line }] },
      })),
    ]) {
      expect(
        telemetryRequestSchema.safeParse({ ...envelope, ...extra }).success,
      ).toBe(false);
    }
  });

  it('ignores unknown events and arbitrary values in allowed fields without throwing', () => {
    expect(
      sanitizeTelemetry({ event: 'order:private', outcome: 'success' }),
    ).toBeNull();
    expect(
      sanitizeTelemetry({ event: 'shop_review', outcome: privateData.url }),
    ).toBeNull();
    expect(
      sanitizeTelemetry({
        event: 'app_error',
        component: 'orders',
        category: privateData.email,
        kind: 'UnhandledError',
        release: '1.0.0',
      }),
    ).toBeNull();
    expect(sanitizeTelemetry(null)).toBeNull();
  });
});
