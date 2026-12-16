export type ProductInput = {
  name: string;
  description: string;
  category: string;
  imageUrl: string;
  images?: string[];
  videoUrl?: string | null;
  price: number;
  stock: number;
  options: string[];
  colors?: string[];
};

export type CatalogProduct = {
  id: number;
  publicId?: string;
  name: string;
  category: string;
  imageUrl: string;
  price: number;
  stock: number;
  options: string[];
  colors: string[];
};

export type AdminProductSummary = CatalogProduct & { isActive: boolean };

export type CheckoutInput = {
  customerName: string;
  phone: string;
  email?: string;
  address: string;
  city: string;
  pincode: string;
  notes?: string;
  items: { productId: number; quantity: number; option?: string; color?: string }[];
};

export type OrderStatus = "new" | "confirmed" | "packed" | "shipped" | "delivered" | "cancelled";
