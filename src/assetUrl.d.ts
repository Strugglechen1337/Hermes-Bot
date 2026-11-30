/** The app version from package.json, set at build time (vite.config.ts). */
declare const __APP_VERSION__: string;

// Vite `?url` imports resolve to the emitted file's URL.
declare module "*?url" {
  const url: string;
  export default url;
}
