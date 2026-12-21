# Phase 5: Multi-Channel Order Connectors & Preprocessing Pipeline

> **Status**: Deferred — Not needed for the current release. Scheduling is tracked in [`CON-01`](./future-enhancements.md); this detailed design is not an active implementation plan.

## Overview

Phase 5 was intended to build modular parsers and connector endpoints for ingesting B2B orders from external channels (WhatsApp messages, Meesho CSV/JSON exports) into the SalesApp order pipeline.

---

## Planned Components

### 1. Modular Parsers

- **`whatsappParser.ts`**: Parse raw WhatsApp message text containing order listings. Match stable Product identifiers or an explicit future connector mapping against the Tenant catalog, extract quantities, and normalize into `CreateOrderInput` format.
- **`meeshoParser.ts`**: Parse structured Meesho CSV or JSON bulk order datasets. Map Meesho Product identifiers through an explicit future connector mapping and generate batch Order payloads; do not force SKU into the initial Product contract.

### 2. Connector Endpoints (`server/src/routes/connectors.routes.ts`)

- **`POST /api/connectors/whatsapp`** (Admin-only): Accept raw text input, run through `whatsappParser`, return parsed order preview for confirmation, then persist.
- **`POST /api/connectors/meesho`** (Admin-only): Accept JSON/CSV file upload, run through `meeshoParser`, return parsed order preview, then persist.

### 3. Testing

- Vitest mock datasets simulating real WhatsApp message formats and Meesho export schemas.
- Edge cases: duplicate external mappings, missing Products, malformed input, partial matches.

---

## Design Considerations

- Parsers should be pure functions (no side effects) for easy unit testing.
- Each parser returns a standardized `ParsedOrderResult` with matched items, unmatched items, and confidence scores.
- Admin reviews parsed results in a preview UI before Orders are committed to the database.
- A future connector must use an explicit connector/system actor and channel provenance. It must not reuse the current mixed `orderSource` field or fabricate an Admin/Salesman Creator.
- Inbound WhatsApp ingestion is separate from outbound delivery of a secure Retailer Order Status Link. `DEC-033` keeps v1 delivery manual; any automatic SMS/WhatsApp delivery belongs exclusively to [`FUT-11`](./future-enhancements.md#fut-11--automatic-retailer-link-delivery-discovery).

---

## Why Deferred

The business owner currently manages WhatsApp and Meesho Orders manually. Admin completion and the connected Salesman workflow are the critical path. Connectors may be reconsidered only after those journeys are accepted and external-channel volume justifies the engineering investment.
