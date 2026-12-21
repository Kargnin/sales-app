import { randomUUID } from 'node:crypto';
import {
  adminOrderDetailSchema,
  inviteResponseSchema,
  orderReceiptSchema,
  salesmanOrderDetailSchema,
  shopReviewSchema,
  shopSubmissionListSchema,
  userSchema,
} from '@sales-app/shared';
import request from 'supertest';
import { it, expect } from 'vitest';
import { config } from '../config.js';
import { db } from '../db/connection.js';
import { openClient } from './helpers/browser.js';
import {
  createOrder,
  createProduct,
  createShop,
  orderBody,
  registerAdmin,
  registerSalesman,
  signIn,
  missingEvidence,
  shopInput,
} from './helpers/fixtures.js';
import { app } from './helpers/http.js';

const web = config.PUBLIC_APP_ORIGIN;
const api = config.BETTER_AUTH_URL;
type Client = Awaited<ReturnType<typeof openClient>>;

async function copyStatusLinkTwice(client: Client, shareUrl: string | null) {
  expect(shareUrl?.startsWith(web + '/order#')).toBe(true);
  for (let copy = 0; copy < 2; copy++) {
    await client.page.evaluate(() => navigator.clipboard.writeText(''));
    await client.click('Copy status link');
    await client.see('Status link copied.');
    // Avoid printing a private status link on mismatch.
    expect((await client.clipboard()) === shareUrl).toBe(true);
  }
}

async function registerAndRecover(provider: 'google' | 'apple') {
  const admin = await openClient(provider);
  const { page, button, click, see, nav, fill } = admin;
  const providerName = provider === 'google' ? 'Google' : 'Apple';
  const login = 'Continue with ' + providerName;

  await click(login);
  await fill('Business name', 'Prakash Soap');
  await fill('Username', 'anika_' + randomUUID().slice(0, 8));
  await click('Create business');
  await see('No orders yet');
  const currentUser = async () =>
    userSchema.parse(
      await (await page.request.get(api + '/api/users/me')).json(),
    );
  const { id, tenantId } = await currentUser();

  await nav('Profile & settings');
  await see(providerName + ' account');
  await click('Sign out on this device');
  await click('Confirm sign-out');
  await button(login).waitFor();
  expect((await page.request.get(api + '/api/users/me')).status()).toBe(401);
  await click(login);
  await see('Order value');
  expect(await currentUser()).toMatchObject({ id, tenantId, role: 'admin' });
  return admin;
}

