import { and, desc, eq, inArray, like, sql } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { getDb } from "./db";
import { orderItems, orders, products } from "../drizzle/schema";
import type { AdminProductSummary, CatalogProduct, CheckoutInput, ProductInput } from "./shopTypes.js";
import { createProductThumbnail } from "./shopImages.js";

function database() {
  return getDb().then(db => {
    if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "The store database is unavailable." });
    return db;
  });
}

function serializeOptions(options: string[]) {
  return JSON.stringify(options.map(option => option.trim()).filter(Boolean));
}

function parseOptions(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === "string") : [];
  } catch {
    return [];
  }
}

function parseImages(value: string, imageUrl: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((image): image is string => typeof image === "string" && image.length > 0) : [imageUrl];
  } catch {
    return [imageUrl];
  }
}

export function shapeProduct(product: typeof products.$inferSelect) {
  return {
    ...product,
    publicId: undefined,
    thumbnailUrl: product.thumbnailUrl ?? product.imageUrl,
    images: parseImages(product.images ?? "[]", product.imageUrl),
    videoUrl: product.videoUrl ?? null,
    options: parseOptions(product.options),
    colors: parseOptions(product.colors ?? "[]"),
  };
}

export async function listCatalog(search?: string, category?: string, limit = 12, cursor = 0): Promise<{ items: CatalogProduct[]; nextCursor?: number }> {
  const db = await database();
  const filters = [eq(products.isActive, true)];
  if (category && category !== "All") filters.push(eq(products.category, category));
  if (search) filters.push(like(products.name, `%${search}%`));
  const rows = await db.select({
    id: products.id, name: products.name, category: products.category, imageUrl: products.imageUrl,
    thumbnailUrl: products.thumbnailUrl,
    price: products.price, stock: products.stock, options: products.options, colors: products.colors,
  }).from(products).where(and(...filters)).orderBy(desc(products.createdAt)).limit(limit + 1).offset(cursor);
  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  return {
    items: await Promise.all(page.map(async ({ options, colors, thumbnailUrl: savedThumbnailUrl, ...product }) => {
      let thumbnailUrl = savedThumbnailUrl;
      if (!thumbnailUrl) {
        thumbnailUrl = await createProductThumbnail(product.imageUrl);
        if (thumbnailUrl !== product.imageUrl) {
          await db.update(products).set({ thumbnailUrl }).where(eq(products.id, product.id));
        }
      }
      return { ...product, imageUrl: thumbnailUrl, publicId: undefined, options: parseOptions(options), colors: parseOptions(colors ?? "[]") };
    })),
    nextCursor: hasMore ? cursor + limit : undefined,
  };
}

export async function listCategories() {
  const db = await database();
  const rows = await db.select({ category: products.category }).from(products).where(eq(products.isActive, true));
  return [...new Set(rows.map(row => row.category))].sort();
}

export async function findProduct(_publicId: string) {
  return null;
  /*
  const id = Number(_publicId);
  const db = await database();
  const [product] = await db.select().from(products).where(and(eq(products.id, id), eq(products.isActive, true))).limit(1);
  return product ? shapeProduct(product) : null;
  */
}

export async function listAdminProducts() {
  const db = await database();
  const rows = await db.select({
    id: products.id, name: products.name, category: products.category, imageUrl: products.imageUrl,
    thumbnailUrl: products.thumbnailUrl, price: products.price, stock: products.stock,
    options: products.options, colors: products.colors, isActive: products.isActive,
  }).from(products).orderBy(desc(products.updatedAt));
  return Promise.all(rows.map(async ({ options, colors, ...product }): Promise<AdminProductSummary> => {
    let thumbnailUrl = product.thumbnailUrl;
    if (!thumbnailUrl) {
      thumbnailUrl = await createProductThumbnail(product.imageUrl);
      if (thumbnailUrl !== product.imageUrl) {
        await db.update(products).set({ thumbnailUrl }).where(eq(products.id, product.id));
      }
    }
    return {
      id: product.id, name: product.name, category: product.category,
      imageUrl: thumbnailUrl, price: product.price, stock: product.stock,
      options: parseOptions(options), colors: parseOptions(colors ?? "[]"), isActive: product.isActive,
    };
  }));
}

