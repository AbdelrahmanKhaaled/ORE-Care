# ERP, fulfillment and returns implementation

Audit (2026-11-04): Express feature modules with repository/service/controller boundaries; Prisma/MySQL; separate Next.js dashboard (`frontend`) and customer (`customer`). Orders already have fulfillment type, address snapshots, pickup records, status history and transactional stock deductions on confirmation. Checkout and dashboard transitions currently support delivery only. No existing provider clients, shipment entity or returns entity were found. Products, carts, inventory and several unrelated features depend on ProductVariant. Existing uncommitted changes must be preserved.

Implementation sequence:

1. Add persistent provider references and independent shipment/return lifecycles through an additive migration; preserve orders, payments, loyalty and inventory history.
2. Support pickup checkout without a delivery address; branch assignment belongs to authenticated staff. Extend existing order transitions, filters and notifications.
3. Add backend-only provider clients with bounded requests and explicit contract validation. Confirm ERP acceptance before local confirmation/stock changes; persist attempts and use the same order ID on retries.
4. Add customer return requests and staff review to existing authenticated APIs and UI. Guard ownership, eligibility, duplicates and provider operation retries.
5. Complete catalog/product flattening once the historical multi-SKU migration rule is resolved. Do not select an arbitrary SKU or merge quantities/prices.
6. Run Prisma validation/generation, migration checks, all workspace typechecks, existing tests and focused business tests. Report external contract gaps separately from implemented behavior.

Provider contract gaps from supplied files:

- Inbuco categories and stock have endpoint names but no response schemas; no mapping may be fabricated. Full API docs were inaccessible through the browsing tool.
- Inbuco documents `paid` in order creation only; this project accepts COD and confirmation happens before payment. Sending unpaid orders as paid would falsify financial state. COD status/tax mapping needs provider confirmation.
- Logestechs cost has no request body/schema or response example. Lookup response envelopes and package creation response fields are also absent. Successful HTTP status alone is insufficient to infer a cost or package identity.
- Logestechs return is documented for packages already out for delivery. Support for customer returns after delivery is unconfirmed.
- No scheduler or inbound webhook is requested or added.
