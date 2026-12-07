export function BrandLogo({ className = 'h-9 w-auto', light = false }: { className?: string; light?: boolean }) {
  return (
    <img
      src="/Gemini_Generated_Image_18rj1t18rj1t18rj copy.jpg"
      alt="SEASON CAKE"
      className={`${className} ${light ? 'bg-white' : ''} object-contain`}
      loading="eager"
    />
  );
}
