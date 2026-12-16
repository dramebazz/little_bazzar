import { useState, type ChangeEvent, type Dispatch, type FormEvent, type SetStateAction } from "react";
import { Link } from "wouter";
import { TRPCClientError } from "@trpc/client";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "../../../server/routers";
import { Archive, ArrowLeft, ClipboardList, LogIn, LogOut, Package, Plus, ShieldCheck, Sparkles, Store, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { formatINR } from "@/lib/shop";
import { getErrorMessage } from "@/lib/errorMessage";

const statuses = ["new", "confirmed", "packed", "shipped", "delivered", "cancelled"] as const;
type OrderStatus = typeof statuses[number];

function isForbidden(error: unknown) {
  return error instanceof TRPCClientError && error.data?.code === "FORBIDDEN";
}

async function compressProductImage(source: string) {
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const element = new Image();
    element.onload = () => resolve(element);
    element.onerror = () => reject(new Error("Could not process the image."));
    element.src = source;
  });
  let scale = Math.min(1, 1000 / Math.max(image.naturalWidth, image.naturalHeight));
  let quality = 0.76;
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Could not process the image.");
  for (let attempt = 0; attempt < 14; attempt += 1) {
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const result = canvas.toDataURL("image/jpeg", quality);
    if (result.length <= 180_000) return result;
    if (quality > 0.52) quality -= 0.12;
    else {
      scale *= 0.8;
      quality = 0.72;
    }
  }
  throw new Error("This photo could not be compressed enough. Choose a smaller image.");
}

