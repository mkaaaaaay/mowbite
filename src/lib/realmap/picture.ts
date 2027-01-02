import type {MapLight} from './light';
import {createMapRenderer, type Cuts, type MapRenderer} from './renderer';
import {patchesOf, TILE, tileBox, type Patch} from './tiles';
import {meets, type World} from './world';

// Draws a part of the realistic map once into a picture, a patch a frame, and what's over the mower into another one: no
// context stays for it. from: the pictures' top left corner. done: whether it got drawn. what it returns calls it off
export function drawMapOnce({ground, crowns}: {ground: HTMLCanvasElement; crowns: HTMLCanvasElement}, {world, cuts, light}: {world: World; cuts: Cuts; light: MapLight}, from: Patch, done: (drawn: boolean) => void): () => void {
  const patches = patchesOf(from, ground.width, ground.height);
  const [under, over] = [ground.getContext('2d'), crowns.getContext('2d')];
  let renderer: MapRenderer | null = null;
  let frame = 0;
  const stop = () => {
    cancelAnimationFrame(frame);
    renderer?.canvas.removeEventListener('webglcontextlost', lost);
    renderer?.free();
    renderer = null;
  };
  const end = (drawn: boolean) => {
    stop();
    done(drawn);
  };
  const lost = () => end(false);
  const step = () => {
    try {
      if (!under || !over) return end(false);
      if (!renderer) {
        renderer = createMapRenderer();
        if (!renderer) return end(false);
        renderer.canvas.addEventListener('webglcontextlost', lost);
        renderer.setWorld(world);
        renderer.setCuts(cuts);
      } else {
        const next = patches.shift();
        if (!next) return end(true);
        renderer.draw(next.patch, [0, 0, TILE, TILE], light, false);
        under.drawImage(renderer.canvas, ...next.at);
        if (world.crowns.some((c) => meets(c, tileBox(next.patch)))) {
          renderer.crowns();
          over.drawImage(renderer.canvas, ...next.at);
        }
      }
    } catch {
      // (a shader the device can't take)
      return end(false);
    }
    frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
  return stop;
}
