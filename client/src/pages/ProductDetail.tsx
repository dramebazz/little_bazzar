import { useEffect, useState } from "react";
import { Link, useParams } from "wouter";
import { ArrowLeft, ArrowRight, Check, Flower2, PackageOpen, Sparkles } from "lucide-react";
import { AddToCartPrompt, StoreFooter, StoreHeader } from "@/components/Storefront";
import { useCart } from "@/contexts/CartContext";
import { formatINR } from "@/lib/shop";
import { trpc } from "@/lib/trpc";

type ProductMedia =
  | { kind: "image"; src: string }
  | { kind: "video"; src: string; embed: boolean };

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
  const productQuery = trpc.shop.product.useQuery({ publicId }, { enabled: /^[A-Za-z0-9]{12}$/.test(publicId), staleTime: 60_000 });
  const product = productQuery.data;
  const [selectedOption, setSelectedOption] = useState("");
  const [activeMedia, setActiveMedia] = useState(0);
  const { add, lines, setQuantity } = useCart();
  const [added, setAdded] = useState(false);
  const cartLine = product ? lines.find(line => line.id === product.id && line.option === (selectedOption || undefined)) : undefined;
  const imageUrls = product?.images?.length ? product.images : product ? [product.imageUrl] : [];
  const video = product?.videoUrl ? getProductVideo(product.videoUrl) : null;
  const media: ProductMedia[] = [...imageUrls.map(src => ({ kind: "image" as const, src })), ...(video ? [video] : [])];
  const currentMedia = media[Math.min(activeMedia, Math.max(media.length - 1, 0))];

  useEffect(() => setActiveMedia(0), [publicId]);

  return <div className="shop-page"><StoreHeader /><main className="detail-main">
    <Link href="/" className="back-link"><ArrowLeft size={16} /> Back to the shop</Link>
    {productQuery.isLoading ? <div className="detail-skeleton" /> : productQuery.isError || !product ? <div className="catalog-empty detail-not-found"><PackageOpen size={30} /><h2>This little find has moved on</h2><p>It may no longer be available. Browse the rest of the collection.</p><Link className="button button-primary" href="/">Explore the shop</Link></div> : <div className="product-detail">
      <div className="detail-gallery"><div className="detail-image">
        {currentMedia?.kind === "image" ? <img src={currentMedia.src} alt={product.name} /> : currentMedia?.kind === "video" && (currentMedia.embed
          ? <iframe src={currentMedia.src} title={`${product.name} product video`} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen />
          : <video src={currentMedia.src} controls playsInline preload="metadata" aria-label={`${product.name} product video`} />)}
        {media.length > 1 && <><button type="button" className="media-nav media-prev" aria-label="Previous product photo or video" onClick={() => setActiveMedia(index => (index - 1 + media.length) % media.length)}><ArrowLeft size={18} /></button><button type="button" className="media-nav media-next" aria-label="Next product photo or video" onClick={() => setActiveMedia(index => (index + 1) % media.length)}><ArrowRight size={18} /></button><span className="media-count">{activeMedia + 1} / {media.length}</span></>}
        {currentMedia?.kind === "image" && <span className="image-flower"><Flower2 size={42} /></span>}
      </div>
      {media.length > 1 && <div className="detail-thumbnails" aria-label="Product photos and video">{media.map((item, index) => <button key={`${item.kind}-${item.src}`} type="button" className={index === activeMedia ? "selected" : ""} onClick={() => setActiveMedia(index)} aria-label={item.kind === "video" ? "Show product video" : `Show product photo ${index + 1}`}>{item.kind === "image" ? <img src={item.src} alt="" /> : <span className="video-thumbnail"><span>▶</span>Video</span>}</button>)}</div>}</div>
      <div className="detail-copy"><span className="eyebrow">{product.category} · A LITTLE BAZAAR FIND</span><h1>{product.name}</h1><div className="detail-price">{formatINR(product.price)}</div><div className="detail-rule" /><p className="detail-description">{product.description}</p>
        {product.options.length > 0 && <fieldset className="option-select"><legend>Choose an option</legend><div className="option-pills" role="radiogroup" aria-label="Product options">{product.options.map(option => <button key={option} type="button" className={`option-pill ${selectedOption === option ? "selected" : ""}`} role="radio" aria-checked={selectedOption === option} onClick={() => setSelectedOption(option)}>{option}</button>)}</div></fieldset>}
        <div className="availability"><span className={product.stock > 0 ? "availability-dot" : "availability-dot unavailable"} />{product.stock > 0 ? `${product.stock} available` : "Currently unavailable"}</div>
        {cartLine ? <div className="detail-quantity detail-quantity-action"><span>Quantity</span><div className="quantity-stepper" aria-label={`Quantity for ${product.name}`}><button onClick={() => setQuantity(cartLine.id, cartLine.option, cartLine.quantity - 1)} aria-label="Decrease quantity">−</button><span>{cartLine.quantity}</span><button onClick={() => setQuantity(cartLine.id, cartLine.option, cartLine.quantity + 1)} disabled={cartLine.quantity >= cartLine.stock} aria-label="Increase quantity">+</button></div></div> : <button className="button button-primary detail-add" disabled={product.stock < 1 || (product.options.length > 0 && !selectedOption)} onClick={() => { add(product, selectedOption || undefined); setAdded(true); }}>{product.stock > 0 ? "Add to bag" : "Sold out"}<ArrowRight size={15} /></button>}
        <div className="detail-assurances"><div><Check size={16} /><span>Clear prices<br /><small>No hidden extras</small></span></div><div><Sparkles size={16} /><span>A thoughtful pick<br /><small>From a small seller</small></span></div></div>
        <p className="detail-payment">Cash on delivery · Pay when your order arrives</p>
      </div>
    </div>}
    {added && product && cartLine && <AddToCartPrompt onClose={() => setAdded(false)} />}
  </main><StoreFooter /></div>;
}
