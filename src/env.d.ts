// Tipi dell'ambiente di build (Vite, tramite Astro): `import.meta.env.BASE_URL` e gli import
// di file come URL (`…?url`, es. il worker del decoder Basis, ADR-0008).
//
// Perché un file versionato: Astro genera lo stesso riferimento in `.astro/types.d.ts`, ma solo
// dopo `astro sync`/`astro check`, e la cartella non è nel repository. In CI il lint gira prima
// del typecheck: senza questo file ESLint non conoscerebbe questi tipi.
/// <reference types="astro/client" />

// Il manifest dei modelli 3D, generato in build dal plugin `assetManifestPlugin`
// (scripts/lib/asset-manifest.ts, ADR-0019).
declare module 'virtual:palazzolo/asset-manifest' {
  // In una dichiarazione di modulo ambientale TypeScript non ammette `import` relativi: il
  // tipo si può riferire solo con `import()`.
  // eslint-disable-next-line @typescript-eslint/consistent-type-imports
  const manifest: import('../scripts/lib/asset-manifest.ts').AssetManifest;
  export default manifest;
}
