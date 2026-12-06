/** Sprite sheets are inlined by the build as data URLs. */
declare module '*.png' {
  const url: string;
  export default url;
}
