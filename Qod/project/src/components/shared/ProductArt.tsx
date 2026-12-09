import { useEffect, useState } from 'react';
import { getProducts } from '@/services/api';
import type { Product } from '@/types';

export function ProductArt({ product, className = '', eager = false }: { product: Product; className?: string; eager?: boolean }) {
  const [imageUrl, setImageUrl] = useState<string | undefined>(product.imageUrl);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getProducts().then((all) => {
      if (cancelled) return;
      const match = all.find((p) => p.id === product.id);
      if (match?.imageUrl) setImageUrl(match.imageUrl);
    });
    return () => { cancelled = true; };
  }, [product.id]);

  const showImage = imageUrl && !failed;

  return (
    <div className={`relative overflow-hidden ${className}`}>
      {showImage ? (
        <>
          {!loaded && <div className="absolute inset-0 animate-shimmer bg-[linear-gradient(to_right,#EDE7DA_0%,#F4F0E8_50%,#EDE7DA_100%)] bg-[length:400px_100%]" />}
          <img
            src={imageUrl}
            alt={product.name}
            className={`w-full h-full object-cover transition-transform duration-700 will-change-transform ${loaded ? 'opacity-100 scale-100' : 'opacity-0 scale-105'}`}
            loading={eager ? 'eager' : 'lazy'}
            onLoad={() => setLoaded(true)}
            onError={() => setFailed(true)}
          />
        </>
      ) : (
        <FallbackArt product={product} />
      )}
    </div>
  );
}

function FallbackArt({ product }: { product: Product }) {
  const palettes: Record<string, { bg: string; sponge: string; glaze: string }> = {
    custard: { bg: 'bg-beige-100', sponge: '#E9DCA6', glaze: '#C79A45' },
    pastry: { bg: 'bg-terra-50', sponge: '#D9B874', glaze: '#A65D3D' },
    tart: { bg: 'bg-green-50', sponge: '#8FAC93', glaze: '#BC7A56' },
    torta: { bg: 'bg-cream-100', sponge: '#E4C988', glaze: '#7D4E32' },
    fasting: { bg: 'bg-green-50', sponge: '#D88D48', glaze: '#42634D' },
  };
  const p = palettes[product.category] ?? palettes.custard;
  const isTart = product.category === 'tart';

  return (
    <div
      role="img"
      aria-label={`${product.name} — illustration placeholder`}
      className={`w-full h-full flex items-center justify-center ${p.bg}`}
    >
      <svg viewBox="0 0 200 140" className="w-4/5 h-4/5">
        {isTart ? (
          <>
            <circle cx="100" cy="80" r="58" fill="#C79A45" />
            <circle cx="100" cy="76" r="52" fill={product.id === 'chocolate-tart' ? '#4A2C1A' : '#F3E0D5'} />
            {product.id === 'strawberry-tart' &&
              Array.from({ length: 7 }).map((_, i) => {
                const angle = (i / 7) * Math.PI * 2;
                return <circle key={i} cx={100 + Math.cos(angle) * 34} cy={76 + Math.sin(angle) * 30} r="9" fill="#C8444A" />;
              })}
            {product.id === 'chocolate-tart' && <ellipse cx="100" cy="72" rx="38" ry="14" fill="#5C3A24" opacity="0.7" />}
          </>
        ) : product.category === 'pastry' ? (
          <>
            {[30, 46, 62, 78, 94].map((y, i) => (
              <rect key={y} x="55" y={y} width="90" height="10" rx="4" fill={i % 2 === 0 ? '#C79A45' : '#F3E0D5'} />
            ))}
          </>
        ) : (
          <>
            <rect x="50" y="45" width="100" height="70" rx="10" fill={p.sponge} />
            <rect x="50" y="45" width="100" height="16" rx="8" fill={p.glaze} />
            <ellipse cx="100" cy="118" rx="62" ry="7" fill="#292B27" opacity="0.08" />
          </>
        )}
      </svg>
    </div>
  );
}
