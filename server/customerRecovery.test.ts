import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findCustomer: vi.fn(),
  createCustomerPasswordReset: vi.fn(),
  deleteCustomerPasswordReset: vi.fn(),
  hasCustomerPasswordReset: vi.fn(),
  resetCustomerPassword: vi.fn(),
  createCustomerSignInLink: vi.fn(),
  deleteCustomerSignInLink: vi.fn(),
  consumeCustomerSignInLink: vi.fn(),
  assertPasswordResetEmailConfigured: vi.fn(),
  sendCustomerPasswordReset: vi.fn(),
  sendCustomerSignInLink: vi.fn(),
}));

vi.mock("./shopDb.js", () => mocks);
vi.mock("./_core/customerEmail.js", () => ({
  assertPasswordResetEmailConfigured: mocks.assertPasswordResetEmailConfigured,
  sendCustomerPasswordReset: mocks.sendCustomerPasswordReset,
  sendCustomerSignInLink: mocks.sendCustomerSignInLink,
}));

import { customerRouter } from "./customerRouter.js";
import type { TrpcContext } from "./_core/context.js";

const response = { cookie: vi.fn(), clearCookie: vi.fn() };
const caller = () => customerRouter.createCaller({
  req: { headers: { host: "localhost" } },
  res: response,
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
  mocks.createCustomerSignInLink.mockResolvedValue(true);
  mocks.consumeCustomerSignInLink.mockResolvedValue(null);
  mocks.sendCustomerSignInLink.mockResolvedValue(undefined);
  vi.stubEnv("APP_SESSION_SECRET", "test-session-secret-with-at-least-32-characters");
  response.cookie.mockClear();
  response.clearCookie.mockClear();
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

describe("customer email sign-in links", () => {
  it("returns a generic success for addresses without an account", async () => {
    mocks.findCustomer.mockResolvedValue(null);

    await expect(caller().requestSignInLink({ email: "missing@example.com" })).resolves.toEqual({ success: true });
    expect(mocks.createCustomerSignInLink).not.toHaveBeenCalled();
    expect(mocks.sendCustomerSignInLink).not.toHaveBeenCalled();
  });

  it("sends a short-lived sign-in token while storing only its hash", async () => {
    mocks.findCustomer.mockResolvedValue({ email: "customer@example.com" });

    await expect(caller().requestSignInLink({ email: "CUSTOMER@example.com" })).resolves.toEqual({ success: true });
    const [email, token] = mocks.sendCustomerSignInLink.mock.calls[0] ?? [];
    expect(email).toBe("customer@example.com");
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(mocks.createCustomerSignInLink.mock.calls[0]?.[1]).not.toBe(token);
    expect(mocks.createCustomerSignInLink.mock.calls[0]?.[2].getTime()).toBeGreaterThan(Date.now());
  });

  it("does not send another sign-in email during the request cooldown", async () => {
    mocks.findCustomer.mockResolvedValue({ email: "customer@example.com" });
    mocks.createCustomerSignInLink.mockResolvedValue(false);

    await expect(caller().requestSignInLink({ email: "customer@example.com" })).resolves.toEqual({ success: true });
    expect(mocks.sendCustomerSignInLink).not.toHaveBeenCalled();
  });

  it("consumes the token and creates a customer session", async () => {
    mocks.consumeCustomerSignInLink.mockResolvedValue("customer@example.com");

    await expect(caller().signInWithLink({ token: "A".repeat(43) })).resolves.toEqual({ success: true });
    expect(mocks.consumeCustomerSignInLink.mock.calls[0]?.[0]).not.toBe("A".repeat(43));
    expect(response.cookie).toHaveBeenCalledWith(
      "little_bazaar_customer_session",
      expect.any(String),
      expect.objectContaining({ httpOnly: true, maxAge: 30 * 24 * 60 * 60 * 1000 }),
    );
  });

  it("rejects expired or already-used sign-in tokens", async () => {
    await expect(caller().signInWithLink({ token: "A".repeat(43) })).rejects.toThrow("expired or was already used");
    expect(response.cookie).not.toHaveBeenCalled();
  });
});
