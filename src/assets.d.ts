/** Sprite sheets are inlined by the build as data URLs. */
declare module '*.png' {
  const url: string;
  export default url;
}

/** So are the sounds. */
declare module '*.mp3' {
  const url: string;
  export default url;
}
