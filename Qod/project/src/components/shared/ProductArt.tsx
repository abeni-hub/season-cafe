import { useEffect, useState } from 'react';
import { BrandLogo } from '@/components/shared/BrandLogo';
import type { Product } from '@/types';

export function ProductArt({
  product,
  className = '',
  eager = false,
  logoUrl,
}: {
  product: Product;
  className?: string;
  eager?: boolean;
  logoUrl?: string;
}) {
  const [imageUrl, setImageUrl] = useState<string | undefined>(product.imageUrl);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setImageUrl(product.imageUrl);
    setLoaded(false);
    setFailed(false);
  }, [product.id, product.imageUrl]);

  const showImage = Boolean(imageUrl) && !failed;

  return (
    <div className={`relative overflow-hidden bg-beige-100 ${className}`}>
      {showImage ? (
        <>
          {!loaded && (
            <div className="absolute inset-0 animate-shimmer bg-[linear-gradient(to_right,#EDE7DA_0%,#F4F0E8_50%,#EDE7DA_100%)] bg-[length:400px_100%]" />
          )}
          <img
            src={imageUrl}
            alt={product.name}
            className={`w-full h-full object-cover transition-transform duration-700 will-change-transform ${
              loaded ? 'opacity-100 scale-100' : 'opacity-0 scale-105'
            }`}
            loading={eager ? 'eager' : 'lazy'}
            onLoad={() => setLoaded(true)}
            onError={() => setFailed(true)}
          />
        </>
      ) : (
        <div
          role="img"
          aria-label={`${product.name} — photo coming soon`}
          className="w-full h-full flex flex-col items-center justify-center bg-beige-100 p-6"
        >
          <BrandLogo src={logoUrl} blendOnLight className="h-20 w-20 opacity-85" />
        </div>
      )}
    </div>
  );
}
