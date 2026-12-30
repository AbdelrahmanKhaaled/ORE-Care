import { createHmac } from "node:crypto";

import { expect, type APIRequestContext } from "@playwright/test";

import { API_URL } from "./catalog";

/** The defaults are those of the isolated QA API (`backend/tests/mysql/qa-server.ts`); another backend needs its own. */
const NOTIFY_KEY = process.env.E2E_ERP_NOTIFY_KEY ?? "qa-notify-key";
const WEBHOOK_SECRET = process.env.E2E_ERP_WEBHOOK_SECRET ?? "qa-webhook-secret";
const STORE_ID = process.env.E2E_ERP_STORE_ID ?? "qa-conn";
const BRANCH_ID = process.env.E2E_ERP_BRANCH_ID ?? "inbuco-qa-1";

/** The signed INBUCO approval of a confirmed order. The approval itself moves the order to PREPARING; no person does. */
export async function approveInErp(request: APIRequestContext, order: { id: string; orderNumber: string }) {
  const body = JSON.stringify({
    event: "order.confirmed",
    storeId: STORE_ID,
    sentAt: new Date().toISOString(),
    data: [{ orderId: order.id, orderNumber: order.orderNumber, branchId: BRANCH_ID, invoice: { id: `i-${order.orderNumber}`, number: `INV-${order.orderNumber.slice(-6)}` } }],
  });
  const response = await request.post(`${new URL(API_URL).origin}/api/integrations/inbuco/notifications`, {
    data: body,
    headers: {
      "content-type": "application/json",
      "x-webhook-event": "order.confirmed",
      "x-api-key": NOTIFY_KEY,
      "x-signature": createHmac("sha256", WEBHOOK_SECRET).update(body).digest("hex"),
    },
  });
  expect(response.ok(), await response.text()).toBe(true);
}