it('Google sign-in through Shop and Product setup to a refunded phone Order', async () => {
  const admin = await registerAndRecover('google');
  const { page, button, click, see, nav, fill } = admin;

  await nav('Shops');
  await see('0 shops');
  await click('Register New Shop');
  await fill('Shop name', 'Mango Store');
  await fill('Primary phone', '+919876543210');
  await click('Continue');
  await fill('Address (optional)', 'Green Road');
  await fill('Latitude', '19.01');
  await fill('Longitude', '72.89');
  expect(await button(/pick on map/i).count()).toBe(0);
  await click('Submit');
  await click('View shop');
  await see('Green Road');
  await see('19.01, 72.89');
  await see('Manual pin · Revision 1');
  await see('Awaiting confirmation · Untrusted');
  const [popup] = await Promise.all([
    page.context().waitForEvent('page'),
    click('Open in Maps'),
  ]);
  await popup.waitForURL(
    'https://www.google.com/maps/search/?api=1&query=19.01,72.89',
  );
  await popup.close();
  await click('Edit shop');
  await fill('Shop name', 'Mango Market');
  await click('Save changes');
  await see('Mango Market');
  await click('Archive shop');
  await click('Confirm archive');
  await click('Restore shop');
  await click('Confirm restore');
  await button('Archive shop').waitFor();
  await click('Back');
  await fill('Search by name', 'Unlisted');
  await see('0 shops');
  await fill('Search by name', 'Mango');
  await button(/^Shop Mango Market/).waitFor();
  expect(await button(/switch to map view/i).count()).toBe(0);
  expect(
    await page
      .getByText(/map preview|map unavailable|map coming soon/i)
      .count(),
  ).toBe(0);

  await nav('Product Catalog');
  await click('Add Product');
  await fill('Product name', 'Neem soap');
  await fill('Selling price (INR)', '25.50');
  await click('Add Product');
  await click('View product');
  await click('Edit Product');
  await fill('Selling price (INR)', '25.75');
  await click('Save Changes');
  await see('₹25.75');
  await click('Archive product');
  await click('Confirm archive');
  await click('Restore product');
  await click('Confirm restore');
  await button('Edit Product').waitFor();

  await nav('Orders');
  await click('New Order');
  await click(/^Select Mango Market/);
  await click('Phone');
  await click('Increase Neem soap');
  await click('Increase Neem soap');
  await click('Review order');
  await button('Place order').waitFor();
  expect(await button('Copy status link').count()).toBe(0);
  await click('Place order');
  await button('Copy status link').waitFor();

  // Inspect the acknowledged Order through this browser's authenticated API.
  const orderUrl = api + '/api' + new URL(page.url()).pathname;
  const order = async () =>
    adminOrderDetailSchema.parse(
      await (await page.request.get(orderUrl)).json(),
    );
  const before = await order();
  expect(before.totalAmount).toBe('51.50');
  await click('Preview and print');
  await see('Not a tax invoice');
  await click('Close');
  await copyStatusLinkTwice(admin, before.shareUrl);
  const after = await order();
  expect(after.version).toBe(before.version);
  expect(after.cancellationWindowExpiresAt).toBe(
    before.cancellationWindowExpiresAt,
  );

  await click('Start preparing');
  await click('Confirm preparation');
  await see('Preparation started.');
  await click('Record payment');
  await fill('Amount (INR)', '21.50');
  await page.getByRole('radio', { name: 'UPI' }).click();
  await click('Save payment');
  await see('Partially paid');
  await click(/^Correct payment of ₹21.50/);
  await fill('Corrected amount (INR)', '20.50');
  await fill('Reason', 'Transcription error');
  await click('Save correction');
  await see(/Payment corrected.*Outstanding ₹31.00/);

  await click('Cancel order');
  await fill('Reason', 'Incorrect quantity');
  await click('Confirm cancellation');
  await see('Due back · ₹20.50');
  await click('Record refund');
  await page.getByRole('radio', { name: 'Cash' }).click();
  await click('Save refund');
  await see('Refunded · ₹20.50');
  await page.reload();
  await see('Refunded · ₹20.50');
  expect(await button(/^Correct payment/).count()).toBe(0);
});

async function inviteSalesman(admin: Client) {
  const { nav, click, fill, see, clipboard } = admin;
  const email = randomUUID() + '@example.org';
  await nav('Team Management');
  await click('Add Salesman');
  await fill('Google or Apple account email', email);
  await click('Create invitation link');
  await click('Copy invitation link');
  await see('Invitation link copied.');
  const invitation = new URL(await clipboard());
  expect(invitation.origin).toBe(web);
  await click('Done');
  return { email, inviteUrl: invitation.href };
}