async function readProductImage(file: File) {
  const objectUrl = URL.createObjectURL(file);
  try {
    return await compressProductImage(objectUrl);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export default function Admin() {
  const auth = useAuth();
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [section, setSection] = useState<"products" | "orders">("products");
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingProduct, setEditingProduct] = useState<ProductDetails>();
  const [editorImages, setEditorImages] = useState<string[]>([]);
  const [compressingImages, setCompressingImages] = useState(false);
  const [loadingProduct, setLoadingProduct] = useState(false);
  const productsQuery = trpc.shop.admin.products.useQuery(undefined, { enabled: auth.isAuthenticated, retry: false, refetchInterval: 15_000, refetchIntervalInBackground: false });
  const ordersQuery = trpc.shop.admin.orders.useQuery(undefined, { enabled: auth.isAuthenticated, retry: false, refetchInterval: 10_000, refetchIntervalInBackground: false });
  const utils = trpc.useUtils();
  const loginAdmin = trpc.auth.loginAdmin.useMutation({
    onSuccess: async () => { setLoginPassword(""); toast.success("You’re signed in to your shop"); await utils.auth.me.invalidate(); },
    onError: error => toast.error(getErrorMessage(error)),
  });
  const saveProduct = trpc.shop.admin.saveProduct.useMutation({
    onSuccess: async () => { toast.success(editingId ? "Product updated" : "Product added to your shop"); setEditorOpen(false); setEditingProduct(undefined); await Promise.all([utils.shop.admin.products.invalidate(), utils.shop.catalog.invalidate()]); },
    onError: error => toast.error(getErrorMessage(error)),
  });
  const setProductVisibility = trpc.shop.admin.setProductVisibility.useMutation({
    onSuccess: async (_result, variables) => { toast.success(variables.isActive ? "Product restored to your shop" : "Product hidden from your shop"); await Promise.all([utils.shop.admin.products.invalidate(), utils.shop.catalog.invalidate()]); },
    onError: error => toast.error(getErrorMessage(error)),
  });
  const deleteProduct = trpc.shop.admin.deleteProduct.useMutation({
    onSuccess: async () => { toast.success("Product deleted from your shop"); await Promise.all([utils.shop.admin.products.invalidate(), utils.shop.catalog.invalidate()]); },
    onError: error => toast.error(getErrorMessage(error)),
  });
  const updateStatus = trpc.shop.admin.updateOrderStatus.useMutation({
    onSuccess: async () => { toast.success("Order status updated"); await Promise.all([utils.shop.admin.orders.invalidate(), utils.customer.dashboard.invalidate(), utils.shop.catalog.invalidate()]); },
    onError: error => toast.error(getErrorMessage(error)),
  });
  const deleteOrder = trpc.shop.admin.deleteOrder.useMutation({
    onSuccess: async () => { toast.success("Cancelled order deleted"); await Promise.all([utils.shop.admin.orders.invalidate(), utils.customer.dashboard.invalidate()]); },
    onError: error => toast.error(getErrorMessage(error)),
  });
  const products = productsQuery.data ?? [];
  const orders = ordersQuery.data ?? [];
  const activeProducts = products.filter(product => product.isActive);
  const awaiting = orders.filter(order => order.status === "new" || order.status === "confirmed").length;
  const revenue = orders.filter(order => order.status !== "cancelled").reduce((sum, order) => sum + order.total, 0);
  const denied = isForbidden(productsQuery.error) || isForbidden(ordersQuery.error);
  const dataError = !denied && (productsQuery.error || ordersQuery.error);

  async function openEditor(product?: Product) {
    setEditingProduct(undefined);
    setEditingId(product?.id ?? null);
    if (!product) {
      setEditorImages([]);
      setEditorOpen(true);
      return;
    }
    setLoadingProduct(true);
    try {
      const details = await utils.shop.admin.product.fetch({ id: product.id });
      if (!details) throw new Error("This product is no longer available.");
      setEditingProduct(details);
      setEditorImages(details.images?.length ? details.images : [details.imageUrl]);
      setEditorOpen(true);
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not load this product."));
    } finally {
      setLoadingProduct(false);
    }
  }

  function onLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    loginAdmin.mutate({ email: loginEmail, password: loginPassword });
  }

  async function onSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (editorImages.length === 0) {
      toast.error("Please add at least one product photo.");
      return;
    }
    setCompressingImages(true);
    try {
      const images = await Promise.all(editorImages.map(image =>
        image.startsWith("data:image/") && image.length > 180_000 ? compressProductImage(image) : image,
      ));
      setEditorImages(images);
      saveProduct.mutate({
        id: editingId ?? undefined,
        name: String(form.get("name") ?? ""),
        category: String(form.get("category") ?? ""),
        price: Number(form.get("price")),
        stock: Number(form.get("stock")),
        imageUrl: images[0]!,
        images,
        videoUrl: String(form.get("videoUrl") ?? "").trim() || undefined,
        description: String(form.get("description") ?? ""),
        options: String(form.get("options") ?? "").split("\n").map(option => option.trim()).filter(Boolean),
        colors: String(form.get("colors") ?? "").split("\n").map(color => color.trim()).filter(Boolean),
      });
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not compress the product photos."));
    } finally {
      setCompressingImages(false);
    }
  }

  return <div className={`admin-page ${auth.isAuthenticated ? "" : "admin-page-gate"}`}>
    <main className="admin-main">
      <div className="admin-topline"><Link href="/" className="admin-back"><ArrowLeft size={15} /> View storefront</Link><div><span className="online-dot" /> Your seller desk {auth.isAuthenticated && <button className="admin-signout" onClick={() => void auth.logout()}><LogOut size={14} /> Sign out</button>}</div></div>
      {!auth.isAuthenticated && !auth.loading ? <section className="admin-gate"><div className="gate-icon"><ShieldCheck size={28} /></div><span className="eyebrow">OWNER ACCESS</span><h1>Your shop, your way.</h1><p>Sign in with the shop owner email and password to add products and manage customer orders.</p><form className="admin-login-form" onSubmit={onLogin}><label>Email address<input type="email" required maxLength={320} autoComplete="username" value={loginEmail} onChange={event => setLoginEmail(event.target.value)} placeholder="you@example.com" /></label><label>Password<input type="password" required maxLength={128} autoComplete="current-password" value={loginPassword} onChange={event => setLoginPassword(event.target.value)} placeholder="Enter your password" /></label>{loginAdmin.error && <p className="login-error" role="alert">{getErrorMessage(loginAdmin.error)}</p>}<button className="button button-primary full" type="submit" disabled={loginAdmin.isPending}><LogIn size={17} /> {loginAdmin.isPending ? "Signing in…" : "Sign in to manage your shop"}</button></form><Link href="/" className="gate-home">Back to the storefront</Link></section> : null}
      {auth.loading && <div className="admin-loading"><div className="spinner" /> Checking owner access…</div>}
      {auth.isAuthenticated && denied && <section className="admin-gate"><div className="gate-icon"><ShieldCheck size={28} /></div><span className="eyebrow">OWNER ACCESS</span><h1>Only the shop owner can open this desk.</h1><p>This account isn’t linked to the store owner email. If you have just configured the owner address, sign out and back in with that same account.</p><button className="button button-outline" onClick={() => void auth.logout()}><LogOut size={16} /> Sign out and switch account</button><Link href="/" className="gate-home">Back to the storefront</Link></section>}
      {auth.isAuthenticated && dataError && <section className="admin-gate"><div className="gate-icon"><Package size={28} /></div><span className="eyebrow">STORE DATA</span><h1>Store data could not load.</h1><p>{dataError.message || "Check the MongoDB connection and try again."}</p><button className="button button-primary" onClick={() => { void productsQuery.refetch(); void ordersQuery.refetch(); }}>Try again</button></section>}
      {auth.isAuthenticated && !denied && !dataError && <>
        <header className="admin-heading"><div><span className="eyebrow">YOUR STORE AT A GLANCE</span><h1>Good morning{auth.user?.name ? `, ${auth.user.name.split(" ")[0]}` : ""}</h1><p><Sparkles size={18} aria-hidden="true" /> A little care goes a long way. Here's how your shop is doing.</p></div>{section === "products" && <button className="button button-primary" onClick={() => openEditor()}><Plus size={17} /> Add a product</button>}</header>
        <div className="admin-stats">
          <div className="stat-card"><span className="stat-icon rose"><Package size={18} /></span><div><small>LIVE PRODUCTS</small><strong>{productsQuery.isLoading ? "—" : activeProducts.length}</strong><span>available in your shop</span></div></div>
          <div className="stat-card"><span className="stat-icon peach"><ClipboardList size={18} /></span><div><small>ORDERS TO CHECK</small><strong>{ordersQuery.isLoading ? "—" : awaiting}</strong><span>new or being confirmed</span></div></div>
          <div className="stat-card"><span className="stat-icon yellow">₹</span><div><small>ORDER TOTALS</small><strong>{ordersQuery.isLoading ? "—" : formatINR(revenue)}</strong><span>excludes cancelled orders</span></div></div>
        </div>
        <section className="admin-content-card">
          <div className="admin-content-head"><div><div className="admin-tabs"><button onClick={() => setSection("products")} className={section === "products" ? "active" : ""}>Products</button><button onClick={() => setSection("orders")} className={section === "orders" ? "active" : ""}>Orders{awaiting > 0 && <span className="tab-count">{awaiting}</span>}</button></div><p>{section === "products" ? "Keep your little collection up to date." : "Every order, all in one place."}</p></div>{section === "products" && <button className="button button-outline compact-add" onClick={() => openEditor()}><Plus size={16} /> Add product</button>}</div>
          {section === "products" ? <ProductList products={products} loading={productsQuery.isLoading} onEdit={openEditor} onVisibility={(id, isActive) => { if (isActive || window.confirm("Hide this product from the storefront? Existing order history will be kept.")) setProductVisibility.mutate({ id, isActive }); }} onDelete={id => { if (window.confirm("Delete this product permanently? Existing order history will be kept.")) deleteProduct.mutate({ id }); }} /> : <OrderList orders={orders} loading={ordersQuery.isLoading} onStatus={(id, status, cancellationReason) => updateStatus.mutate({ id, status, cancellationReason })} onDelete={id => { if (window.confirm("Permanently delete this cancelled order and its line items? This cannot be undone.")) deleteOrder.mutate({ id }); }} />}
        </section>
        <div className="admin-help"><Store size={16} /> Your store data is saved securely. Hidden products remain in the history of orders they were part of.</div>
      </>}
    </main>
    {loadingProduct && <div className="modal-backdrop" role="status"><div className="admin-loading"><div className="spinner" /> Loading product details…</div></div>}
    {editorOpen && <ProductEditor product={editingProduct} images={editorImages} setImages={setEditorImages} pending={saveProduct.isPending} compressing={compressingImages} onClose={() => { setEditorOpen(false); setEditingProduct(undefined); }} onSave={onSave} />}
  </div>;
}

