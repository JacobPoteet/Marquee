// libheif-js ships types for its inner modules but not for the bundle the
// wallpaper importer loads. The importer types what it uses itself.
declare module "libheif-js/wasm-bundle.js" {
  const libheif: unknown;
  export default libheif;
}
