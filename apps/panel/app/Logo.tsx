// Logo de SaaS Gestión: un mundo con su órbita (D-061). La órbita pasa por detrás del mundo y vuelve por delante.
// `simple` es la versión para tamaños chicos (menos líneas, trazos más gruesos). `id` evita choques de ids si hay dos en la página.
const VERDE = '#1c9764';
const TURQUESA = '#2bb3a3';
const VERDE_OSCURO = '#12704a';

export default function Logo({ tamano = 32, simple = false, id = 'logo' }: { tamano?: number; simple?: boolean; id?: string }) {
  const trazo = simple ? 3.4 : 2.6;
  const linea = simple ? 2.6 : 1.8;
  const orbita = (
    <ellipse cx="32" cy="32" rx="29" ry="9.5" fill="none" stroke={`url(#${id}-o)`} strokeWidth={simple ? 3.6 : 2.8} />
  );
  return (
    <svg width={tamano} height={tamano} viewBox="0 0 64 64" role="img" aria-label="SaaS Gestión" style={{ display: 'block', flex: 'none' }}>
      <defs>
        <linearGradient id={`${id}-o`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor={TURQUESA} />
          <stop offset="1" stopColor={VERDE} />
        </linearGradient>
        <clipPath id={`${id}-f`}>
          <rect x="0" y="32" width="64" height="40" />
        </clipPath>
      </defs>
      <g transform="rotate(-24 32 32)">{orbita}</g>
      <circle cx="32" cy="32" r="20" fill="#e6f5ee" stroke={VERDE} strokeWidth={trazo} />
      <ellipse cx="32" cy="32" rx={simple ? 9.5 : 8.5} ry="20" fill="none" stroke={VERDE} strokeWidth={linea} />
      {simple ? null : <path d="M12.9 26h38.2M12.9 38h38.2" stroke={VERDE} strokeWidth={linea} fill="none" />}
      <g transform="rotate(-24 32 32)">
        <g clipPath={`url(#${id}-f)`}>{orbita}</g>
        <circle cx="59.2" cy="35.3" r={simple ? 4 : 3.4} fill={VERDE_OSCURO} stroke="#fff" strokeWidth="1.2" />
      </g>
    </svg>
  );
}
