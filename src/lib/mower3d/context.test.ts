import {expect, it} from 'vitest';
import {isSoftware} from './context';

it('knows a picture worked out without a graphics chip', () => {
  for (const name of ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)', 'llvmpipe (LLVM 19.1.7, 256 bits)', 'ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11)', 'Apple Software Renderer']) expect(isSoftware(name)).toBe(true);
  for (const name of ['ANGLE (Intel, Mesa Intel(R) HD Graphics 630 (KBL GT2), OpenGL ES 3.2)', 'Mali-G715', 'Adreno (TM) 740', 'Apple GPU', 'WebKit WebGL']) expect(isSoftware(name)).toBe(false);
});
