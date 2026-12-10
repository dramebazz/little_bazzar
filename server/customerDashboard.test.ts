import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findCustomer: vi.fn(),
  listCustomerOrders: vi.fn(),
}));

vi.mock("./shopDb.js", () => mocks);

import { customerRouter } from "./customerRouter.js";
import type { TrpcContext } from "./_core/context.js";

const caller = (customer: TrpcContext["customer"]) => customerRouter.createCaller({
  req: { headers: { host: "localhost" } },
  res: { cookie: vi.fn(), clearCookie: vi.fn() },
  user: null,
  customer,
} as unknown as TrpcContext);

beforeEach(() => vi.clearAllMocks());

describe("customer account dashboard", () => {
  it("returns null without querying customer data when signed out", async () => {
    await expect(caller(null).dashboard()).resolves.toBeNull();
    expect(mocks.findCustomer).not.toHaveBeenCalled();
    expect(mocks.listCustomerOrders).not.toHaveBeenCalled();
  });

  it("loads the account and orders together for a signed-in customer", async () => {
    const orders = [{ id: 7, orderNumber: "LB-7", items: [] }];
    mocks.findCustomer.mockResolvedValue({ email: "customer@example.com", name: "Customer Name", passwordHash: "private" });
    mocks.listCustomerOrders.mockResolvedValue(orders);

    await expect(caller({ email: "customer@example.com" }).dashboard()).resolves.toEqual({
      email: "customer@example.com",
      name: "Customer Name",
      orders,
    });
    expect(mocks.findCustomer).toHaveBeenCalledWith("customer@example.com");
    expect(mocks.listCustomerOrders).toHaveBeenCalledWith("customer@example.com");
  });
});
