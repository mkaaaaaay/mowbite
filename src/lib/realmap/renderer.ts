import {compileAll, contextOf, freeContext} from '@/lib/mower3d/context';
import type {MapLight} from './light';
import * as shaders from './shaders';
import {CUT_REACH, EDGE_REACH, ROW, SHADOW} from './shaders';
import {across, TILE, tileBox, type Patch} from './tiles';
import {AREA, grown, LEAF, LINE, lineBox, meets, piecesOf, type Box, type Pieces, type World} from './world';

// Draws a tile of the realistic map, one after the other into the same canvas: whoever wants it copies it from there

// round a tile, for what reaches into it: the light on its edge is the next tile's too (px)
const APRON = 64;
const SIZE = TILE + 2 * APRON;
// edges and cuts change slowly from point to point: at half the size
const HALF = SIZE / 2;
// what's high enough to throw its shadow further than that, coarser and over more ground (m)
const TALL = 256;
const TALL_FROM = 0.25;

export interface Cuts {
  // the runs before and the one going on, and the lawn all cut: nothing is known of any run
  runs: Float32Array;
  live: Float32Array;
  all: boolean;
  // how wide the blade cuts (m)
  blade: number;
}

export interface MapRenderer {
  canvas: HTMLCanvasElement;
  setWorld(world: World): void;
  setCuts(cuts: Cuts): void;
  // part: only so much of the tile (px from its top left corner). bare: nothing where there's no area, the imagery is under it
  draw(tile: Patch, part: readonly [number, number, number, number], light: MapLight, bare: boolean): void;
  // the same tile again, only what's over the mower
  crowns(): void;
  free(): void;
}

interface Lines extends Pieces {
  buffer: WebGLBuffer;
}

