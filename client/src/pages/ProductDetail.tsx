import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "wouter";
import { ArrowLeft, ArrowRight, PackageOpen } from "lucide-react";
import { AddToCartPrompt, StoreFooter, StoreHeader } from "@/components/Storefront";
import { useCart } from "@/contexts/CartContext";
import { formatINR } from "@/lib/shop";
import { trpc } from "@/lib/trpc";

type ProductMedia =
  | { kind: "image"; src: string }
  | { kind: "video"; src: string; embed: boolean };

const colorSwatches: Record<string, string> = {
  black: "#282828",
  white: "#ffffff",
  red: "#d93d3d",
  blue: "#3975bd",
  navy: "#233b62",
  green: "#448454",
  yellow: "#f2c94c",
  pink: "#e889a2",
  purple: "#8a63b8",
  orange: "#e98943",
  brown: "#8b6045",
  gray: "#989898",
  grey: "#989898",
  beige: "#d6c3a5",
  cream: "#f5ebd6",
};

function getColorSwatch(color: string) {
  const words = color.trim().toLowerCase().split(/\s+/);
  return words.map(word => colorSwatches[word]).find(Boolean) ?? "#c9b8a8";
}

function getProductVideo(url: string): ProductMedia | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") return null;
    const host = parsed.hostname.toLowerCase();
    let videoId: string | null = null;
    if (host === "youtu.be") videoId = parsed.pathname.split("/").filter(Boolean)[0] ?? null;
    if (["youtube.com", "www.youtube.com", "m.youtube.com", "youtube-nocookie.com", "www.youtube-nocookie.com"].includes(host)) {
      videoId = parsed.searchParams.get("v") ?? parsed.pathname.match(/^\/(?:embed|shorts)\/([^/]+)/)?.[1] ?? null;
    }
    if (videoId && /^[A-Za-z0-9_-]{6,20}$/.test(videoId)) {
      return { kind: "video", src: `https://www.youtube-nocookie.com/embed/${videoId}`, embed: true };
    }
    if (["vimeo.com", "www.vimeo.com", "player.vimeo.com"].includes(host)) {
      const vimeoId = parsed.pathname.match(/\/(?:video\/)?(\d+)/)?.[1];
      if (vimeoId) return { kind: "video", src: `https://player.vimeo.com/video/${vimeoId}`, embed: true };
    }
    if (/\.(?:mp4|webm|ogg)$/i.test(parsed.pathname)) return { kind: "video", src: parsed.href, embed: false };
    return null;
  } catch {
    return null;
  }
}

