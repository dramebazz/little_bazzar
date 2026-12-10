import { createTransport, type Transporter } from "nodemailer";
import { TRPCError } from "@trpc/server";
import { ENV } from "./env.js";

let transporter: Transporter | undefined;

function getTransporter() {
  if (!ENV.gmailUser || !ENV.gmailAppPassword) {
    throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Password recovery email is not configured. Please contact the store." });
  }
  if (!transporter) {
    transporter = createTransport({
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      auth: { user: ENV.gmailUser, pass: ENV.gmailAppPassword },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    });
  }
  return transporter;
}

function getPublicBaseUrl() {
  if (!ENV.publicAppUrl) {
    throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Password recovery email is not configured. Please contact the store." });
  }
  let url: URL;
  try {
    url = new URL(ENV.publicAppUrl);
  } catch {
    throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Password recovery email is not configured. Please contact the store." });
  }
  if (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))) {
    throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Password recovery email is not configured. Please contact the store." });
  }
  return url.origin;
}

export function assertPasswordResetEmailConfigured() {
  getTransporter();
  getPublicBaseUrl();
}

export async function sendCustomerPasswordReset(email: string, token: string) {
  const resetUrl = new URL("/account", getPublicBaseUrl());
  resetUrl.searchParams.set("resetToken", token);
  await getTransporter().sendMail({
    from: { name: "Little Bazaar", address: ENV.gmailUser },
    to: email,
    subject: "Reset your Little Bazaar password",
    text: `Use this link to reset your Little Bazaar password. It expires in 30 minutes:\n\n${resetUrl.toString()}\n\nIf you did not request this, you can ignore this email.`,
    html: `<p>Use the link below to reset your Little Bazaar password. It expires in 30 minutes.</p><p><a href="${resetUrl.toString()}">Reset your password</a></p><p>If you did not request this, you can ignore this email.</p>`,
  });
}
