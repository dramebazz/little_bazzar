import { randomBytes } from "node:crypto";
import { MongoClient, type Collection, type ClientSession, type Document } from "mongodb";
import { TRPCError } from "@trpc/server";
import type { AdminProductSummary, CatalogProduct, CheckoutInput, OrderStatus, ProductInput } from "./shopTypes.js";
import { createProductThumbnail } from "./shopImages.js";

export type ProductRecord = {
  id: number; publicId?: string; name: string; description: string; category: string; imageUrl: string; thumbnailUrl?: string;
  images?: string[]; videoUrl?: string | null;
  price: number; stock: number; options: string[]; colors?: string[]; isActive: boolean; createdAt: Date; updatedAt: Date;
};
export type OrderItemRecord = {
  id: number; orderId: number; productId: number | null; productName: string; unitPrice: number;
  quantity: number; selectedOption: string | null;
};
export type CustomerOrderItem = OrderItemRecord & {
  imageUrl: string | null; publicId: string | null; isActive: boolean;
};
export type OrderRecord = {
  id: number; orderNumber: string; customerName: string; phone: string; email: string | null;
  address: string; city: string; pincode: string; notes: string | null; status: OrderStatus;
  total: number; createdAt: Date; updatedAt: Date; cancellationReason?: string | null;
  stockRestockedOnCancellation?: boolean | null;
};
export type CustomerAccountDoc = {
  _id?: unknown;
  email: string;
  name: string;
  passwordHash: string;
  createdAt: Date;
  updatedAt: Date;
};
type CustomerPasswordResetDoc = {
  _id?: unknown;
  email: string;
  tokenHash: string;
  expiresAt: Date;
  createdAt: Date;
};
type CustomerSignInLinkDoc = {
  _id?: unknown;
  email: string;
  tokenHash: string;
  expiresAt: Date;
  createdAt: Date;
};
export type ShopOrderStatus = OrderStatus;
type ProductDoc = Omit<ProductRecord, "options" | "colors"> & { options: string[]; colors?: string[] };
type OrderDoc = OrderRecord & { items: OrderItemRecord[] };
const PUBLIC_ID_ALPHABET = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function createPublicId() {
  const bytes = randomBytes(12);
  return Array.from(bytes, byte => PUBLIC_ID_ALPHABET[byte % PUBLIC_ID_ALPHABET.length]).join("");
}

