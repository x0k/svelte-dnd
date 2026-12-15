// Types for the dev-time ?shiki / ?marked imports
// (see vite-plugins.ts in the repository root).
declare module '*?shiki' {
  const src: string;
  export default src;
}

declare module '*?marked' {
  const src: string;
  export default src;
}