it('Apple sign-in through invitation, Shop and Visit review, deactivation and expiry', async () => {
  const admin = await registerAndRecover('apple');
  const { page, button, click, see, nav, fill } = admin;
  const { email, inviteUrl } = await inviteSalesman(admin);

  // This journey stays in the Admin browser. The Salesman acts through the API.
  const cookie = await signIn(email);
  const post = (path: string, body: object) =>
    request(app)
      .post(path)
      .set('Cookie', cookie)
      .send({ submissionId: randomUUID(), ...body });
  const username = 'seller_' + randomUUID().slice(0, 8);
  await request(app)
    .post('/auth/register-salesman')
    .set('Cookie', cookie)
    .send({ token: new URL(inviteUrl).hash.slice(1), username })
    .expect(201);
  const { body: shop } = await post('/api/shops', {
    ...shopInput,
    name: 'North Store',
  }).expect(201);

  await nav('Dashboard');
  await see('Order value');
  await page.reload();
  await click('Notifications, 1 unread');
  await click('Mark as read');
  await button('Mark as read').waitFor({ state: 'hidden' });
  await click('Review shop');
  await click('Approve');
  await click('Confirm approval');
  await see('Shop approved.');

  await post('/api/shops', {
    ...shopInput,
    name: 'South Store',
    primaryPhone: '+919876543211',
  }).expect(201);
  await click('Back');
  await click('Back');
  await click('Shops awaiting approval, 1');
  await click('Review South Store');
  await click('Reject');
  await fill('Rejection reason', 'Wrong address');
  await click('Confirm rejection');
  await see('Shop rejected.');

  const { body: visit } = await post('/api/visits', {
    ...missingEvidence,
    shopId: shop.id,
  }).expect(201);
  await post('/api/visits/' + visit.id + '/complete', {}).expect(200);
  await click('Back');
  await click('Back');
  await nav('Visit history');
  await click('Review queue');
  await click(/^View visit at North Store/);
  await see('Missing GPS readings');
  await see('Camera permission denied');
  await click('Accept visit');
  await fill('Reason', 'Retailer confirmed by phone');
  await click('Confirm acceptance');
  await see('Visit accepted by Admin.');

  await click('View Salesman');
  await see(username);
  await click('Deactivate Salesman');
  await click('Confirm deactivation');
  await button('Activate Salesman').waitFor();
  await request(app).get('/api/users/me').set('Cookie', cookie).expect(401);

  // Expire the browser's real session in the emulator without changing the cookie.
  const { session } = await (
    await page.request.get(api + '/api/auth/get-session')
  ).json();
  await db
    .doc('sessions/' + session.id)
    .update({ expiresAt: new Date(Date.now() - 1000) });
  await page.reload();
  await button('Continue with Apple').waitFor();
});