type Product = inferRouterOutputs<AppRouter>["shop"]["admin"]["products"][number];
type ProductDetails = NonNullable<inferRouterOutputs<AppRouter>["shop"]["admin"]["product"]>;

function ProductList({ products, loading, onEdit, onVisibility, onDelete }: { products: Product[]; loading: boolean; onEdit: (product?: Product) => void; onVisibility: (id: number, isActive: boolean) => void; onDelete: (id: number) => void }) {
  if (loading) return <div className="admin-empty">Loading your products…</div>;
  if (products.length === 0) return <div className="admin-empty"><div className="empty-parcel small-parcel"><Package size={25} /></div><h3>Your shop is ready for its first find</h3><p>Add a product with a photo, price, and a few details. It will appear in the storefront right away.</p><button className="button button-primary" onClick={() => onEdit()}><Plus size={16} /> Add your first product</button></div>;
  return <div className="product-admin-list">{products.map(product => <article className={`product-admin-row ${!product.isActive ? "archived" : ""}`} key={product.id}>
    <img src={product.imageUrl} alt="" /><div className="admin-product-info"><strong>{product.name}</strong><span>{product.category} <i>·</i> {formatINR(product.price)}</span></div><div className="admin-stock"><b>{product.stock}</b><small>in stock</small></div><span className={`status-pill ${product.isActive ? "status-live" : "status-cancelled"}`}>{product.isActive ? "Live" : "Hidden"}</span><div className="row-actions"><button onClick={() => onEdit(product)}>Edit</button><button className={product.isActive ? "archive-action" : "restore-action"} onClick={() => onVisibility(product.id, !product.isActive)} title={product.isActive ? "Hide product" : "Restore product"}>{product.isActive ? <Archive size={15} /> : "Restore"}</button><button className="delete-action" onClick={() => onDelete(product.id)} title="Delete product" aria-label={`Delete ${product.name}`}><Trash2 size={15} /></button></div>
  </article>)}</div>;
}