let clientPromise: Promise<MongoClient> | undefined;
let indexesPromise: Promise<void> | undefined;
let publicIndexesPromise: Promise<void> | undefined;
function mongoClient(): Promise<MongoClient> {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "The store database is unavailable." });
  if (!clientPromise) {
    const client = new MongoClient(uri);
    clientPromise = client.connect().catch((error: unknown) => { clientPromise = undefined; throw error; });
  }
  return clientPromise!;
}
async function ensurePublicIndexes(client: MongoClient) {
  const db = client.db();
  if (!publicIndexesPromise) {
    const products = db.collection("shop_products");
    publicIndexesPromise = Promise.all([
      products.createIndex({ isActive: 1, createdAt: -1 }),
      products.createIndex({ isActive: 1, category: 1, createdAt: -1 }),
      products.createIndex({ publicId: 1 }, { unique: true, sparse: true }),
    ]).then(() => undefined).catch(error => { publicIndexesPromise = undefined; throw error; });
  }
  await publicIndexesPromise;
}
async function collections() {
  const client = await mongoClient();
  const db = client.db();
  if (!indexesPromise) {
    indexesPromise = Promise.all([
      db.collection("shop_products").createIndex({ id: 1 }, { unique: true }),
      db.collection("shop_orders").createIndex({ id: 1 }, { unique: true }),
      db.collection("shop_orders").createIndex({ orderNumber: 1 }, { unique: true }),
      db.collection("shop_orders").createIndex(
        { email: 1, createdAt: -1 },
        { collation: { locale: "en", strength: 2 } },
      ),
      db.collection("shop_products").createIndex({ isActive: 1, createdAt: -1 }),
      db.collection("shop_products").createIndex({ publicId: 1 }, { unique: true, sparse: true }),
      db.collection("shop_orders").createIndex({ createdAt: -1 }),
      db.collection("shop_order_items").createIndex({ orderId: 1 }),
      db.collection("customer_accounts").createIndex({ email: 1 }, { unique: true }),
      db.collection("customer_password_resets").createIndex({ email: 1 }, { unique: true }),
      db.collection("customer_password_resets").createIndex({ tokenHash: 1 }, { unique: true }),
      db.collection("customer_password_resets").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      db.collection("customer_sign_in_links").createIndex({ email: 1 }, { unique: true }),
      db.collection("customer_sign_in_links").createIndex({ tokenHash: 1 }, { unique: true }),
      db.collection("customer_sign_in_links").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    ]).then(() => undefined).catch(error => { indexesPromise = undefined; throw error; });
  }
  await indexesPromise;
  return {
    client,
    products: db.collection<ProductDoc>("shop_products"),
    orders: db.collection<OrderDoc>("shop_orders"),
    items: db.collection<OrderItemRecord & Document>("shop_order_items"),
    counters: db.collection<{ _id: string; value: number } & Document>("shop_counters"),
    customers: db.collection<CustomerAccountDoc & Document>("customer_accounts"),
    passwordResets: db.collection<CustomerPasswordResetDoc & Document>("customer_password_resets"),
    signInLinks: db.collection<CustomerSignInLinkDoc & Document>("customer_sign_in_links"),
  };
}
async function nextId(counters: Collection<{ _id: string; value: number } & Document>, key: string, session?: ClientSession) {
  const result = await counters.findOneAndUpdate(
    { _id: key },
    { $inc: { value: 1 } },
    { upsert: true, returnDocument: "after", ...(session ? { session } : {}) },
  );
  if (!result) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Could not allocate a store record ID." });
  return result.value;
}
function productShape(doc: ProductDoc): ProductRecord {
  const images = Array.isArray(doc.images) ? doc.images.filter((image): image is string => typeof image === "string" && image.length > 0) : [];
  return {
    ...doc,
    images: images.length ? images : [doc.imageUrl],
    videoUrl: typeof doc.videoUrl === "string" ? doc.videoUrl : null,
    options: Array.isArray(doc.options) ? doc.options.filter((x): x is string => typeof x === "string") : [],
    colors: Array.isArray(doc.colors) ? doc.colors.filter((x): x is string => typeof x === "string") : [],
  };
}
function cleanOptions(options: string[]) { return options.map(option => option.trim()).filter(Boolean); }
function unavailable() { return new TRPCError({ code: "BAD_REQUEST", message: "A product in your bag is no longer available. Please refresh your bag." }); }

async function ensureProductThumbnail(products: Collection<ProductDoc>, product: ProductDoc) {
  if (product.thumbnailUrl) return product.thumbnailUrl;
  const thumbnailUrl = await createProductThumbnail(product.imageUrl);
  if (thumbnailUrl !== product.imageUrl) {
    await products.updateOne({ id: product.id, thumbnailUrl: { $exists: false } }, { $set: { thumbnailUrl } });
  }
  product.thumbnailUrl = thumbnailUrl;
  return thumbnailUrl;
}

