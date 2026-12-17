// Types for the build-time `?shiki` imports (see vite-plugins.ts).
declare module '*?shiki' {
  const shiki: {
    /** POSIX path of the source file relative to the project root. */
    path: string;
    /** Highlighted HTML of the source file. */
    content: string;
  };
  export default shiki;
}
