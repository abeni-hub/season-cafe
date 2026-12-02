import { resolveProductMedia } from '@/config/media';
import { BakeryImage } from './BakeryImage';
import { ProductArt } from './ProductArt';

interface ProductMediaProps {
  slug?: string;
  artIndex: number;
  imageUrl?: string;
  name?: string;
  alt?: string;
  sizes?: string;
  priority?: boolean;
  className?: string;
  imgClassName?: string;
}

/**
 * Renders the custom uploaded/linked product image if supplied, otherwise falls back
 * to the curated artisan bakery photograph or botanical ProductArt illustration.
 */
export function ProductMedia({
  slug,
  artIndex,
  imageUrl,
  name,
  alt,
  sizes,
  priority = false,
  className,
  imgClassName,
}: ProductMediaProps) {
  const customSrc = imageUrl?.trim();
  const media = resolveProductMedia(slug, artIndex);
  const resolvedAlt = alt ?? (name ? `${name} — ${media.alt}` : media.alt);

  if (customSrc) {
    return (
      <BakeryImage
        key={customSrc}
        src={customSrc}
        alt={alt ?? (name || media.alt)}
        sizes={sizes}
        priority={priority}
        className={className}
        imgClassName={imgClassName}
        fallback={<ProductArt artIndex={artIndex} className="h-full w-full" />}
      />
    );
  }

  return (
    <BakeryImage
      src={media.src}
      srcSmall={media.srcSmall}
      width={media.width}
      height={media.height}
      alt={resolvedAlt}
      sizes={sizes}
      priority={priority}
      className={className}
      imgClassName={imgClassName}
      fallback={<ProductArt artIndex={artIndex} className="h-full w-full" />}
    />
  );
}
