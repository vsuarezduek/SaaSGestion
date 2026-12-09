// Módulos CSS (Next los resuelve al compilar; esto es para que tsc los conozca sin next-env.d.ts).
declare module '*.module.css' {
  const clases: Readonly<Record<string, string>>;
  export default clases;
}
