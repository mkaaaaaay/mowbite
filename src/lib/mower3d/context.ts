// The 3D pictures' context. null without WebGL 2, or where it would be worked out without a graphics chip: the whole page
// would hang then
export function contextOf(canvas: HTMLCanvasElement, antialias = true): WebGL2RenderingContext | null {
  const gl = canvas.getContext('webgl2', {antialias, alpha: true, premultipliedAlpha: true, powerPreference: 'low-power', failIfMajorPerformanceCaveat: true});
  if (!gl || !isSoftware(rendererOf(gl))) return gl;
  freeContext(gl);
  return null;
}
function rendererOf(gl: WebGL2RenderingContext): string {
  const names = gl.getExtension('WEBGL_debug_renderer_info');
  return String(gl.getParameter(names ? names.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
}
// (chrome gives one of these in spite of failIfMajorPerformanceCaveat)
export const isSoftware = (renderer: string) => /swiftshader|llvmpipe|softpipe|software|basic render/i.test(renderer);

export const freeContext = (gl: WebGL2RenderingContext) => gl.getExtension('WEBGL_lose_context')?.loseContext();

// whether this device can draw them at all, asked once
let draws: boolean | undefined;
export function drawsModels(): boolean {
  if (draws === undefined) {
    const gl = contextOf(document.createElement('canvas'));
    if (gl) freeContext(gl);
    draws = !!gl;
  }
  return draws;
}

export interface Program {
  program: WebGLProgram;
  at: Record<string, WebGLUniformLocation | null>;
}

// all of them started before one is waited for, the device works on them side by side
export function compileAll<K extends string>(gl: WebGL2RenderingContext, sources: Record<K, [vertex: string, fragment: string]>): Record<K, Program> {
  const started = (Object.entries(sources) as [K, [string, string]][]).map(([name, [vertex, fragment]]) => {
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    return [name, program] as const;
  });
  const done = started.map(([name, program]) => {
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`shader: ${gl.getProgramInfoLog(program)}`);
    const at: Program['at'] = {};
    const count = (gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number | null) ?? 0;
    for (let i = 0; i < count; i++) {
      const uniform = gl.getActiveUniform(program, i)!.name;
      at[uniform] = gl.getUniformLocation(program, uniform);
    }
    return [name, {program, at}];
  });
  return Object.fromEntries(done) as Record<K, Program>;
}