export async function findAdminProduct(id: number) {
  const db = await database();
  const [product] = await db.select().from(products).where(eq(products.id, id)).limit(1);
  return product ? shapeProduct(product) : null;
}

export async function saveProduct(input: ProductInput & { id?: number }) {
  const db = await database();
  const values = {
    name: input.name.trim(),
    description: input.description.trim(),
    category: input.category.trim(),
    imageUrl: (input.images?.[0] ?? input.imageUrl).trim(),
    thumbnailUrl: await createProductThumbnail((input.images?.[0] ?? input.imageUrl).trim()),
    images: JSON.stringify(input.images?.length ? input.images : [input.imageUrl]),
    videoUrl: input.videoUrl?.trim() || null,
    price: input.price,
    stock: input.stock,
    options: serializeOptions(input.options),
    colors: serializeOptions(input.colors ?? []),
  };
  if (input.id) {
    await db.update(products).set(values).where(eq(products.id, input.id));
    const [saved] = await db.select().from(products).where(eq(products.id, input.id)).limit(1);
    if (!saved) throw new TRPCError({ code: "NOT_FOUND", message: "Product not found." });
    return shapeProduct(saved);
  }
  const [result] = await db.insert(products).values({ ...values, isActive: true });
  const [saved] = await db.select().from(products).where(eq(products.id, Number(result.insertId))).limit(1);
  if (!saved) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Could not save product." });
  return shapeProduct(saved);
}

export async function setProductVisibility(id: number, isActive: boolean) {
  const db = await database();
  await db.update(products).set({ isActive }).where(eq(products.id, id));
  return { success: true } as const;
}

export async function deleteProduct(id: number) {
  const db = await database();
  const result = await db.delete(products).where(eq(products.id, id));
  if (result[0].affectedRows !== 1) throw new TRPCError({ code: "NOT_FOUND", message: "Product not found." });
  return { success: true } as const;
}

export async function listOrders() {
  const db = await database();
  const allOrders = await db.select().from(orders).orderBy(desc(orders.createdAt));
  if (allOrders.length === 0) return [];
  const orderIds = allOrders.map(order => order.id);
  const allItems = await db.select().from(orderItems).where(inArray(orderItems.orderId, orderIds));
  const grouped = new Map<number, typeof allItems>();
  for (const item of allItems) grouped.set(item.orderId, [...(grouped.get(item.orderId) ?? []), item]);
  return allOrders.map(order => ({ ...order, cancellationReason: order.cancellationReason ?? null, items: grouped.get(order.id) ?? [] }));
}

export async function placeOrder(input: CheckoutInput) {
  const db = await database();
  const quantities = new Map<number, number>();
  for (const item of input.items) quantities.set(item.productId, (quantities.get(item.productId) ?? 0) + item.quantity);
  const ids = [...quantities.keys()];
  return db.transaction(async tx => {
    const found = await tx.select().from(products).where(inArray(products.id, ids)).for("update");
    const byId = new Map(found.map(product => [product.id, product]));
    const lines = input.items.map(item => {
      const product = byId.get(item.productId);
      if (!product || !product.isActive) throw new TRPCError({ code: "BAD_REQUEST", message: "A product in your bag is no longer available. Please refresh your bag." });
      const quantity = quantities.get(item.productId) ?? 0;
      if (product.stock < quantity) throw new TRPCError({ code: "BAD_REQUEST", message: `${product.name} does not have enough stock for that quantity.` });
      const options = parseOptions(product.options);
      if (options.length > 0 && (!item.option || !options.includes(item.option))) {
        throw new TRPCError({ code: "BAD_REQUEST", message: `Please choose an available option for ${product.name}.` });
      }
      if (options.length === 0 && item.option) throw new TRPCError({ code: "BAD_REQUEST", message: `Please refresh your bag and try ${product.name} again.` });
      const colors = parseOptions(product.colors ?? "[]");
      if (colors.length > 0 && (!item.color || !colors.includes(item.color))) {
        throw new TRPCError({ code: "BAD_REQUEST", message: `Please choose an available color for ${product.name}.` });
      }
      if (colors.length === 0 && item.color) throw new TRPCError({ code: "BAD_REQUEST", message: `Please refresh your bag and try ${product.name} again.` });
      const selectedOption = [item.option && `Option: ${item.option}`, item.color && `Color: ${item.color}`].filter(Boolean).join(" · ");
      if (selectedOption.length > 255) throw new TRPCError({ code: "BAD_REQUEST", message: "The selected product options are too long." });
      return {
        orderId: 0,
        productId: product.id,
        productName: product.name,
        unitPrice: product.price,
        quantity: item.quantity,
        selectedOption: selectedOption || null,
      };
    });
    const total = lines.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
    const orderNumber = `LB-${Date.now().toString(36).toUpperCase()}-${randomBytes(3).toString("hex").toUpperCase()}`;
    const [orderResult] = await tx.insert(orders).values({
      orderNumber,
      customerName: input.customerName.trim(),
      phone: input.phone.trim(),
      email: input.email?.trim() || null,
      address: input.address.trim(),
      city: input.city.trim(),
      pincode: input.pincode.trim(),
      notes: input.notes?.trim() || null,
      status: "new",
      total,
    });
    const orderId = Number(orderResult.insertId);
    await tx.insert(orderItems).values(lines.map(line => ({ ...line, orderId })));
    for (const [productId, quantity] of quantities) {
      await tx.update(products)
        .set({ stock: sql`${products.stock} - ${quantity}` })
        .where(and(eq(products.id, productId), sql`${products.stock} >= ${quantity}`));
    }
    return { orderNumber, total };
  });
}

