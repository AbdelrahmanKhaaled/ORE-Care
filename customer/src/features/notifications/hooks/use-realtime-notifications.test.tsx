import { act, cleanup, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { queryKeys } from "@/lib/query-keys";
import { useAuthStore } from "@/stores/auth.store";
import { ORDER_ID, notification } from "@/test/notification-fixtures";
import { customerUser, renderWithClient } from "@/test/utils";

type Handler = (payload?: unknown) => void;

/** Stand-in for a socket.io-client socket: records listeners so the test can play server events. */
class FakeSocket {
  active = true;
  handlers = new Map<string, Handler[]>();
  connect = vi.fn();
  disconnect = vi.fn();
  removeAllListeners = vi.fn(() => this.handlers.clear());
  on(event: string, handler: Handler) {
    this.handlers.set(event, [...(this.handlers.get(event) ?? []), handler]);
    return this;
  }
  serverEmit(event: string, payload?: unknown) {
    for (const handler of this.handlers.get(event) ?? []) handler(payload);
  }
}

const sockets: { url: string; options: { auth: (send: (data: object) => void) => void }; socket: FakeSocket }[] = [];
vi.mock("socket.io-client", () => ({
  io: (url: string, options: (typeof sockets)[number]["options"]) => {
    const socket = new FakeSocket();
    sockets.push({ url, options, socket });
    return socket;
  },
}));

const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const toast = { info: vi.fn() };
vi.mock("sonner", () => ({ toast }));

const refreshAccessToken = vi.fn<() => Promise<string | null>>();
vi.mock("@/services/api", () => ({ refreshAccessToken: () => refreshAccessToken() }));

const { RealtimeNotifications } = await import("@/features/notifications/components/realtime-notifications");
const { REALTIME_EVENTS, realtimeUrl } = await import("@/features/notifications/hooks/use-realtime-notifications");

function handshakeToken(index = 0): unknown {
  let sent: unknown;
  sockets[index]!.options.auth((data) => (sent = data));
  return sent;
}

beforeEach(() => {
  sockets.length = 0;
  toast.info.mockReset();
  router.push.mockReset();
  refreshAccessToken.mockReset();
  useAuthStore.setState({ status: "authenticated", user: customerUser, accessToken: "token-1" });
});

afterEach(cleanup);

describe("useRealtimeNotifications", () => {
  it("connects to the API origin with the current access token, read again on every reconnect", () => {
    renderWithClient(<RealtimeNotifications />);

    expect(sockets).toHaveLength(1);
    expect(sockets[0]!.url).toBe(realtimeUrl());
    expect(realtimeUrl("https://api.orecare.example/api/v1")).toBe("https://api.orecare.example");
    expect(handshakeToken()).toEqual({ token: "token-1" });

    act(() => useAuthStore.setState({ accessToken: "token-2" }));
    expect(sockets).toHaveLength(1);
    expect(handshakeToken()).toEqual({ token: "token-2" });
  });

  it("does not connect for guests and disconnects on sign-out", () => {
    useAuthStore.setState({ status: "anonymous", user: null, accessToken: null });
    renderWithClient(<RealtimeNotifications />);
    expect(sockets).toHaveLength(0);

    act(() => useAuthStore.setState({ status: "authenticated", user: customerUser, accessToken: "token-1" }));
    expect(sockets).toHaveLength(1);

    act(() => useAuthStore.getState().clearSession());
    expect(sockets[0]!.socket.disconnect).toHaveBeenCalled();
    expect(sockets[0]!.socket.handlers.size).toBe(0);
  });

  it("updates the unread count, refreshes the lists and shows a toast that opens the order", async () => {
    const { client } = renderWithClient(<RealtimeNotifications />);
    const invalidate = vi.spyOn(client, "invalidateQueries");
    const pushed = notification({ id: "n-9", title: "Your order was shipped", message: "ORE-1001 is on its way." });

    act(() => sockets[0]!.socket.serverEmit(REALTIME_EVENTS.notificationNew, { notification: pushed, unreadCount: 3 }));

    expect(client.getQueryData(queryKeys.customer.unreadNotifications())).toBe(3);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.customer.notificationLists() });
    expect(toast.info).toHaveBeenCalledWith("Your order was shipped", expect.objectContaining({ description: "ORE-1001 is on its way." }));

    const options = toast.info.mock.calls[0]![1] as { action: { label: string; onClick: () => void } };
    expect(options.action.label).toBe("View");
    options.action.onClick();
    expect(router.push).toHaveBeenCalledWith(`/orders/${ORDER_ID}`);
  });

  it("follows read changes from other devices and refreshes orders on a status change", () => {
    const { client } = renderWithClient(<RealtimeNotifications />);
    const invalidate = vi.spyOn(client, "invalidateQueries");

    act(() => sockets[0]!.socket.serverEmit(REALTIME_EVENTS.unreadCount, { unreadCount: 0 }));
    expect(client.getQueryData(queryKeys.customer.unreadNotifications())).toBe(0);

    act(() =>
      sockets[0]!.socket.serverEmit(REALTIME_EVENTS.orderStatus, { orderId: ORDER_ID, orderNumber: "ORE-1001", status: "SHIPPED" }),
    );
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.customer.orders() });
  });

  it("ignores malformed payloads", () => {
    const { client } = renderWithClient(<RealtimeNotifications />);
    act(() => sockets[0]!.socket.serverEmit(REALTIME_EVENTS.notificationNew, { unreadCount: "3" }));
    act(() => sockets[0]!.socket.serverEmit(REALTIME_EVENTS.unreadCount, null));
    expect(client.getQueryData(queryKeys.customer.unreadNotifications())).toBeUndefined();
    expect(toast.info).not.toHaveBeenCalled();
  });

  it("refreshes an expired token once and reconnects", async () => {
    refreshAccessToken.mockResolvedValue("token-2");
    renderWithClient(<RealtimeNotifications />);
    const { socket } = sockets[0]!;
    socket.active = false;

    act(() => socket.serverEmit("connect_error", new Error("Token has expired")));
    await waitFor(() => expect(socket.connect).toHaveBeenCalledTimes(1));

    act(() => socket.serverEmit("connect_error", new Error("Token has expired")));
    expect(refreshAccessToken).toHaveBeenCalledTimes(1);
  });

  it("stays disconnected when the account itself is rejected", () => {
    renderWithClient(<RealtimeNotifications />);
    const { socket } = sockets[0]!;
    socket.active = false;

    act(() => socket.serverEmit("connect_error", new Error("Your account has been suspended")));
    expect(refreshAccessToken).not.toHaveBeenCalled();
    expect(socket.connect).not.toHaveBeenCalled();
  });
});