it('Invited Salesman sign-in, Admin denial, connection recovery and sign-out', async () => {
  const admin = await registerAdmin();
  const email = randomUUID() + '@example.org';
  const { body } = await request(app)
    .post('/api/users/generate-invite')
    .set('Cookie', admin.cookie)
    .send({ submissionId: randomUUID(), email })
    .expect(200);
  const invitation = inviteResponseSchema.parse(body);
  expect(new URL(invitation.inviteUrl).origin).toBe(web);
  const { page, see, click, fill, button } = await openClient(
    'google',
    invitation,
  );
  const adminRequests: string[] = [];
  const visitBadgeUsers = new Set<string>();
  const personalRoutes = new Set([
    'GET /api/dashboard/metrics',
    'GET /api/users/me/security',
    'PATCH /api/users/me',
    'POST /api/users/me/revoke-other-sessions',
  ]);
  const personalRequests = new Set<string>();
  const personalUsers = new Set<string>();
  page.on('request', (request) => {
    const { origin, pathname, search, searchParams } = new URL(request.url());
    if (origin !== api) return;
    const route = request.method() + ' ' + pathname;
    // Initial identity resolution cannot yet include an expected User.
    if (!search && route === 'GET /api/users/me') return;
    if (!search && personalRoutes.has(route)) {
      personalRequests.add(route);
      personalUsers.add(request.headers()['x-expected-user']);
      return;
    }
    // The field tabs read the Salesman's own unfinished Visit count.
    if (request.method() === 'GET' && pathname === '/api/visits/sessions') {
      visitBadgeUsers.add(request.headers()['x-expected-user']);
      return;
    }
    if (
      /^\/api\/(dashboard|users|tenant|visits)(\/|$)/.test(pathname) ||
      (pathname === '/api/shops' &&
        searchParams.get('approvalStatus') === 'pending_approval')
    )
      adminRequests.push(pathname);
  });

  await see('Join your team');
  await click('Continue with Google');
  await see('Join Sales');
  const username = 'seller_' + randomUUID().slice(0, 8);
  await fill('Username', username);
  await click('Accept invitation');
  const shops = button('Available Shops');
  await shops.waitFor();
  const user = userSchema.parse(
    await (await page.request.get(api + '/api/users/me')).json(),
  );
  expect(user).toMatchObject({
    role: 'salesman',
    tenantId: admin.tenantId,
    email,
    username,
  });
  expect(await page.getByText('Dashboard', { exact: true }).count()).toBe(0);

  for (const path of [
    '/dashboard',
    '/team',
    '/shops/new',
    '/shop-approvals',
    '/visits',
  ]) {
    await page.goto(web + path);
    await see('Access denied');
    await click('Go to home');
    await shops.waitFor();
  }

  // One failed identity read must hide protected screens and preserve the session.
  await page.route(
    api + '/api/users/me',
    (route) => route.abort('internetdisconnected'),
    { times: 1 },
  );
  await page.reload();
  await see('Can’t verify your session');
  expect(await shops.count()).toBe(0);
  expect(await button('Continue with Google').count()).toBe(0);
  await click('Try again');
  await see('No available shops yet');
  await button('Notifications, 0 unread').waitFor();
  await page.context().setOffline(true);
  await see('You’re offline. Reconnect to refresh shops.');
  expect(await button('Refresh shops').isDisabled()).toBe(true);
  expect(await button('Register shop').isDisabled()).toBe(true);
  await page.context().setOffline(false);
  await see('No available shops yet');

  // A real review creates an unread notification for this Salesman.
  const response = await page.request.post(api + '/api/shops', {
    data: { submissionId: randomUUID(), ...shopInput },
  });
  expect(response.status()).toBe(201);
  const shop = await response.json();
  await request(app)
    .post('/api/shops/' + shop.id + '/approve')
    .set('Cookie', admin.cookie)
    .send({ submissionId: randomUUID(), expectedVersion: shop.version })
    .expect(200);
  await page.reload();
  await click('Notifications, 1 unread');
  await see('1 unread');
  expect(await button('Review shop').count()).toBe(0);
  await click('View shop');
  await page.waitForURL(
    web + '/field/shops/' + shop.id + '?source=submissions',
  );
  await button('Call Corner Store').waitFor();
  await click('Back');
  await see('1 unread');
  await page.route('**/api/notifications/*/read', (route) => route.abort(), {
    times: 1,
  });
  await click('Mark as read');
  await see('Couldn’t confirm the read status. Try again.');
  await see('1 unread');
  await click('Retry');
  await see('0 unread');

  await click('Back');
  await click('My Submissions');
  await button(/^Shop Corner Store, Approved/).waitFor();
  const otherSession = await signIn(email);
  await click('Open my account');
  await see('Salesman · Active');
  await see('Google account');
  await see('1 other active session');
  expect(
    await button(
      /Save timeout|Close business|Manage team|Help|Support/i,
    ).count(),
  ).toBe(0);
  const phone = '+919876543211';
  await fill('Phone number (optional)', phone);
  await page.context().setOffline(true);
  await see(/You’re offline. Reconnect to refresh your account/);
  for (const label of [
    'Refresh account',
    'Save phone number',
    'Sign out other sessions',
  ])
    expect(await button(label).isDisabled()).toBe(true);
  await page.context().setOffline(false);
  await click('Save phone number');
  await see('Phone number updated.');
  await click('Sign out other sessions');
  await click('Confirm and sign out others');
  await see('No other active sessions.');
  await request(app)
    .get('/api/users/me')
    .set('Cookie', otherSession)
    .expect(401);
  expect(
    userSchema.parse(
      await (await page.request.get(api + '/api/users/me')).json(),
    ),
  ).toMatchObject({ id: user.id, phone, role: 'salesman' });
  await click('Sign out on this device');
  await click('Confirm sign-out');
  await button('Continue with Google').waitFor();
  expect((await page.request.get(api + '/api/users/me')).status()).toBe(401);
  await click('Continue with Google');
  await shops.waitFor();
  await button('Notifications, 0 unread').waitFor();
  await request(app)
    .patch('/api/users/' + user.id)
    .set('Cookie', admin.cookie)
    .send({ submissionId: randomUUID(), status: 'inactive' })
    .expect(200);
  await click('Notifications, 0 unread');
  await see('Your session is no longer active. Please sign in again.');
  await button('Continue with Google').waitFor();
  expect(await shops.count()).toBe(0);
  expect(adminRequests).toEqual([]);
  expect([...visitBadgeUsers]).toEqual([user.id]);
  expect(personalRequests).toEqual(personalRoutes);
  expect([...personalUsers]).toEqual([user.id]);
});

