import { useEffect, useState } from 'react';

const DEFAULT_LOGO_SRC = '/Gemini_Generated_Image_18rj1t18rj1t18rj copy.jpg';

export function BrandLogo({
  className = 'h-10 w-auto',
  light = false,
  src,
  blendOnLight = false,
}: {
  className?: string;
  light?: boolean;
  src?: string;
  blendOnLight?: boolean;
}) {
  const [imgSrc, setImgSrc] = useState(src || DEFAULT_LOGO_SRC);

  useEffect(() => {
    setImgSrc(src || DEFAULT_LOGO_SRC);
  }, [src]);

  return (
    <img
      src={imgSrc}
      alt="Seasons Cake"
      onError={() => {
        if (imgSrc !== DEFAULT_LOGO_SRC) setImgSrc(DEFAULT_LOGO_SRC);
      }}
      className={`${className} ${light ? 'bg-cream-100 rounded-full p-1' : ''} ${blendOnLight ? 'mix-blend-multiply' : ''} object-contain`}
      loading="eager"
    />
  );
}