// null where the device can't draw it
export function createMapRenderer(): MapRenderer | null {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = TILE;
  const gl = contextOf(canvas, false);
  if (!gl) return null;
  const programs = compileAll(gl, {
    shape: [shaders.SHAPE_VERTEX, shaders.SHAPE_FRAGMENT],
    edge: [shaders.LINE_VERTEX, shaders.EDGE_FRAGMENT],
    cut: [shaders.LINE_VERTEX, shaders.CUT_FRAGMENT],
    ground: [shaders.WHOLE_VERTEX, shaders.GROUND_FRAGMENT],
    leaf: [shaders.LEAF_VERTEX, shaders.LEAF_FRAGMENT],
    light: [shaders.WHOLE_VERTEX, shaders.LIGHT_FRAGMENT],
  });
  type Name = keyof typeof programs;

  const texture = (format: number, size: number, filter: number = gl.NEAREST) => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, size, size);
    for (const side of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, side, filter);
    for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE);
    return t;
  };
  const target = (textures: (WebGLTexture | null)[], depth?: {format: number; size: number}) => {
    const f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    textures.forEach((t, i) => t && gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0));
    gl.drawBuffers(textures.map((t, i) => (t ? gl.COLOR_ATTACHMENT0 + i : gl.NONE)));
    if (depth) {
      const r = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, r);
      gl.renderbufferStorage(gl.RENDERBUFFER, depth.format, depth.size, depth.size);
      const at = depth.format === gl.DEPTH24_STENCIL8 ? gl.DEPTH_STENCIL_ATTACHMENT : gl.DEPTH_ATTACHMENT;
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, at, gl.RENDERBUFFER, r);
    }
    return f;
  };
  const [whose, edges, cuts] = [texture(gl.RG8, SIZE), texture(gl.RGB10_A2, HALF, gl.LINEAR), texture(gl.RG8, HALF, gl.LINEAR)];
  const [colors, heights, talls] = [texture(gl.RGBA8, SIZE), texture(gl.RGBA8, SIZE), texture(gl.RGBA8, TALL)];
  const onWhose = target([whose], {format: gl.DEPTH24_STENCIL8, size: SIZE});
  const onEdges = target([edges]);
  const onCuts = target([cuts]);
  const onGround = target([colors, heights], {format: gl.DEPTH_COMPONENT24, size: SIZE});
  const onTall = target([null, talls], {format: gl.DEPTH_COMPONENT24, size: TALL});

  const plain = gl.createVertexArray();
  // what a tile draws of the lines and leaves: whole runs of them, in one go where they follow each other
  const layouts: Record<number, number[]> = {[LINE]: [4, 1], [LEAF]: [4, 4, 4, 3]};
  const instanced = Object.fromEntries(
    Object.entries(layouts).map(([each, sizes]) => {
      const array = gl.createVertexArray();
      gl.bindVertexArray(array);
      sizes.forEach((_, i) => {
        gl.enableVertexAttribArray(i);
        gl.vertexAttribDivisor(i, 1);
      });
      return [each, {array, sizes}];
    }),
  );
  const lines = (): Lines => ({...piecesOf(new Float32Array(), LINE, () => [0, 0, 0, 0]), buffer: gl.createBuffer()});
  const [edgeLines, runLines, liveLines, leaves] = [lines(), lines(), lines(), lines()];
  const load = (to: Lines, from: Pieces, usage: number) => {
    Object.assign(to, from);
    gl.bindBuffer(gl.ARRAY_BUFFER, to.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, from.data, usage);
  };
  const drawLines = (of: Lines, over: Box, wanted: (box: Box) => boolean = () => true) => {
    const {array, sizes} = instanced[of.each];
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, of.buffer);
    let from = 0;
    let count = 0;
    const flush = () => {
      if (!count) return;
      let at = from * of.each * 4;
      sizes.forEach((n, i) => {
        gl.vertexAttribPointer(i, n, gl.FLOAT, false, of.each * 4, at);
        at += n * 4;
      });
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
      count = 0;
    };
    for (const run of of.runs) {
      if (!meets(run.box, over) || !wanted(run.box)) continue;
      if (count && from + count !== run.from) flush();
      if (!count) from = run.from;
      count += run.count;
    }
    flush();
  };

  let shapes: {array: WebGLVertexArrayObject; buffer: WebGLBuffer; count: number; box: Box}[] = [];
  let areas: WebGLTexture | null = null;
  let highest: Box[] = [];
  let cut = {all: true, blade: 0.18};

  const start = (name: Name, numbers: Record<string, number | readonly number[]>, textures: Record<string, WebGLTexture | null> = {}) => {
    const {program, at} = programs[name];
    gl.useProgram(program);
    Object.entries(textures).forEach(([key, t], i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.uniform1i(at[key], i);
    });
    for (const [key, v] of Object.entries(numbers)) {
      if (typeof v === 'number') gl.uniform1f(at[key], v);
      else if (v.length === 2) gl.uniform2f(at[key], v[0], v[1]);
      else if (v.length === 3) gl.uniform3f(at[key], v[0], v[1], v[2]);
      else gl.uniform4f(at[key], v[0], v[1], v[2], v[3]);
    }
  };
  // a pass into one of the pictures, only the part of it that's drawn again
  const onto = (framebuffer: WebGLFramebuffer | null, size: number, [x, y, w, h]: readonly number[]) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.viewport(0, 0, size, size);
    gl.scissor(x, y, w, h);
  };
  const light = (crowns: boolean) => {
    if (!last) return;
    const {part, numbers, sun, tall, tallBox} = last;
    const [x0, y0, x1, y1] = part;
    onto(null, TILE, [x0, TILE - y1, x1 - x0, y1 - y0]);
    start('light', {...numbers, sun: sun.sun, sky: sun.sky, slope: sun.slope, tall: tall ? 1 : 0, tallBox, tallSize: [TALL, TALL], crowns: crowns ? 1 : 0}, {colors, heights, talls});
    gl.uniform1i(programs.light.at.apron, APRON);
    gl.bindVertexArray(plain);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  let last: {part: readonly [number, number, number, number]; numbers: Record<string, number | number[]>; sun: MapLight; tall: boolean; tallBox: number[]} | null = null;

  gl.enable(gl.SCISSOR_TEST);
  gl.disable(gl.DITHER);

  return {
    canvas,
    setWorld(world) {
      for (const s of shapes) {
        gl.deleteVertexArray(s.array);
        gl.deleteBuffer(s.buffer);
      }
      shapes = world.shapes.map(({outline, box}) => {
        const [array, buffer] = [gl.createVertexArray(), gl.createBuffer()];
        gl.bindVertexArray(array);
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, outline, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        return {array, buffer, count: outline.length / 2, box};
      });
      const rows = Math.max(1, Math.ceil(world.shapes.length / ROW));
      const numbers = new Float32Array(rows * ROW * AREA);
      numbers.set(world.areas);
      gl.deleteTexture(areas);
      areas = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, areas);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, (ROW * AREA) / 4, rows, 0, gl.RGBA, gl.FLOAT, numbers);
      load(edgeLines, world.edges, gl.STATIC_DRAW);
      load(leaves, world.leaves, gl.STATIC_DRAW);
      const {data, each} = world.leaves;
      highest = world.leaves.runs.filter((run) => {
        for (let i = run.from; i < run.from + run.count; i++) if (data[i * each + 2] + data[i * each + 3] > TALL_FROM) return true;
        return false;
      }).map((run) => run.box);
    },
    setCuts({runs, live, all, blade}) {
      const reach = blade / 2 + CUT_REACH;
      const cutPieces = (d: Float32Array) => piecesOf(d, LINE, (i) => grown(lineBox(d, i), reach));
      if (runs !== runLines.data) load(runLines, cutPieces(runs), gl.STATIC_DRAW);
      if (live !== liveLines.data) load(liveLines, cutPieces(live), gl.DYNAMIC_DRAW);
      cut = {all, blade};
    },
    draw(tile, part, sun, bare) {
      const {fine} = tile;
      const [left, low] = tileBox(tile);
      const more = APRON / fine;
      const over = grown(tileBox(tile), more);
      const box = [over[0], over[1], SIZE / fine, SIZE / fine];
      const numbers = {box, density: fine};
      // from the bottom left, with what reaches into the part
      const some = [part[0], TILE - part[3], part[2] - part[0] + 2 * APRON, part[3] - part[1] + 2 * APRON];
      const half = [Math.floor(some[0] / 2), Math.floor(some[1] / 2), Math.ceil(some[2] / 2) + 1, Math.ceil(some[3] / 2) + 1];

      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      onto(onWhose, SIZE, some);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
      start('shape', numbers);
      gl.enable(gl.STENCIL_TEST);
      shapes.forEach((shape, i) => {
        if (!meets(shape.box, over)) return;
        gl.bindVertexArray(shape.array);
        gl.colorMask(false, false, false, false);
        gl.stencilFunc(gl.ALWAYS, 0, 0xff);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.INVERT);
        gl.drawArrays(gl.TRIANGLE_FAN, 0, shape.count);
        gl.colorMask(true, true, true, true);
        gl.stencilFunc(gl.NOTEQUAL, 0, 0xff);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.ZERO);
        gl.uniform1f(programs.shape.at.number, i + 1);
        gl.drawArrays(gl.TRIANGLE_FAN, 0, shape.count);
      });
      gl.disable(gl.STENCIL_TEST);

      gl.enable(gl.BLEND);
      gl.blendEquation(gl.MIN);
      onto(onEdges, HALF, half);
      gl.clearColor(1, 1, 1, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      start('edge', {...numbers, reach: EDGE_REACH});
      drawLines(edgeLines, grown(over, EDGE_REACH));
      gl.blendEquation(gl.MAX);
      onto(onCuts, HALF, half);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (!cut.all) {
        const wide = cut.blade / 2;
        start('cut', {...numbers, density: fine / 2, reach: wide + CUT_REACH, wide});
        drawLines(runLines, over);
        drawLines(liveLines, over);
      }
      gl.blendEquation(gl.FUNC_ADD);
      gl.disable(gl.BLEND);

      onto(onGround, SIZE, some);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.ALWAYS);
      start('ground', {...numbers, size: [SIZE, SIZE], allCut: cut.all ? 1 : 0, bare: bare ? 1 : 0}, {whose, edges, cuts, areas});
      gl.bindVertexArray(plain);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.depthFunc(gl.LESS);
      start('leaf', numbers);
      drawLines(leaves, over);

      // the shadows of what's high, from further to the top left than the apron reaches
      const wide = across(tile) + SHADOW + 2 * more;
      const far: Box = [left - more - SHADOW, low - more, left - more - SHADOW + wide, low - more + wide];
      const tall = highest.some((b) => meets(b, far));
      const tallBox = [far[0], far[1], wide, wide];
      if (tall) {
        onto(onTall, TALL, [0, 0, TALL, TALL]);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        start('leaf', {box: tallBox, density: TALL / wide});
        drawLines(leaves, far, (b) => highest.includes(b));
      }
      gl.disable(gl.DEPTH_TEST);
      last = {part, numbers, sun, tall, tallBox};
      light(false);
    },
    crowns: () => light(true),
    free: () => freeContext(gl),
  };
}