it('Salesman sees shared approved Shops and only their own non-archived submissions', async () => {
  const admin = await registerAdmin();
  const registrant = await registerSalesman(admin);
  const colleague = await registerSalesman(admin);
  const shared = await createShop(registrant, 'Corner Store');
  await createShop(registrant, 'Private Store');
  const archived = await createShop(colleague, 'Closed Store');
  const rejected = await createShop(colleague, 'Dairy Market');
  await createShop(colleague, 'East Market');
  const change = (id: string, action: 'approve' | 'archive' | 'reject') =>
    request(app)
      .post('/api/shops/' + id + '/' + action)
      .set('Cookie', admin.cookie)
      .send({
        submissionId: randomUUID(),
        expectedVersion: action === 'archive' ? 2 : 1,
        ...(action === 'reject' && { reason: 'Correct the phone number' }),
      })
      .expect(200);
  await change(shared.id, 'approve');
  await change(archived.id, 'approve');
  await change(archived.id, 'archive');
  await change(rejected.id, 'reject');

  // Admin sales and a colleague's pending Shop must not inflate the field totals.
  const product = await createProduct(admin);
  await createOrder(admin, shared.id, product.id, 2);
  const { body: visit } = await request(app)
    .post('/api/visits')
    .set('Cookie', colleague.cookie)
    .send({ submissionId: randomUUID(), shopId: shared.id, ...missingEvidence })
    .expect(201);
  const { body: order } = await request(app)
    .post('/api/orders')
    .set('Cookie', colleague.cookie)
    .send({
      ...orderBody(shared.id, product.id),
      intakeMethod: 'in_person',
      visitId: visit.id,
    })
    .expect(201);
  await request(app)
    .post('/api/visits/' + visit.id + '/review')
    .set('Cookie', admin.cookie)
    .send({
      submissionId: randomUUID(),
      decision: 'accept',
      reason: 'Shop confirmed the visit',
    })
    .expect(200);

  const { page, see, click, fill, button } = await openClient('google', {
    email: colleague.email,
  });
  await click('Continue with Google');
  const home = page.getByLabel(/^Shops, tab/);
  const value = button('My order value, ₹25.50, all time');
  await value.waitFor();
  await page.route(api + '/api/dashboard/metrics', (route) => route.abort(), {
    times: 1,
  });
  await click('Refresh shops');
  await see('Couldn’t refresh. Showing saved activity.');
  await value.waitFor();
  await click('Retry activity');
  await button('Retry activity').waitFor({ state: 'hidden' });
  await click('1 shop awaiting approval');
  await button(/^Shop East Market, Pending Approval/).waitFor();
  await see('1 shop · Pending Approval');
  await click('Available Shops');
  await click('Accepted visits, 1, all time');
  await see('My visit history');
  await button(/^View visit at Corner Store, .*Accepted by Admin/).waitFor();
  await home.click();
  await value.click();
  await click('Refund due');
  await see('Team refunds');
  await home.click();
  await value.click();
  await see('My orders');
  await see('1 order');
  await home.click();

  await click('Notifications, 4 unread');
  await see('4 unread');
  await page.context().setOffline(true);
  await see('You’re offline. Showing saved notifications.');
  expect(await button('Mark all as read').isDisabled()).toBe(true);
  await page.context().setOffline(false);
  await click('View visit');
  await page.waitForURL(web + '/field/visits/' + visit.id);
  await see('Visit receipt');
  await click('Back');
  await click('View order');
  await page.waitForURL(web + '/field/orders/' + order.id);
  await see('Not started · Current');
  expect(await button('Start preparing').count()).toBe(0);
  await click('Back');
  await see('4 unread');
  await click('Mark all as read');
  await see('0 unread');
  await click('Back');
  await button('Notifications, 0 unread').waitFor();

  const available = button(/^Shop Corner Store, Approved/);
  const rows = button(/^Shop .+,/);
  const contacts = button(/^(Call |WhatsApp |Directions to )/);
  await available.waitFor();
  await button('Call Corner Store').waitFor();
  expect(await rows.count()).toBe(1);
  expect(await button(/switch to map view/i).count()).toBe(0);
  expect(await contacts.count()).toBe(3);
  await page.route(api + '/api/shops?*', (route) => route.abort(), {
    times: 1,
  });
  await click('Refresh shops');
  await see('Couldn’t refresh. Showing saved shops.');
  await available.waitFor();
  expect(await contacts.count()).toBe(0);
  await click('Retry');
  await button('Call Corner Store').waitFor();
  await fill('Search by name', 'Market');
  await see('No shops found');
  await click('Clear search');
  await available.click();
  await page.waitForURL(web + '/field/shops/' + shared.id);
  await button('Call Corner Store').waitFor();

  // Capture links before they can leave the browser. Dialling is tested
  // separately with a mocked native Linking API, never a live phone handler.
  const links = await page.evaluateHandle(() => {
    const opened: string[] = [];
    window.open = (url) => {
      opened.push(String(url));
      return null;
    };
    return opened;
  });
  await click('WhatsApp Corner Store');
  await click('Directions to Corner Store');
  expect(await links.jsonValue()).toEqual([
    'https://wa.me/919876543210',
    'https://www.google.com/maps/dir/?api=1&destination=19.076,72.8777',
  ]);
  await click('Back');
  await click('My Submissions');
  const pending = button(/^Shop East Market, Pending Approval/);
  const declined = button(/^Shop Dairy Market, Rejected/);
  await pending.waitFor();
  await declined.waitFor();
  expect(await rows.count()).toBe(2);
  expect(await contacts.count()).toBe(0);
  await click('Filter and sort options');
  await click('Filter Rejected');
  await click('Apply filters');
  await pending.waitFor({ state: 'hidden' });
  await declined.click();
  await page.waitForURL(
    web + '/field/shops/' + rejected.id + '?source=submissions',
  );
  await see('Correct the phone number');
  expect(await contacts.count()).toBe(0);

  // The colleague may view the Shop but cannot use the registrant's private link.
  await page.goto(web + '/field/shops/' + shared.id + '?source=submissions');
  await see('This shop is unavailable.');
  expect(await contacts.count()).toBe(0);
});

