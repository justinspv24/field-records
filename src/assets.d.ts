declare module "*.jpg" {
  const src: string;
  export default src;
}

// The one flag from Vite's import.meta.env the dashboard reads (src/pwa.ts).
interface ImportMeta {
  readonly env: { readonly PROD: boolean };
}
