import type {
  FulfilmentStage,
  OrderTransitionAction,
  OrderTransitionCommand,
  Permission,
} from '@sales-app/shared';
import { CommandError } from '../db/errors.js';
import type { StoredOrder } from './order.service.js';

const progression = {
  not_started: { action: 'start-preparing', target: 'preparing' },
  preparing: { action: 'ready-for-dispatch', target: 'ready_for_dispatch' },
  ready_for_dispatch: { action: 'dispatch', target: 'dispatched' },
  dispatched: { action: 'deliver', target: 'delivered' },
  delivered: null,
} as const;

export function transitionPermission(
  action: OrderTransitionAction,
): Permission {
  switch (action) {
    case 'cancel':
    case 'approve-cancellation':
      return 'orders:cancel';
    case 'reject-cancellation':
    case 'release-for-fulfilment':
      return 'orders:resolve-hold';
    default:
      return 'orders:fulfil';
  }
}

const dispatched = (stage: FulfilmentStage) =>
  stage === 'dispatched' || stage === 'delivered';

// DEC-019. A correction changes operational truth. Neither it nor a Hold
// resets the deadline or restores an earlier Retailer entitlement.
export function retailerCancellationAction(order: StoredOrder, now: string) {
  if (
    order.cancelledAt ||
    order.cancellationRequest === 'pending' ||
    order.cancellationWindowExpiresAt <= now ||
    order.dispatchedAt ||
    dispatched(order.fulfilmentStage)
  )
    return null;
  return order.fulfilmentStage === 'not_started' && !order.fulfilmentStartedAt
    ? 'cancel'
    : 'request';
}

export function allowedOrderActions(order: StoredOrder) {
  const actions: OrderTransitionAction[] = [];
  if (order.cancelledAt) return actions;
  if (!dispatched(order.fulfilmentStage)) actions.push('cancel');
  if (order.activeHolds.includes('order_review'))
    actions.push('release-for-fulfilment');
  if (
    order.activeHolds.includes('cancellation') &&
    order.cancellationRequest === 'pending'
  )
    actions.push('approve-cancellation', 'reject-cancellation');
  if (!order.activeHolds.length) {
    const next = progression[order.fulfilmentStage];
    if (next) actions.push(next.action);
    actions.push('correct-fulfilment');
  }
  return actions;
}

export function advanceStage(
  order: StoredOrder,
  input: OrderTransitionCommand,
  now: string,
) {
  let fulfilmentStage: FulfilmentStage;
  if (input.action === 'correct-fulfilment') {
    if (!input.confirmed)
      throw new CommandError(400, 'Explicit confirmation is required');
    if (
      input.expectedStage !== order.fulfilmentStage ||
      input.targetStage === order.fulfilmentStage
    )
      throw new CommandError(
        409,
        'Check the current and corrected fulfilment stages',
      );
    fulfilmentStage = input.targetStage;
  } else {
    const next = progression[order.fulfilmentStage];
    if (next?.action !== input.action)
      throw new CommandError(409, 'Invalid fulfilment transition');
    fulfilmentStage = next.target;
  }
  return {
    fulfilmentStage,
    fulfilmentVersion: order.version + 1,
    fulfilmentStartedAt:
      order.fulfilmentStartedAt ??
      (fulfilmentStage === 'not_started' ? null : now),
    dispatchedAt:
      order.dispatchedAt ?? (dispatched(fulfilmentStage) ? now : null),
  };
}