it('Salesman retries registration, corrects a rejection and receives approval for the same Shop', async () => {
  const admin = await registerAdmin();
  const salesman = await registerSalesman(admin);
  const { page, see, click, fill, button } = await openClient('google', {
    email: salesman.email,
  });
  const submission = async () => {
    const response = await page.request.get(api + '/api/shops/submissions');
    const { shops, pagination } = shopSubmissionListSchema.parse(
      await response.json(),
    );
    expect(pagination.totalCount).toBe(1);
    return shops[0];
  };

  await click('Continue with Google');
  await click('Register shop');
  await page.waitForURL(web + '/field/shops/new');
  await fill('Shop name', 'Neem Market');
  await fill('Primary phone', '+919876543210');
  await click('Continue');
  await fill('Address (optional)', 'Lake Road');
  await fill('Latitude', '19.01');
  await click('Submit');
  await see('Enter a decimal coordinate.');
  await fill('Longitude', '72.89');

  // Commit the real transaction and drop only the response to the browser.
  await page.route(
    api + '/api/shops',
    async (route) => {
      await route.fetch();
      await route.abort('connectionreset');
    },
    { times: 1 },
  );
  await click('Submit');
  await see(/Couldn’t confirm the result/);
  expect(await button('View submission').count()).toBe(0);
  await click('Close wizard');
  await see('Leave without confirmation?');
  await click('Stay here');
  expect(await page.getByLabel('Longitude').inputValue()).toBe('72.89');
  const first = await submission();
  expect(first).toMatchObject({
    name: 'Neem Market',
    tenantId: admin.tenantId,
    registeredByUserId: salesman.id,
    approvalStatus: 'pending_approval',
    referenceLocation: {
      source: 'manual',
      latitude: 19.01,
      longitude: 72.89,
      trustStatus: 'untrusted',
    },
  });
  await click('Submit');
  await see('Shop submitted');
  await see(/Neem Market is pending approval/);
  expect(await submission()).toEqual(first);
  await click('View submission');
  const detail = web + '/field/shops/' + first.id + '?source=submissions';
  await page.waitForURL(detail);
  await see('Pending Approval');
  expect(
    await button(/^(Approve|Reject|Correct details|Resubmit shop)$/).count(),
  ).toBe(0);

  const shop = '/api/shops/' + first.id;
  expect((await page.request.get(api + shop + '/review')).status()).toBe(403);
  const reason = 'Please correct the phone number';
  await request(app)
    .post(shop + '/reject')
    .set('Cookie', admin.cookie)
    .send({
      submissionId: randomUUID(),
      expectedVersion: first.version,
      reason,
    })
    .expect(200);
  await click('Refresh');
  await see(reason);
  await click('Correct details');
  const phone = '+919876543211';
  await fill('Primary phone', phone);
  await click('Save changes');
  await see(phone);
  await see('Rejected');
  await click('Resubmit shop');
  await see('Pending Approval');
  const revised = await submission();
  expect(revised).toMatchObject({
    id: first.id,
    primaryPhone: phone,
    approvalStatus: 'pending_approval',
    rejectionReason: null,
    currentReferenceLocationRevisionId:
      first.currentReferenceLocationRevisionId,
  });

  await request(app)
    .post(shop + '/approve')
    .set('Cookie', admin.cookie)
    .send({ submissionId: randomUUID(), expectedVersion: revised.version })
    .expect(200);
  await click('Back');
  await button(/^Shop Neem Market, Approved/).waitFor();
  await click('Notifications, 2 unread');
  await see('Shop approved');
  await see('Shop rejected');
  expect(await button('View shop').count()).toBe(2);
  await button('View shop').first().click();
  await page.waitForURL(detail);
  await button('Call Neem Market').waitFor();
  expect(await button('Correct details').count()).toBe(0);
  const { body } = await request(app)
    .get(shop + '/review')
    .set('Cookie', admin.cookie)
    .expect(200);
  const { history } = shopReviewSchema.parse(body);
  expect(history.map((event) => event.eventType)).toEqual([
    'approved',
    'resubmitted',
    'edited',
    'rejected',
    'pending_approval',
  ]);
});

