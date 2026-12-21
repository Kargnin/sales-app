# ADR 0002: Online Visit Sessions for Shop concurrency

## Status

Accepted (2026-08-31)

## Decision

A Visit is an explicit server-acknowledged Session from Start Visit through Order completion or Finish without Order, rather than an instantaneous check-in or fixed cooldown. Each Shop permits at most one active Session, using a Tenant-configured timeout that defaults to 30 minutes and is limited to 5–30 minutes. Admin may force-close with a reason; late data is retained for review. The initial release requires connectivity, so offline Session conflict resolution is deferred.

## Rationale

Several Salesmen may service the same Shop over time, but ideally not simultaneously. A server-owned Session represents actual occupancy and allows atomic overlap prevention, predictable stale-lock recovery, Visit-to-Order linkage, and an auditable Admin exception path without introducing Shop assignment.

## Consequences

Visit APIs and persistence need explicit Session states, timestamps, actor, timeout snapshot, terminal reason, evidence/review outcome, and an atomic one-active-Session-per-Shop rule. Future offline support must revisit conflict resolution deliberately and may not bypass this invariant with ad hoc queued check-ins.
