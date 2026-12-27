# End-to-end test checklist

Automated coverage (mocked providers, in-memory database) is listed in IMPLEMENTATION_REPORT.md §23. This checklist is for the
**test server with real sandbox providers and real devices** — none of it was executed during development.

## Delivery
- [ ] Place orders at 1×50, 3×50, 4×50 SAR → delivery fee 20 / 0 / 0, stored and unchanged afterwards.
- [ ] Admin confirms without any shipment form → INBUCO `order.created` contains `shipping_address.short_address`.
- [ ] INBUCO approves the invoice → `order.confirmed` → order PREPARING within seconds; push "تم تأكيد طلبك … وجارٍ تجهيزه".
- [ ] Logestechs package created once (dashboard identifiers, `create_response` stored); check the real create response schema and
      whether `expectedDeliveryDate` is present and its format.
- [ ] Expected delivery shown in app, web, dashboard; notification sent once.
- [ ] Re-send the same `order.confirmed` → nothing duplicated.
- [ ] Sandbox carrier scans the package → (webhook or poll) order OUT_FOR_DELIVERY; customer cancel now refused.
- [ ] Carrier delivers → DELIVERED, push, completion window shown; confirm receipt → completed; or wait 24 h → completed automatically.
- [ ] Refused / returned / cancelled package at the carrier → dashboard exception, no completion.

## Pickup
- [ ] Branch set, confirm, approval → PREPARING automatically; Ready → Collected → completed; no Logestechs package created.

## Webhook
- [ ] Disabled → 503; wrong token → 401; valid → 200 + `PROCESSED`; identical re-delivery → duplicate; unknown package → `UNRESOLVED`, reprocess after link.

## Notifications (real devices: Android + iOS × foreground / background / terminated)
- [ ] Every status push arrives, localized (ar / en), tap opens the order; note text shown.
- [ ] Two devices for one account both receive; logged-out device does not.
- [ ] Airplane mode during a status change → inbox correct on reconnect.

## Cancellation
- [ ] Customer cancels PENDING / CONFIRMED / PREPARING (package created, not handed over) → cancelled, carrier package cancelled first, stock / coupon / loyalty released.
- [ ] Admin cancels from the orders list and from order details: reason selector lists the backend reasons; submit without reason blocked; with reason + note → customer sees the note.

## After-sales
- [ ] Eligibility shown for a delivered order (draft policy → manual review for change of mind).
- [ ] Defect claim requires a photo; upload, submit, admin views the evidence (audited).
- [ ] Partial return (1 of 2 units), multi-line request, exchange with higher / lower / equal price → difference displayed, not charged.
- [ ] Approve → inspection (resellable vs opened) → refund capped to received units → COD payout with IBAN (masked) → refunded.
- [ ] Delay cancellation (> 21 days) enters the review queue; unpaid COD carries 0 SAR.
