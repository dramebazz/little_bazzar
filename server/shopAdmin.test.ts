import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  saveProduct: vi.fn(),
  findAdminProduct: vi.fn(),
  placeOrder: vi.fn(),
  updateOrderStatus: vi.fn(),
  deleteCancelledOrder: vi.fn(),
}));

vi.mock("./shopDb.js", () => mocks);

import { shopRouter } from "./shopRouter.js";
import type { TrpcContext } from "./_core/context.js";

function caller(isAdmin = true, customerEmail: string | null = null) {
  return shopRouter.createCaller({
    req: { headers: {} },
    res: {},
    user: isAdmin ? {
      id: 1,
      openId: "owner",
      name: "Shop owner",
      email: "owner@example.com",
      loginMethod: "password",
      role: "admin",
      createdAt: new Date(),
      updatedAt: new Date(),
      lastSignedIn: new Date(),
    } : null,
    customer: customerEmail ? { email: customerEmail } : null,
  } as unknown as TrpcContext);
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.saveProduct.mockResolvedValue({ success: true });
  mocks.findAdminProduct.mockResolvedValue({ id: 8 });
  mocks.placeOrder.mockResolvedValue({ success: true });
  mocks.updateOrderStatus.mockResolvedValue({ success: true });
  mocks.deleteCancelledOrder.mockResolvedValue({ success: true });
});

describe("admin shop controls", () => {
  it("accepts multiple photos with supported secure video URLs", async () => {
    await caller().admin.saveProduct({
      name: "Cotton kurta",
      description: "A comfortable everyday cotton kurta.",
      category: "Clothing",
      imageUrl: "https://cdn.example.com/front.jpg",
      images: ["https://cdn.example.com/front.jpg", "https://cdn.example.com/back.jpg"],
      videoUrl: "https://youtu.be/dQw4w9WgXcQ",
      price: 799,
      stock: 5,
      options: [],
      colors: ["White", "Black"],
    });

    expect(mocks.saveProduct).toHaveBeenCalledWith(expect.objectContaining({ colors: ["White", "Black"] }));
  });

  it("rejects unsupported product video URLs", async () => {
    await expect(caller().admin.saveProduct({
      name: "Cotton kurta",
      description: "A comfortable everyday cotton kurta.",
      category: "Clothing",
      imageUrl: "https://cdn.example.com/front.jpg",
      videoUrl: "http://example.com/video.mp4",
      price: 799,
      stock: 5,
      options: [],
    })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.saveProduct).not.toHaveBeenCalled();
  });

  it("requires a reason to cancel an order and forwards it to storage", async () => {
    await expect(caller().admin.updateOrderStatus({ id: 12, status: "cancelled" }))
      .rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.updateOrderStatus).not.toHaveBeenCalled();

    await caller().admin.updateOrderStatus({ id: 12, status: "cancelled", cancellationReason: "Delivery issue" });
    expect(mocks.updateOrderStatus).toHaveBeenCalledWith(12, "cancelled", "Delivery issue");
  });

  it("keeps order deletion restricted to authenticated admins", async () => {
    await expect(caller(false).admin.deleteOrder({ id: 12 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await caller().admin.deleteOrder({ id: 12 });
    expect(mocks.deleteCancelledOrder).toHaveBeenCalledWith(12);
  });

  it("keeps full product details restricted to authenticated admins", async () => {
    await expect(caller(false).admin.product({ id: 8 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await caller().admin.product({ id: 8 });
    expect(mocks.findAdminProduct).toHaveBeenCalledWith(8);
  });
});

describe("customer product variants", () => {
  it("forwards the selected color with a customer order", async () => {
    await caller(false, "buyer@example.com").placeOrder({
      customerName: "A Bazaar Customer",
      phone: "9876543210",
      email: "buyer@example.com",
      address: "12 Market Road",
      city: "Jaipur",
      pincode: "302001",
      items: [{ productId: 7, quantity: 1, option: "M", color: "Blue" }],
    });

    expect(mocks.placeOrder).toHaveBeenCalledWith(expect.objectContaining({
      items: [{ productId: 7, quantity: 1, option: "M", color: "Blue" }],
    }));
  });

  it("rejects an empty selected color", async () => {
    await expect(caller(false, "buyer@example.com").placeOrder({
      customerName: "A Bazaar Customer",
      phone: "9876543210",
      email: "buyer@example.com",
      address: "12 Market Road",
      city: "Jaipur",
      pincode: "302001",
      items: [{ productId: 7, quantity: 1, color: " " }],
    })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.placeOrder).not.toHaveBeenCalled();
  });
});
