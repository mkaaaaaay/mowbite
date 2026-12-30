// The 3D pictures' context. null without WebGL 2, or where it would be worked out without a graphics chip: the whole page
// would hang then
export const contextOf = (canvas: HTMLCanvasElement) =>
  canvas.getContext('webgl2', {antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: 'low-power', failIfMajorPerformanceCaveat: true});

export const freeContext = (gl: WebGL2RenderingContext) => gl.getExtension('WEBGL_lose_context')?.loseContext();
