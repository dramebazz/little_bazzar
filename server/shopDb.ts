import * as mongo from "./shopMongoDb.js";
import type { CatalogProduct, CheckoutInput, ProductInput } from "./shopTypes.js";

export type { CheckoutInput, ProductInput } from "./shopTypes.js";

async function adapter() {
  return process.env.MONGODB_URI ? mongo : import("./shopMysqlDb.js");
}

export async function listCatalog(search?: string, category?: string, limit = 12, cursor = 0): Promise<{ items: CatalogProduct[]; nextCursor?: number }> {
  return (await adapter()).listCatalog(search, category, limit, cursor);
}

export async function listCategories() {
  return (await adapter()).listCategories();
}

export async function findProductByPublicId(publicId: string) {
  return (await adapter()).findProduct(publicId);
}

export const findProduct = findProductByPublicId;

export async function listAdminProducts() {
  return (await adapter()).listAdminProducts();
}

export async function findAdminProduct(id: number) {
  return (await adapter()).findAdminProduct(id);
}

export async function saveProduct(input: ProductInput & { id?: number }) {
  return (await adapter()).saveProduct(input);
}

export async function setProductVisibility(id: number, isActive: boolean) {
  return (await adapter()).setProductVisibility(id, isActive);
}

export async function deleteProduct(id: number) {
  return (await adapter()).deleteProduct(id);
}

export async function listOrders() {
  return (await adapter()).listOrders();
}

export async function placeOrder(input: CheckoutInput) {
  return (await adapter()).placeOrder(input);
}

export async function findCustomer(email: string) {
  if (process.env.MONGODB_URI) return mongo.findCustomer(email);
  return null;
}

export async function createCustomer(input: Parameters<typeof mongo.createCustomer>[0]) {
  return mongo.createCustomer(input);
}

export async function createCustomerPasswordReset(email: string, tokenHash: string, expiresAt: Date) {
  if (!process.env.MONGODB_URI) throw new Error("Customer password recovery requires the MongoDB shop adapter.");
  return mongo.createCustomerPasswordReset(email, tokenHash, expiresAt);
}

export async function deleteCustomerPasswordReset(email: string, tokenHash: string) {
  return mongo.deleteCustomerPasswordReset(email, tokenHash);
}

export async function hasCustomerPasswordReset(tokenHash: string) {
  return mongo.hasCustomerPasswordReset(tokenHash);
}

export async function resetCustomerPassword(tokenHash: string, passwordHash: string) {
  if (!process.env.MONGODB_URI) throw new Error("Customer password recovery requires the MongoDB shop adapter.");
  return mongo.resetCustomerPassword(tokenHash, passwordHash);
}

export async function createCustomerSignInLink(email: string, tokenHash: string, expiresAt: Date) {
  if (!process.env.MONGODB_URI) throw new Error("Customer sign-in links require the MongoDB shop adapter.");
  return mongo.createCustomerSignInLink(email, tokenHash, expiresAt);
}

export async function deleteCustomerSignInLink(email: string, tokenHash: string) {
  return mongo.deleteCustomerSignInLink(email, tokenHash);
}

export async function consumeCustomerSignInLink(tokenHash: string) {
  if (!process.env.MONGODB_URI) throw new Error("Customer sign-in links require the MongoDB shop adapter.");
  return mongo.consumeCustomerSignInLink(tokenHash);
}

export async function listCustomerOrders(email: string) {
  if (process.env.MONGODB_URI) return mongo.listCustomerOrders(email);
  return [];
}

export async function updateOrderStatus(id: number, status: Parameters<typeof mongo.updateOrderStatus>[1], cancellationReason?: string) {
  if (process.env.MONGODB_URI) return mongo.updateOrderStatus(id, status, undefined, cancellationReason);
  return (await adapter()).updateOrderStatus(id, status, cancellationReason);
}

export async function deleteCancelledOrder(id: number) {
  return (await adapter()).deleteCancelledOrder(id);
}

export async function cancelCustomerOrder(id: number, email: string, reason: string) {
  if (process.env.MONGODB_URI) return mongo.updateOrderStatus(id, "cancelled", email, reason);
  throw new Error("Customer order cancellation requires the MongoDB shop adapter.");
}