export async function updateOrderStatus(id: number, status: "new" | "confirmed" | "packed" | "shipped" | "delivered" | "cancelled", cancellationReason?: string) {
  const db = await database();
  return db.transaction(async tx => {
    const [current] = await tx.select().from(orders).where(eq(orders.id, id)).for("update").limit(1);
    if (!current) throw new TRPCError({ code: "NOT_FOUND", message: "Order not found." });
    if (current.status === "delivered" && status === "cancelled") {
      throw new TRPCError({ code: "BAD_REQUEST", message: "A delivered order cannot be cancelled." });
    }
    if (current.status !== status && (current.status === "cancelled" || status === "cancelled")) {
      const items = await tx.select().from(orderItems).where(eq(orderItems.orderId, id));
      const quantities = new Map<number, number>();
      for (const item of items) if (item.productId !== null) quantities.set(item.productId, (quantities.get(item.productId) ?? 0) + item.quantity);
      for (const [productId, quantity] of quantities) {
        const [product] = await tx.select().from(products).where(eq(products.id, productId)).for("update").limit(1);
        if (!product) continue;
        if (current.status === "cancelled" && status !== "cancelled" && current.stockRestockedOnCancellation !== false) {
          if (product.stock < quantity) throw new TRPCError({ code: "BAD_REQUEST", message: `Not enough ${product.name} in stock to reopen this order.` });
          await tx.update(products).set({ stock: sql`${products.stock} - ${quantity}` }).where(eq(products.id, productId));
        } else if (current.status !== "cancelled" && status === "cancelled" && ["new", "confirmed", "packed"].includes(current.status)) {
          await tx.update(products).set({ stock: sql`${products.stock} + ${quantity}` }).where(eq(products.id, productId));
        }
      }
    }
    await tx.update(orders).set({
      status,
      cancellationReason: status === "cancelled" ? cancellationReason ?? current.cancellationReason : null,
      stockRestockedOnCancellation: status === "cancelled"
        ? current.status === "cancelled"
          ? current.stockRestockedOnCancellation ?? true
          : ["new", "confirmed", "packed"].includes(current.status)
        : null,
    }).where(eq(orders.id, id));
    const [updated] = await tx.select().from(orders).where(eq(orders.id, id)).limit(1);
    return updated;
  });
}

export async function deleteCancelledOrder(id: number) {
  const db = await database();
  return db.transaction(async tx => {
    const [order] = await tx.select().from(orders).where(eq(orders.id, id)).for("update").limit(1);
    if (!order) throw new TRPCError({ code: "NOT_FOUND", message: "Order not found." });
    if (order.status !== "cancelled") throw new TRPCError({ code: "BAD_REQUEST", message: "Only cancelled orders can be deleted." });
    await tx.delete(orderItems).where(eq(orderItems.orderId, id));
    await tx.delete(orders).where(eq(orders.id, id));
    return { success: true } as const;
  });
}
