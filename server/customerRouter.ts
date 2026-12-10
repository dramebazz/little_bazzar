import { createHash, randomBytes } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { CUSTOMER_COOKIE_NAME, CUSTOMER_SESSION_MS } from "../shared/const.js";
import { getSessionCookieOptions } from "./_core/cookies.js";
import { createCustomerSession, hashCustomerSecret, normalizeCustomerEmail, validateCustomerPassword, verifyCustomerSecret } from "./_core/customerAuth.js";
import { assertPasswordResetEmailConfigured, sendCustomerPasswordReset, sendCustomerSignInLink } from "./_core/customerEmail.js";
import { publicProcedure, router } from "./_core/trpc.js";
import * as shopDb from "./shopDb.js";

const credentials = z.object({ email: z.string().trim().email().max(320), password: z.string().min(1).max(128) });
const PASSWORD_RESET_TTL_MS = 30 * 60_000;
const SIGN_IN_LINK_TTL_MS = 15 * 60_000;
export const customerRouter = router({
  me: publicProcedure.query(async ({ ctx }) => {
    if (!ctx.customer) return null;
    const account = await shopDb.findCustomer(ctx.customer.email);
    return account ? { email: account.email, name: account.name } : null;
  }),
  dashboard: publicProcedure.query(async ({ ctx }) => {
    if (!ctx.customer) return null;
    const [account, orders] = await Promise.all([
      shopDb.findCustomer(ctx.customer.email),
      shopDb.listCustomerOrders(ctx.customer.email),
    ]);
    return account ? { email: account.email, name: account.name, orders } : null;
  }),
  register: publicProcedure.input(credentials.extend({
    name: z.string().trim().min(2).max(180),
  })).mutation(async ({ input, ctx }) => {
    validateCustomerPassword(input.password);
    const email = normalizeCustomerEmail(input.email);
    if (await shopDb.findCustomer(email)) throw new TRPCError({ code: "CONFLICT", message: "An account with this email already exists." });
    if ((await shopDb.listCustomerOrders(email)).length > 0) {
      throw new TRPCError({ code: "CONFLICT", message: "This email already has guest orders. Please contact the store to verify ownership before creating an account." });
    }
    await shopDb.createCustomer({ email, name: input.name.trim(), passwordHash: await hashCustomerSecret(input.password) });
    ctx.res.cookie(CUSTOMER_COOKIE_NAME, await createCustomerSession(email), { ...getSessionCookieOptions(ctx.req), maxAge: CUSTOMER_SESSION_MS });
    return { success: true } as const;
  }),
  requestPasswordReset: publicProcedure.input(z.object({ email: z.string().trim().email().max(320) })).mutation(async ({ input }) => {
    assertPasswordResetEmailConfigured();
    const email = normalizeCustomerEmail(input.email);
    const account = await shopDb.findCustomer(email);
    if (!account) return { success: true } as const;

    const token = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const issued = await shopDb.createCustomerPasswordReset(email, tokenHash, new Date(Date.now() + PASSWORD_RESET_TTL_MS));
    if (!issued) return { success: true } as const;
    try {
      await sendCustomerPasswordReset(email, token);
    } catch {
      await shopDb.deleteCustomerPasswordReset(email, tokenHash);
      throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Could not send the reset email. Please try again later." });
    }
    return { success: true } as const;
  }),
  resetPassword: publicProcedure.input(z.object({
    token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
    password: z.string().min(8).max(128),
  })).mutation(async ({ input }) => {
    validateCustomerPassword(input.password);
    const tokenHash = createHash("sha256").update(input.token).digest("hex");
    if (!await shopDb.hasCustomerPasswordReset(tokenHash)) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "This password reset link is invalid or has expired. Request a new one." });
    }
    const reset = await shopDb.resetCustomerPassword(tokenHash, await hashCustomerSecret(input.password));
    if (!reset) throw new TRPCError({ code: "BAD_REQUEST", message: "This password reset link is invalid or has expired. Request a new one." });
    return { success: true } as const;
  }),
  requestSignInLink: publicProcedure.input(z.object({ email: z.string().trim().email().max(320) })).mutation(async ({ input }) => {
    assertPasswordResetEmailConfigured();
    const email = normalizeCustomerEmail(input.email);
    if (!await shopDb.findCustomer(email)) return { success: true } as const;

    const token = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const issued = await shopDb.createCustomerSignInLink(email, tokenHash, new Date(Date.now() + SIGN_IN_LINK_TTL_MS));
    if (!issued) return { success: true } as const;
    try {
      await sendCustomerSignInLink(email, token);
    } catch {
      await shopDb.deleteCustomerSignInLink(email, tokenHash);
      throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Could not send the sign-in email. Please try again later." });
    }
    return { success: true } as const;
  }),
  signInWithLink: publicProcedure.input(z.object({
    token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  })).mutation(async ({ input, ctx }) => {
    const tokenHash = createHash("sha256").update(input.token).digest("hex");
    const email = await shopDb.consumeCustomerSignInLink(tokenHash);
    if (!email) throw new TRPCError({ code: "UNAUTHORIZED", message: "This sign-in link has expired or was already used. Request a new one." });
    ctx.res.cookie(CUSTOMER_COOKIE_NAME, await createCustomerSession(email), { ...getSessionCookieOptions(ctx.req), maxAge: CUSTOMER_SESSION_MS });
    return { success: true } as const;
  }),
  login: publicProcedure.input(credentials).mutation(async ({ input, ctx }) => {
    const account = await shopDb.findCustomer(normalizeCustomerEmail(input.email));
    if (!account || !(await verifyCustomerSecret(input.password, account.passwordHash))) throw new TRPCError({ code: "UNAUTHORIZED", message: "Email or password is incorrect." });
    ctx.res.cookie(CUSTOMER_COOKIE_NAME, await createCustomerSession(account.email), { ...getSessionCookieOptions(ctx.req), maxAge: CUSTOMER_SESSION_MS });
    return { success: true } as const;
  }),
  logout: publicProcedure.mutation(({ ctx }) => {
    ctx.res.clearCookie(CUSTOMER_COOKIE_NAME, { ...getSessionCookieOptions(ctx.req), maxAge: 0 });
    return { success: true } as const;
  }),
  orders: publicProcedure.query(async ({ ctx }) => {
    if (!ctx.customer) throw new TRPCError({ code: "UNAUTHORIZED", message: "Please sign in to view your orders." });
    return shopDb.listCustomerOrders(ctx.customer.email);
  }),
  cancelOrder: publicProcedure.input(z.object({ id: z.number().int().positive(), reason: z.string().trim().min(1).max(500) })).mutation(async ({ input, ctx }) => {
    if (!ctx.customer) throw new TRPCError({ code: "UNAUTHORIZED", message: "Please sign in to manage your orders." });
    await shopDb.cancelCustomerOrder(input.id, ctx.customer.email, input.reason);
    return { success: true } as const;
  }),
});