export async function listCatalog(search?: string, category?: string, limit = 12, cursor = 0): Promise<{ items: CatalogProduct[]; nextCursor?: number }> {
  const client = await mongoClient();
  await ensurePublicIndexes(client);
  const products = client.db().collection<ProductDoc>("shop_products");
  const filter: Document = { isActive: true };
  if (category && category !== "All") filter.category = category;
  if (search) filter.name = { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" };
  const rows = await products.find(filter, { projection: { _id: 0, id: 1, publicId: 1, name: 1, category: 1, imageUrl: 1, thumbnailUrl: 1, price: 1, stock: 1, options: 1, colors: 1 } }).sort({ createdAt: -1 }).skip(cursor).limit(limit + 1).toArray();
  const hasMore = rows.length > limit;
  if (hasMore) rows.pop();
  const items: CatalogProduct[] = await Promise.all(rows.map(async row => {
    if (!row.publicId) {
      const publicId = createPublicId();
      const result = await products.updateOne({ id: row.id, publicId: { $exists: false } }, { $set: { publicId } });
      if (result.modifiedCount === 1) row.publicId = publicId;
      else row.publicId = (await products.findOne({ id: row.id }, { projection: { publicId: 1 } }))?.publicId;
    }
    return {
      id: row.id, publicId: row.publicId, name: row.name, category: row.category,
      imageUrl: await ensureProductThumbnail(products, row), price: row.price, stock: row.stock,
      options: Array.isArray(row.options) ? row.options.filter((option): option is string => typeof option === "string") : [],
      colors: Array.isArray(row.colors) ? row.colors.filter((color): color is string => typeof color === "string") : [],
    };
  }));
  return { items, nextCursor: hasMore ? cursor + limit : undefined };
}
export async function listCategories() {
  const client = await mongoClient();
  await ensurePublicIndexes(client);
  const products = client.db().collection<ProductDoc>("shop_products");
  const categories = await products.distinct("category", { isActive: true });
  return categories.filter((category): category is string => typeof category === "string" && category.length > 0).sort();
}
export async function findProductByPublicId(publicId: string) {
  const client = await mongoClient();
  await ensurePublicIndexes(client);
  const products = client.db().collection<ProductDoc>("shop_products");
  const product = await products.findOne({ publicId, isActive: true });
  return product ? productShape(product) : null;
}
export const findProduct = findProductByPublicId;
export async function listAdminProducts() {
  const { products } = await collections();
  const rows = await products.find({}, { projection: { _id: 0, id: 1, publicId: 1, name: 1, category: 1, imageUrl: 1, thumbnailUrl: 1, price: 1, stock: 1, options: 1, colors: 1, isActive: 1 } }).sort({ updatedAt: -1 }).toArray();
  for (const row of rows) if (!row.publicId) {
    const publicId = createPublicId();
    await products.updateOne({ id: row.id, publicId: { $exists: false } }, { $set: { publicId } });
    row.publicId = publicId;
  }
  return Promise.all(rows.map(async row => ({
    id: row.id,
    publicId: row.publicId,
    name: row.name,
    category: row.category,
    imageUrl: await ensureProductThumbnail(products, row),
    price: row.price,
    stock: row.stock,
    options: row.options ?? [],
    colors: row.colors ?? [],
    isActive: row.isActive,
  } satisfies AdminProductSummary)));
}
export async function findAdminProduct(id: number) {
  const { products } = await collections();
  const product = await products.findOne({ id });
  return product ? productShape(product) : null;
}
export async function findCustomer(email: string) {
  const { customers } = await collections();
  return customers.findOne({ email: email.trim().toLowerCase() });
}
export async function createCustomer(input: Omit<CustomerAccountDoc, "_id" | "createdAt" | "updatedAt">) {
  const { customers } = await collections();
  const now = new Date();
  const account = { ...input, createdAt: now, updatedAt: now };
  await customers.insertOne(account);
  return account;
}
export async function createCustomerPasswordReset(email: string, tokenHash: string, expiresAt: Date) {
  const { passwordResets } = await collections();
  const normalizedEmail = email.trim().toLowerCase();
  const now = new Date();
  const cooldownBefore = new Date(now.getTime() - 60_000);
  const update = await passwordResets.updateOne(
    { email: normalizedEmail, createdAt: { $lte: cooldownBefore } },
    { $set: { tokenHash, expiresAt, createdAt: now } },
  );
  if (update.modifiedCount === 1) return true;
  try {
    await passwordResets.insertOne({ email: normalizedEmail, tokenHash, expiresAt, createdAt: now });
    return true;
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === 11000) return false;
    throw error;
  }
}
export async function deleteCustomerPasswordReset(email: string, tokenHash: string) {
  const { passwordResets } = await collections();
  await passwordResets.deleteOne({ email: email.trim().toLowerCase(), tokenHash });
}
export async function hasCustomerPasswordReset(tokenHash: string) {
  const { passwordResets } = await collections();
  return Boolean(await passwordResets.findOne({ tokenHash, expiresAt: { $gt: new Date() } }, { projection: { _id: 1 } }));
}
export async function resetCustomerPassword(tokenHash: string, passwordHash: string) {
  const { customers, passwordResets } = await collections();
  const reset = await passwordResets.findOneAndDelete({ tokenHash, expiresAt: { $gt: new Date() } });
  if (!reset) return false;
  const result = await customers.updateOne(
    { email: reset.email },
    { $set: { passwordHash, updatedAt: new Date() }, $unset: { recoveryQuestion: "", recoveryAnswerHash: "" } },
  );
  return result.matchedCount === 1;
}
export async function createCustomerSignInLink(email: string, tokenHash: string, expiresAt: Date) {
  const { signInLinks } = await collections();
  const normalizedEmail = email.trim().toLowerCase();
  const now = new Date();
  const cooldownBefore = new Date(now.getTime() - 60_000);
  const update = await signInLinks.updateOne(
    { email: normalizedEmail, createdAt: { $lte: cooldownBefore } },
    { $set: { tokenHash, expiresAt, createdAt: now } },
  );
  if (update.modifiedCount === 1) return true;
  try {
    await signInLinks.insertOne({ email: normalizedEmail, tokenHash, expiresAt, createdAt: now });
    return true;
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === 11000) return false;
    throw error;
  }
}
export async function deleteCustomerSignInLink(email: string, tokenHash: string) {
  const { signInLinks } = await collections();
  await signInLinks.deleteOne({ email: email.trim().toLowerCase(), tokenHash });
}
export async function consumeCustomerSignInLink(tokenHash: string) {
  const { customers, signInLinks } = await collections();
  const link = await signInLinks.findOneAndDelete({ tokenHash, expiresAt: { $gt: new Date() } });
  if (!link) return null;
  const account = await customers.findOne({ email: link.email }, { projection: { email: 1 } });
  return account?.email ?? null;
}
export async function listCustomerOrders(email: string) {
  const { orders, items, products } = await collections();
  const allOrders = await orders.find({ email: email.trim() })
    .collation({ locale: "en", strength: 2 })
    .sort({ createdAt: -1 })
    .toArray();
  if (allOrders.length === 0) return [];
  const allItems = await items.find({ orderId: { $in: allOrders.map(order => order.id) } }).toArray();
  const productIds = allItems.flatMap(item => item.productId === null ? [] : [item.productId]);
  const linkedProducts = await products.find({ id: { $in: productIds } })
    .project({ id: 1, publicId: 1, imageUrl: 1, thumbnailUrl: 1, isActive: 1 })
    .toArray();
  await Promise.all(linkedProducts.map(product => ensureProductThumbnail(products, product as ProductDoc)));
  const productLinks = new Map(linkedProducts.map(product => [product.id, product]));
  const grouped = new Map<number, CustomerOrderItem[]>();
  for (const item of allItems) {
    const product = item.productId === null ? undefined : productLinks.get(item.productId);
    grouped.set(item.orderId, [...(grouped.get(item.orderId) ?? []), {
      ...item,
      imageUrl: product?.thumbnailUrl ?? product?.imageUrl ?? null,
      publicId: product?.publicId ?? null,
      isActive: product?.isActive ?? false,
    }]);
  }
  return allOrders.map(({ _id: _orderId, items: _embeddedItems, ...order }) => ({ ...order, items: grouped.get(order.id) ?? [] }));
}
export async function saveProduct(input: ProductInput & { id?: number }) {
  const { products, counters } = await collections();
  const now = new Date();
  const images = input.images?.length ? input.images : [input.imageUrl];
  const values = {
    name: input.name.trim(), description: input.description.trim(), category: input.category.trim(),
    imageUrl: images[0]!.trim(), thumbnailUrl: await createProductThumbnail(images[0]!.trim()), images: images.map(image => image.trim()), videoUrl: input.videoUrl?.trim() || null,
    price: input.price, stock: input.stock, options: cleanOptions(input.options), colors: cleanOptions(input.colors ?? []), updatedAt: now,
  };
  if (input.id) {
    const result = await products.findOneAndUpdate({ id: input.id }, { $set: values }, { returnDocument: "after" });
    if (!result) throw new TRPCError({ code: "NOT_FOUND", message: "Product not found." });
    return productShape(result);
  }
  const id = await nextId(counters, "product");
  const inserted: ProductDoc = { id, publicId: createPublicId(), ...values, isActive: true, createdAt: now };
  await products.insertOne(inserted);
  return productShape(inserted);
}
export async function setProductVisibility(id: number, isActive: boolean) {
  const { products } = await collections();
  await products.updateOne({ id }, { $set: { isActive, updatedAt: new Date() } });
  return { success: true } as const;
}
export async function deleteProduct(id: number) {
  const { products } = await collections();
  const result = await products.deleteOne({ id });
  if (result.deletedCount !== 1) throw new TRPCError({ code: "NOT_FOUND", message: "Product not found." });
  return { success: true } as const;
}
export async function listOrders() {
  const { orders, items } = await collections();
  const [allOrders, allItems] = await Promise.all([orders.find({}).sort({ createdAt: -1 }).toArray(), items.find({}).toArray()]);
  const grouped = new Map<number, OrderItemRecord[]>();
  for (const item of allItems) grouped.set(item.orderId, [...(grouped.get(item.orderId) ?? []), item]);
  return allOrders.map(({ _id: _orderId, ...order }) => ({ ...order, cancellationReason: order.cancellationReason ?? null, items: grouped.get(order.id) ?? [] }));
}
export async function placeOrder(input: CheckoutInput) {
  const { client, products, orders, items, counters } = await collections();
  const quantities = new Map<number, number>();
  for (const line of input.items) quantities.set(line.productId, (quantities.get(line.productId) ?? 0) + line.quantity);
  const session = client.startSession();
  let result!: { orderNumber: string; total: number };
  try {
    await session.withTransaction(async () => {
      const found = await products.find({ id: { $in: [...quantities.keys()] } }, { session }).toArray();
      const byId = new Map<number, ProductDoc>(found.map(product => [product.id, product] as [number, ProductDoc]));
      const snapshots = input.items.map(line => {
        const product = byId.get(line.productId);
        if (!product || !product.isActive) throw unavailable();
        const quantity = quantities.get(line.productId) ?? 0;
        if (product.stock < quantity) throw new TRPCError({ code: "BAD_REQUEST", message: `${product.name} does not have enough stock for that quantity.` });
        if (product.options.length > 0 && (!line.option || !product.options.includes(line.option))) throw new TRPCError({ code: "BAD_REQUEST", message: `Please choose an available option for ${product.name}.` });
        if (product.options.length === 0 && line.option) throw new TRPCError({ code: "BAD_REQUEST", message: `Please refresh your bag and try ${product.name} again.` });
        const colors = product.colors ?? [];
        if (colors.length > 0 && (!line.color || !colors.includes(line.color))) throw new TRPCError({ code: "BAD_REQUEST", message: `Please choose an available color for ${product.name}.` });
        if (colors.length === 0 && line.color) throw new TRPCError({ code: "BAD_REQUEST", message: `Please refresh your bag and try ${product.name} again.` });
        const selectedOption = [line.option && `Option: ${line.option}`, line.color && `Color: ${line.color}`].filter(Boolean).join(" · ");
        if (selectedOption.length > 255) throw new TRPCError({ code: "BAD_REQUEST", message: "The selected product options are too long." });
        return { productId: product.id, productName: product.name, unitPrice: product.price, quantity: line.quantity, selectedOption: selectedOption || null };
      });
      // Conditional decrements prevent overselling; transaction aborts all stock changes if any line races.
      for (const [productId, quantity] of quantities) {
        const update = await products.updateOne({ id: productId, isActive: true, stock: { $gte: quantity } }, { $inc: { stock: -quantity }, $set: { updatedAt: new Date() } }, { session });
        if (update.modifiedCount !== 1) {
          const latest = await products.findOne({ id: productId }, { session });
          if (!latest || !latest.isActive) throw unavailable();
          throw new TRPCError({ code: "BAD_REQUEST", message: `${latest.name} does not have enough stock for that quantity.` });
        }
      }
      const now = new Date();
      const orderId = await nextId(counters, "order", session);
      const orderNumber = `LB-${Date.now().toString(36).toUpperCase()}-${randomBytes(3).toString("hex").toUpperCase()}`;
      const total = snapshots.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
      const order: OrderDoc = { id: orderId, orderNumber, customerName: input.customerName.trim(), phone: input.phone.trim(), email: input.email?.trim().toLowerCase() || null, address: input.address.trim(), city: input.city.trim(), pincode: input.pincode.trim(), notes: input.notes?.trim() || null, status: "new", total, createdAt: now, updatedAt: now, items: [] };
      await orders.insertOne(order, { session });
      const itemRows = [];
      for (const line of snapshots) itemRows.push({ id: await nextId(counters, "orderItem", session), orderId, ...line });
      await items.insertMany(itemRows, { session });
      result = { orderNumber, total };
    }, { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } });
    return result;
  } finally { await session.endSession(); }
}
export async function updateOrderStatus(id: number, status: OrderStatus, customerEmail?: string, cancellationReason?: string): Promise<OrderRecord> {
  const { client, products, orders, items } = await collections();
  const session = client.startSession();
  let updated: OrderRecord | null = null;
  try {
    await session.withTransaction(async () => {
      const current = await orders.findOne(customerEmail ? { id, email: customerEmail.trim().toLowerCase() } : { id }, { session });
      if (!current) throw new TRPCError({ code: "NOT_FOUND", message: "Order not found." });
      if (customerEmail && status === "cancelled" && !["new", "confirmed", "packed"].includes(current.status)) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "This order can no longer be cancelled because it has already been shipped or completed." });
      }
      if (current.status !== status && (current.status === "cancelled" || status === "cancelled")) {
        const lines = await items.find({ orderId: id }, { session }).toArray();
        const quantities = new Map<number, number>();
        for (const line of lines) if (line.productId !== null) quantities.set(line.productId, (quantities.get(line.productId) ?? 0) + line.quantity);
        for (const [productId, quantity] of quantities) {
          const product = await products.findOne({ id: productId }, { session });
          if (!product) continue;
          if (current.status === "cancelled" && status !== "cancelled" && current.stockRestockedOnCancellation !== false) {
            const res = await products.updateOne({ id: productId, stock: { $gte: quantity } }, { $inc: { stock: -quantity }, $set: { updatedAt: new Date() } }, { session });
            if (res.modifiedCount !== 1) throw new TRPCError({ code: "BAD_REQUEST", message: `Not enough ${product.name} in stock to reopen this order.` });
          } else if (current.status !== "cancelled" && status === "cancelled" && ["new", "confirmed", "packed"].includes(current.status)) {
            await products.updateOne({ id: productId }, { $inc: { stock: quantity }, $set: { updatedAt: new Date() } }, { session });
          }
        }
      }
      if (current.status === "delivered" && status === "cancelled") {
        throw new TRPCError({ code: "BAD_REQUEST", message: "A delivered order cannot be cancelled." });
      }
      const update = {
        status,
        updatedAt: new Date(),
        ...(status === "cancelled" && cancellationReason ? { cancellationReason } : {}),
        ...(status === "cancelled" ? {
          stockRestockedOnCancellation: current.status === "cancelled"
            ? current.stockRestockedOnCancellation ?? true
            : ["new", "confirmed", "packed"].includes(current.status),
        } : {}),
      };
      await orders.updateOne(
        { id },
        status === "cancelled"
          ? { $set: update }
          : { $set: update, $unset: { cancellationReason: "", stockRestockedOnCancellation: "" } },
        { session },
      );
      const { _id: _mongoId, items: _embeddedItems, ...record } = current;
      updated = { ...record, ...update };
    }, { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } });
    if (!updated) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Could not update order status." });
    return updated;
  } finally { await session.endSession(); }
}

export async function deleteCancelledOrder(id: number) {
  const { client, orders, items } = await collections();
  const session = client.startSession();
  try {
    await session.withTransaction(async () => {
      const order = await orders.findOne({ id }, { session });
      if (!order) throw new TRPCError({ code: "NOT_FOUND", message: "Order not found." });
      if (order.status !== "cancelled") throw new TRPCError({ code: "BAD_REQUEST", message: "Only cancelled orders can be deleted." });
      await items.deleteMany({ orderId: id }, { session });
      await orders.deleteOne({ id }, { session });
    }, { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } });
    return { success: true } as const;
  } finally {
    await session.endSession();
  }
}