export default function ProductDetail() {
  const params = useParams<{ publicId: string }>();
  const publicId = params.publicId ?? "";
  const productQuery = trpc.shop.product.useQuery(
    { publicId },
    { enabled: /^[A-Za-z0-9]{12}$/.test(publicId), refetchInterval: 15_000, refetchIntervalInBackground: false },
  );
  const product = productQuery.data;
  const [selectedOption, setSelectedOption] = useState("");
  const [selectedColor, setSelectedColor] = useState("");
  const [activeMedia, setActiveMedia] = useState(0);
  const [relatedVisible, setRelatedVisible] = useState(false);
  const relatedRef = useRef<HTMLElement | null>(null);
  const relatedQuery = trpc.shop.catalog.useQuery(
    { category: product?.category, limit: 4 },
    { enabled: Boolean(product?.category && relatedVisible), refetchInterval: 30_000, refetchIntervalInBackground: false },
  );
  const { add, lines, setQuantity } = useCart();
  const [added, setAdded] = useState(false);
  const cartLine = product ? lines.find(line => line.id === product.id && line.option === (selectedOption || undefined) && line.color === (selectedColor || undefined)) : undefined;
  const imageUrls = product?.images?.length ? product.images : product ? [product.imageUrl] : [];
  const colors = product?.colors ?? [];
  const video = product?.videoUrl ? getProductVideo(product.videoUrl) : null;
  const media: ProductMedia[] = [...imageUrls.map(src => ({ kind: "image" as const, src })), ...(video ? [video] : [])];
  const currentMedia = media[Math.min(activeMedia, Math.max(media.length - 1, 0))];
  const selectedColorIndex = colors.indexOf(selectedColor);
  const cartImageUrl = product && selectedColorIndex >= 0 && imageUrls.length === colors.length ? imageUrls[selectedColorIndex] ?? product.imageUrl : product?.imageUrl ?? "";
  const relatedProducts = relatedQuery.data?.items.filter(item => item.id !== product?.id) ?? [];
  const hasRequiredSelection = Boolean(product
    && (product.options.length === 0 || selectedOption)
    && (colors.length === 0 || selectedColor));

  function chooseColor(color: string) {
    setSelectedColor(color);
    if (imageUrls.length === colors.length) setActiveMedia(colors.indexOf(color));
  }

  function addToBag(checkout = false) {
    if (!product || !hasRequiredSelection) return;
    if (!cartLine) add({ ...product, imageUrl: cartImageUrl }, selectedOption || undefined, selectedColor || undefined);
    setAdded(!checkout);
    if (checkout) window.dispatchEvent(new Event("open-cart-checkout"));
  }

  useEffect(() => {
    setActiveMedia(0);
    setSelectedOption("");
    setSelectedColor("");
    setRelatedVisible(false);
  }, [publicId]);

  useEffect(() => {
    const section = relatedRef.current;
    if (!product || !section || relatedVisible) return;
    if (typeof IntersectionObserver === "undefined") {
      setRelatedVisible(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) {
        setRelatedVisible(true);
        observer.disconnect();
      }
    }, { rootMargin: "100px 0px" });
    observer.observe(section);
    return () => observer.disconnect();
  }, [product, relatedVisible]);

  return <div className="shop-page product-page-shell"><StoreHeader /><main className="detail-main">
    <nav className="detail-breadcrumb" aria-label="Breadcrumb">
      <Link href="/">Home</Link><span aria-hidden="true">/</span>
      {product ? <><span>{product.category}</span><span aria-hidden="true">/</span><span className="detail-breadcrumb-current" aria-current="page">{product.name}</span></> : <span>Product</span>}
    </nav>
    {productQuery.isLoading ? <div className="detail-skeleton" /> : productQuery.isError || !product ? <div className="catalog-empty detail-not-found"><PackageOpen size={30} /><h2>This little find has moved on</h2><p>It may no longer be available. Browse the rest of the collection.</p><Link className="button button-primary" href="/">Explore the shop</Link></div> : <div className="product-detail">
      <div className="detail-gallery"><div className="detail-image">
        {currentMedia?.kind === "image" ? <img src={currentMedia.src} alt={product.name} /> : currentMedia?.kind === "video" && (currentMedia.embed
          ? <iframe src={currentMedia.src} title={`${product.name} product video`} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen />
          : <video src={currentMedia.src} controls playsInline preload="metadata" aria-label={`${product.name} product video`} />)}
        {media.length > 1 && <><button type="button" className="media-nav media-prev" aria-label="Previous product photo or video" onClick={() => setActiveMedia(index => (index - 1 + media.length) % media.length)}><ArrowLeft size={18} /></button><button type="button" className="media-nav media-next" aria-label="Next product photo or video" onClick={() => setActiveMedia(index => (index + 1) % media.length)}><ArrowRight size={18} /></button><span className="media-count">{activeMedia + 1} / {media.length}</span></>}
      </div>
      {media.length > 1 && <div className="detail-thumbnails" aria-label="Product photos and video">{media.map((item, index) => <button key={`${item.kind}-${index}-${item.src}`} type="button" className={index === activeMedia ? "selected" : ""} onClick={() => setActiveMedia(index)} aria-label={item.kind === "video" ? "Show product video" : `Show product photo ${index + 1}`}>{item.kind === "image" ? <img src={item.src} alt="" /> : <span className="video-thumbnail"><span>▶</span>Video</span>}</button>)}</div>}</div>
      <div className="detail-copy"><span className="detail-brand">{product.category} · LITTLE BAZAAR</span><h1>{product.name}</h1>
        <div className="detail-price-row"><strong className="detail-price">{formatINR(product.price)}</strong><span className="availability"><span className={product.stock > 0 ? "availability-dot" : "availability-dot unavailable"} />{product.stock > 0 ? `${product.stock} available` : "Currently unavailable"}</span></div>
        <div className="detail-rule" />
        <section className="detail-description-block"><h2>Description</h2><p className="detail-description">{product.description}</p></section>
        {colors.length > 0 && <fieldset className="option-select color-select"><legend><span>Color</span><strong>{selectedColor || "Select a color"}</strong></legend><div className="detail-color-options" role="radiogroup" aria-label="Product colors">{colors.map(color => <button key={color} type="button" className={`detail-color-choice ${selectedColor === color ? "selected" : ""}`} role="radio" aria-checked={selectedColor === color} aria-label={`Choose ${color}`} title={color} onClick={() => chooseColor(color)}><span className="color-swatch" style={{ backgroundColor: getColorSwatch(color) }} aria-hidden="true" /></button>)}</div></fieldset>}
        {product.options.length > 0 && <fieldset className="option-select size-select"><legend><span>{colors.length > 0 ? "Size" : "Choose an option"}</span><strong>{selectedOption || (colors.length > 0 ? "Select a size" : "Select an option")}</strong></legend><div className="option-pills" role="radiogroup" aria-label="Product options">{product.options.map(option => <button key={option} type="button" className={`option-pill ${selectedOption === option ? "selected" : ""}`} role="radio" aria-checked={selectedOption === option} onClick={() => setSelectedOption(option)}>{option}</button>)}</div></fieldset>}
        <div className="detail-actions">{cartLine ? <div className="detail-quantity detail-quantity-action"><span>Quantity</span><div className="quantity-stepper" aria-label={`Quantity for ${product.name}`}><button onClick={() => setQuantity(cartLine.id, cartLine.option, cartLine.color, cartLine.quantity - 1)} aria-label="Decrease quantity">−</button><span>{cartLine.quantity}</span><button onClick={() => setQuantity(cartLine.id, cartLine.option, cartLine.color, cartLine.quantity + 1)} disabled={cartLine.quantity >= cartLine.stock} aria-label="Increase quantity">+</button></div></div> : <button className="button button-primary detail-add" disabled={product.stock < 1 || !hasRequiredSelection} onClick={() => addToBag()}>{product.stock > 0 ? "Add to bag" : "Sold out"}<ArrowRight size={15} /></button>}<button type="button" className="button detail-checkout" disabled={product.stock < 1 || !hasRequiredSelection} onClick={() => addToBag(true)}>Checkout now</button></div>
        <p className="detail-payment">Cash on delivery · Pay when your order arrives</p>
      </div>
    </div>}
    {!productQuery.isLoading && !productQuery.isError && product && <section ref={relatedRef} className="detail-related" aria-label="Related products"><div className="detail-related-heading"><div><span className="eyebrow">MORE TO EXPLORE</span><h2>Related products</h2></div><Link href="/#shop">View all <ArrowRight size={14} /></Link></div>
      {relatedVisible && (relatedQuery.isLoading ? <div className="detail-related-message">Finding more lovely pieces…</div> : relatedQuery.isError ? <div className="detail-related-message">We couldn't load related products. <button type="button" onClick={() => void relatedQuery.refetch()}>Try again</button></div> : relatedProducts.length > 0 ? <div className="detail-related-grid">{relatedProducts.map((item, index) => {
        const content = <><div className={`detail-related-image tone-${index % 4}`}><img src={item.imageUrl} alt={item.name} loading="lazy" /></div><span>{item.category}</span><strong>{item.name}</strong><b>{formatINR(item.price)}</b></>;
        return item.publicId ? <Link className="detail-related-card" href={`/product/${item.publicId}`} key={item.id}>{content}</Link> : <div className="detail-related-card" key={item.id}>{content}</div>;
      })}</div> : <div className="detail-related-message">No related products are available yet.</div>)}
    </section>}
    {added && product && cartLine && <AddToCartPrompt onClose={() => setAdded(false)} />}
  </main><StoreFooter /></div>;
}
