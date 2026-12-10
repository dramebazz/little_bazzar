import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findCustomer: vi.fn(),
  createCustomerPasswordReset: vi.fn(),
  deleteCustomerPasswordReset: vi.fn(),
  hasCustomerPasswordReset: vi.fn(),
  resetCustomerPassword: vi.fn(),
  assertPasswordResetEmailConfigured: vi.fn(),
  sendCustomerPasswordReset: vi.fn(),
}));

vi.mock("./shopDb.js", () => mocks);
vi.mock("./_core/customerEmail.js", () => ({
  assertPasswordResetEmailConfigured: mocks.assertPasswordResetEmailConfigured,
  sendCustomerPasswordReset: mocks.sendCustomerPasswordReset,
}));

import { customerRouter } from "./customerRouter.js";
import type { TrpcContext } from "./_core/context.js";

const caller = () => customerRouter.createCaller({
  req: { headers: {} },
  res: {},
  user: null,
  customer: null,
} as unknown as TrpcContext);

beforeEach(() => {
  vi.clearAllMocks();
  mocks.assertPasswordResetEmailConfigured.mockReturnValue(undefined);
  mocks.createCustomerPasswordReset.mockResolvedValue(true);
  mocks.sendCustomerPasswordReset.mockResolvedValue(undefined);
  mocks.hasCustomerPasswordReset.mockResolvedValue(false);
  mocks.resetCustomerPassword.mockResolvedValue(false);
});

afterEach(() => vi.unstubAllEnvs());

describe("customer password recovery", () => {
  it("returns the same success response when the email has no account", async () => {
    mocks.findCustomer.mockResolvedValue(null);

    await expect(caller().requestPasswordReset({ email: "missing@example.com" })).resolves.toEqual({ success: true });
    expect(mocks.sendCustomerPasswordReset).not.toHaveBeenCalled();
  });

  it("emails a reset link for an existing account without exposing the token to storage", async () => {
    mocks.findCustomer.mockResolvedValue({ email: "owner@example.com" });

    await expect(caller().requestPasswordReset({ email: "OWNER@example.com" })).resolves.toEqual({ success: true });
    const [email, token] = mocks.sendCustomerPasswordReset.mock.calls[0] ?? [];
    expect(email).toBe("owner@example.com");
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(mocks.createCustomerPasswordReset.mock.calls[0]?.[1]).not.toBe(token);
  });

  it("rejects expired or already-used reset tokens before hashing a new password", async () => {
    await expect(caller().resetPassword({ token: "A".repeat(43), password: "Abcd@123A" })).rejects.toThrow("invalid or has expired");
    expect(mocks.resetCustomerPassword).not.toHaveBeenCalled();
  });

  it("accepts a reset token once and stores only a password hash", async () => {
    mocks.hasCustomerPasswordReset.mockResolvedValue(true);
    mocks.resetCustomerPassword.mockResolvedValue(true);

    await expect(caller().resetPassword({ token: "A".repeat(43), password: "Abcd@123A" })).resolves.toEqual({ success: true });
    expect(mocks.resetCustomerPassword.mock.calls[0]?.[0]).not.toBe("A".repeat(43));
    expect(mocks.resetCustomerPassword.mock.calls[0]?.[1]).toMatch(/^scrypt\$/);
  });
});
