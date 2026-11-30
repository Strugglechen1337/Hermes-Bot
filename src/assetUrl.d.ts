// Vite `?url` imports resolve to the emitted file's URL.
declare module "*?url" {
  const url: string;
  export default url;
}