it('Salesman recovers a Visit Order and follows Admin approval and delivery in a separate session', async () => {
  const admin = await registerAndRecover('apple');
  await admin.nav('Product Catalog');
  await admin.click('Add Product');
  await admin.fill('Product name', 'Mint soap');
  await admin.fill('Selling price (INR)', '24.75');
  await admin.click('Add Product');
  await admin.click('View product');

  const seller = await openClient('google', await inviteSalesman(admin));
  const { page, click, see, fill, button } = seller;
  await click('Continue with Google');
  await see('Join Prakash Soap');
  await fill('Username', 'seller_' + randomUUID().slice(0, 8));
  await click('Accept invitation');
  await click('Register shop');
  await fill('Shop name', 'Lake Market');
  await fill('Primary phone', '+919876543210');
  await click('Continue');
  await fill('Latitude', '19.01');
  await fill('Longitude', '72.89');
  await click('Submit');
  await click('View submission');
  await see('Pending Approval');

  await admin.nav('Dashboard');
  await admin.click('Shops awaiting approval, 1');
  await admin.click('Review Lake Market');
  await admin.click('Approve');
  await admin.click('Confirm approval');
  await admin.see('Shop approved.');
  await click('Refresh');
  await button('Phone order').waitFor();

  // Only check-in needs the native app. Send missing evidence through this
  // browser's authenticated session and resume the resulting Visit in the UI.
  const shopId = new URL(page.url()).pathname.split('/').pop();
  const response = await page.request.post(api + '/api/visits', {
    data: { ...missingEvidence, shopId, submissionId: randomUUID() },
  });
  expect(response.status()).toBe(201);
  const visit = await response.json();
  await click('Back');
  await page.getByLabel(/^Visits, tab/).click();
  await click(/^View visit at Lake Market, .*Resume visit/);
  await click('Finish with Order');
  await click('Increase Mint soap');
  await click('Increase Mint soap');
  await click('Review order');
  await see('The order will be on hold for Admin review of this visit.');

  // Drop the acknowledgement only after commit. Reconnect must not replay
  // the write or show a status link before the Salesman checks the result.
  const submissions: string[] = [];
  await page.route(api + '/api/orders', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    const committed = await route.fetch();
    submissions.push(orderReceiptSchema.parse(await committed.json()).id);
    await route.abort('connectionreset');
  });
  await click('Place order and finish visit');
  await see('Submission unconfirmed');
  expect(await button('Copy status link').count()).toBe(0);
  await page.context().setOffline(true);
  await see('Reconnect to check this order.');
  expect(await button('Check submission').isDisabled()).toBe(true);
  await page.context().setOffline(false);
  await click('Check submission');
  await see('Visit review hold');
  expect(submissions).toHaveLength(1);
  const path = '/orders/' + submissions[0];
  await page.waitForURL(web + '/field' + path);
  const order = async () =>
    salesmanOrderDetailSchema.parse(
      await (await page.request.get(api + '/api' + path)).json(),
    );
  const first = await order();
  expect(first).toMatchObject({
    shopId,
    visitId: visit.id,
    totalAmount: '49.50',
    activeHolds: ['visit_review'],
  });
  await copyStatusLinkTwice(seller, first.shareUrl);
  await see('Documenso signing isn’t enabled.');
  await click('Record payment');
  await page.getByRole('radio', { name: 'Cash' }).click();
  await fill('Amount (INR)', '49.51');
  expect(await button('Save payment').isDisabled()).toBe(true);
  await fill('Amount (INR)', '19.25');
  await click('Save payment');
  await see(/Payment recorded.*Outstanding ₹30.25/);

  await admin.click('Back');
  await admin.click('Back');
  await admin.nav('Visit history');
  await admin.click('Review queue');
  await admin.click(/^View visit at Lake Market/);
  await admin.see('Camera permission denied');
  await admin.see('Visit review hold');
  await admin.click('Accept visit');
  const reason = 'Retailer confirmed by phone';
  await admin.fill('Reason', reason);
  await admin.click('Confirm acceptance');
  await admin.see('Visit accepted by Admin.');
  await admin.click('View order');
  await admin.see('Partially paid');
  for (const [action, confirm] of [
    ['Start preparing', 'Confirm preparation'],
    ['Mark ready for dispatch', 'Confirm ready'],
    ['Mark dispatched', 'Confirm dispatch'],
    ['Mark delivered', 'Confirm delivery'],
  ]) {
    await admin.click(action);
    await admin.click(confirm);
  }
  await admin.see('Delivery recorded.');

  await page.goto(web);
  await click(/^Notifications, [1-9]/);
  await see('Visit review hold released');
  await button('View order').first().click();
  await page.waitForURL(web + '/field' + path);
  await see('Delivered · Current');
  await see(/^Accepted by Admin ·/);
  expect(await button('Cancel order').count()).toBe(0);
  const delivered = await order();
  expect(delivered).toMatchObject({
    activeHolds: [],
    outstandingAmount: '30.25',
    cancellationWindowExpiresAt: first.cancellationWindowExpiresAt,
  });
  expect(delivered.payments).toHaveLength(1);
  expect(JSON.stringify(delivered).includes(reason)).toBe(false);
});