type AdminOrder = inferRouterOutputs<AppRouter>["shop"]["admin"]["orders"][number];
function OrderList({ orders, loading, onStatus, onDelete }: { orders: AdminOrder[]; loading: boolean; onStatus: (id: number, status: OrderStatus, cancellationReason?: string) => void; onDelete: (id: number) => void }) {
  if (loading) return <div className="admin-empty">Loading your orders…</div>;
  if (orders.length === 0) return <div className="admin-empty"><div className="empty-parcel small-parcel"><ClipboardList size={25} /></div><h3>No orders to show just yet</h3><p>When a customer places an order, you’ll find their details and items here.</p></div>;
  return <div className="orders-list">{orders.map(order => <article className="order-card" key={order.id}>
    <div className="order-card-top"><div><span className="order-number">{order.orderNumber}</span><small>{new Date(order.createdAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</small></div><div className="order-admin-actions"><label className="status-select"><span className={`status-dot status-${order.status}`} /><select value={order.status} aria-label={`Status for order ${order.orderNumber}`} onChange={event => {
      const status = event.target.value as OrderStatus;
      const cancellationReason = status === "cancelled" ? window.prompt("Why is this order being cancelled?")?.trim() : undefined;
      if (status === "cancelled" && !cancellationReason) {
        toast.error("A cancellation reason is required.");
        return;
      }
      onStatus(order.id, status, cancellationReason);
    }}>{statuses.map(status => <option key={status} value={status}>{status.charAt(0).toUpperCase() + status.slice(1)}</option>)}</select></label>{order.status === "cancelled" && <button className="delete-action" onClick={() => onDelete(order.id)} title="Delete cancelled order" aria-label={`Delete cancelled order ${order.orderNumber}`}><Trash2 size={15} /></button>}</div></div>
    <div className="order-card-content"><div className="order-customer"><b>{order.customerName}</b><a href={`tel:${order.phone}`}>{order.phone}</a>{order.email && <span>{order.email}</span>}<p>{order.address}<br />{order.city}, {order.pincode}</p>{order.notes && <small className="order-note">Note: {order.notes}</small>}{order.status === "cancelled" && order.cancellationReason && <small className="order-cancellation-reason">Cancellation reason: {order.cancellationReason}</small>}</div><div className="order-items">{order.items.map(item => <div key={item.id}><span>{item.quantity} × {item.productName}{item.selectedOption ? ` · ${item.selectedOption}` : ""}</span><b>{formatINR(item.unitPrice * item.quantity)}</b></div>)}<div className="order-total"><span>Cash on delivery</span><strong>{formatINR(order.total)}</strong></div></div></div>
  </article>)}</div>;
}

function ProductEditor({ product, images: editorImages, setImages: setEditorImages, pending, compressing, onClose, onSave }: { product?: ProductDetails; images: string[]; setImages: Dispatch<SetStateAction<string[]>>; pending: boolean; compressing: boolean; onClose: () => void; onSave: (event: FormEvent<HTMLFormElement>) => void }) {
  async function onImageChange(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (files.length === 0) return;
    if (editorImages.length + files.length > 5) {
      toast.error("A product can have up to 5 photos.");
      return;
    }
    const unsupported = files.find(file => !["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.type) || file.size > 3 * 1024 * 1024);
    if (unsupported) {
      toast.error("Choose JPG, PNG, WEBP or GIF photos, each 3 MB or smaller.");
      return;
    }
    try {
      const images = await Promise.all(files.map(readProductImage));
      setEditorImages(current => [...current, ...images]);
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not process the photos."));
    }
  }

  return <div className="modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}><section className="product-editor" role="dialog" aria-modal="true" aria-labelledby="editor-title">
    <div className="editor-heading"><div><span className="eyebrow">YOUR COLLECTION</span><h2 id="editor-title">{product ? "A little update" : "Add a new find"}</h2></div><button className="icon-button" onClick={onClose} aria-label="Close editor"><X size={19} /></button></div>
    <form onSubmit={onSave} className="editor-form">
      <label>Product name<input name="name" required minLength={2} maxLength={255} defaultValue={product?.name ?? ""} placeholder="e.g. Everyday cotton kurta" /></label>
      <div className="form-row"><label><span>Category</span><input name="category" required defaultValue={product?.category ?? ""} placeholder="e.g. Clothing" /></label><label><span>Price <small>(₹)</small></span><input name="price" type="number" required min={1} step={1} defaultValue={product?.price ?? ""} placeholder="499" /></label></div>
      <div className="form-row"><label>Stock available<input name="stock" type="number" required min={0} step={1} defaultValue={product?.stock ?? 1} /></label><label>Product photos<input name="images" type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple onChange={event => void onImageChange(event)} /><small>JPG, PNG, WEBP or GIF · max 3 MB each · up to 5 photos</small></label></div>
      {editorImages.length > 0 && <div className="product-photo-previews">{editorImages.map((image, index) => <div className="image-preview" key={`${index}-${image.slice(0, 24)}`}><img src={image} alt={`Product photo ${index + 1}`} /><span>{index === 0 ? "Main photo" : `Photo ${index + 1}`}</span><button type="button" onClick={() => setEditorImages(current => current.filter((_, photoIndex) => photoIndex !== index))} aria-label={`Remove photo ${index + 1}`}><X size={14} /></button></div>)}</div>}
      <label>Product video URL <small>(optional · YouTube, Vimeo or direct MP4/WEBM/OGG link)</small><input name="videoUrl" type="url" maxLength={2048} defaultValue={product?.videoUrl ?? ""} placeholder="https://youtu.be/..." /></label>
      <label>Description<textarea name="description" rows={3} required minLength={5} defaultValue={product?.description ?? ""} placeholder="A few helpful details for shoppers" /></label>
      <label>Size / options <small>(optional, one per line)</small><textarea name="options" rows={3} defaultValue={product?.options.join("\n") ?? ""} placeholder={"Small\nMedium\nLarge"} /><span className="field-help">Add the sizes or options customers can select.</span></label>
      <label>Colors <small>(optional, one per line)</small><textarea name="colors" rows={3} defaultValue={product?.colors?.join("\n") ?? ""} placeholder={"Black\nWhite\nBlue"} /><span className="field-help">For one photo per color, keep the color order the same as the photo order.</span></label>
      <div className="editor-footer"><button type="button" className="button button-outline" onClick={onClose}>Cancel</button><button type="submit" className="button button-primary" disabled={pending || compressing}>{compressing ? "Optimizing photos…" : pending ? "Saving…" : product ? "Save changes" : "Add to storefront"}</button></div>
    </form>
  </section></div>;
}
