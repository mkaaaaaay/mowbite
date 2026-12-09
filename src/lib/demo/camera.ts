import type {Camera} from '../camera';
import {CAMERA_LOCKED, RPC, TOPIC} from '../openmower';
import {demoFlags} from './flags';

// The cameras of a mower with MowBite OS for the click tests (camera.*), like MowBite OS answers them: none shows a
// picture while the blade runs. The demo is an OpenMower and has none, a test switches them on before the page loads
// (window.mowbiteDemoCameras). Each picture is a drawing with a leaf moving across, sent as an mjpeg stream from an
// address only the demo answers (demoStream). A test sets window.mowbiteDemoCameraRefuse to a reason (or a list, one per
// try) to have the next stream turned down with it, window.mowbiteDemoCameraAsked counts the streams asked for, window.mowbiteDemoCameraStatus to the HTTP status its address answers once,
// window.mowbiteDemoCameraLocked to a camera's id to have it locked after a crash (camera.unlock only at rest),
// window.mowbiteDemoCameraStill to have the streams send no new picture for a while

const CAMERAS: Camera[] = [
  {id: 'stereo', name: 'Stereo camera', kind: 'stereo', position: 'front', width: 640, height: 480, protocols: ['mjpeg'], available: true, detections: true},
  {id: 'oa_left', name: 'Obstacle camera left', kind: 'obstacle', position: 'left', width: 640, height: 400, protocols: ['mjpeg'], available: true},
  {id: 'oa_right', name: 'Obstacle camera right', kind: 'obstacle', position: 'right', width: 640, height: 400, protocols: ['mjpeg'], available: true},
  {id: 'rear', name: 'Rear camera', kind: 'rear', position: 'rear', width: 640, height: 480, protocols: ['mjpeg'], available: true},
];

// a lawn up to a hedge, the stripes and a leaf that crosses in 7 s (t in s); the side and the back a little different.
// boxes: one around the leaf, as the mower marks what it recognises
function picture(c: Camera, t: number, boxes: boolean): string {
  const leaf = Math.round(((t % 7) / 7) * (c.width + 40) - 20);
  const hue = c.position === 'rear' ? 95 : c.position === 'left' ? 110 : c.position === 'right' ? 105 : 120;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${c.width}" height="${c.height}" viewBox="0 0 ${c.width} ${c.height}">
<rect width="100%" height="45%" fill="#9cc9e8"/>
<rect y="30%" width="100%" height="18%" fill="hsl(${hue - 20},35%,28%)"/>
<rect y="45%" width="100%" height="55%" fill="hsl(${hue},40%,38%)"/>
${[0, 1, 2, 3].map((i) => `<path d="M${c.width * (0.2 + 0.2 * i)} ${c.height * 0.45} L${c.width * (-0.4 + 0.6 * i)} ${c.height} L${c.width * (-0.1 + 0.6 * i)} ${c.height} Z" fill="hsl(${hue},45%,44%)"/>`).join('')}
<ellipse cx="${leaf}" cy="${c.height * 0.7}" rx="14" ry="7" fill="#c98a2b"/>
${boxes ? `<rect x="${leaf - 24}" y="${c.height * 0.7 - 16}" width="48" height="32" fill="none" stroke="#ffd400" stroke-width="3"/><text x="${leaf - 24}" y="${c.height * 0.7 - 22}" font-family="sans-serif" font-size="16" fill="#ffd400">leaf 0.87</text>` : ''}
<text x="16" y="${c.height - 16}" font-family="sans-serif" font-size="22" fill="#fff" opacity="0.8">Demo · ${c.name}</text>
</svg>`;
}

// the places given out by camera.stream and not connected to yet, each for one connection (with or without boxes), and
// the streams that run
const places = new Map<string, {camera: Camera; boxes: boolean}>();
const streams = new Set<{camera: Camera; end: () => void}>();
const FRAME_MS = 200;

// what the address of a demo stream answers: the camera's pictures like MowBite OS sends them (multipart, each part
// with its length) until either side ends it, 401 without a place for the token
export function demoStream(url: string, init: RequestInit): Response {
  const flags = demoFlags();
  const status = flags.mowbiteDemoCameraStatus as number | undefined;
  delete flags.mowbiteDemoCameraStatus;
  const token = new URL(url).searchParams.get('t') ?? '';
  const place = places.get(token);
  places.delete(token);
  if (status || !place) return new Response('no place for this token\n', {status: status ?? 401});
  const text = new TextEncoder();
  let timer: ReturnType<typeof setInterval>;
  const {camera, boxes} = place;
  const stream = {camera, end: () => {}};
  const off = () => {
    clearInterval(timer);
    streams.delete(stream);
  };
  const body = new ReadableStream<Uint8Array>({
    start(out) {
      // (a stream given up by its reader takes nothing more)
      const quietly = (act: () => void) => {
        off();
        try {
          act();
        } catch {}
      };
      const send = () => {
        // (window.mowbiteDemoCameraStill: the stream stays open without a new picture)
        if (demoFlags().mowbiteDemoCameraStill) return;
        const svg = text.encode(picture(camera, Date.now() / 1000, boxes));
        out.enqueue(text.encode(`--frame\r\nContent-Type: image/svg+xml\r\nContent-Length: ${svg.length}\r\n\r\n`));
        out.enqueue(svg);
        out.enqueue(text.encode('\r\n'));
      };
      stream.end = () => quietly(() => out.close());
      streams.add(stream);
      send();
      timer = setInterval(send, FRAME_MS);
      init.signal?.addEventListener('abort', () => quietly(() => out.error(new DOMException('aborted', 'AbortError'))));
    },
    cancel: off,
  });
  return new Response(body, {headers: {'content-type': 'multipart/x-mixed-replace; boundary=frame'}});
}

// a refusal as the mower sends it: -32600 with the event in its data
class Refused extends Error {
  code = -32600;
  data: Record<string, unknown>;
  constructor(reason: string, event = 'CAMERA_REFUSED', resume = 'auto') {
    super(`Camera refused: ${reason}`);
    this.data = {event, reason, message: this.message, severity: 'info', resume};
  }
}

// what the lock of a camera locked after a crash says
const CRASH = 'kernel panic at 2026-11-24 21:14';

// blade: what the demo's blade does now, each change of a camera sent as CAMERA_CHANGED and its viewers cut off
export function demoCameras(deliver: (topic: string, text: string) => void) {
  const locked = demoFlags().mowbiteDemoCameraLocked as string | undefined;
  const cameras = CAMERAS.map((c) => (c.id === locked ? {...c, available: false, reason: CAMERA_LOCKED, detail: CRASH} : {...c}));
  let n = 0;
  let bladeOn = false;
  const changed = (c: Camera) => {
    const {id, available, reason, protocols, width, height} = c;
    const event = {id: `cam${++n}`, t: Date.now() / 1000, type: 'CAMERA_CHANGED', camera_id: id, available, reason, protocols, width, height, severity: 'info', resume: 'auto'};
    deliver(TOPIC.events, JSON.stringify(event));
  };
  return {
    methods: {
      // (mowbiteDemoCameraWebrtc: webrtc offered too and turned down, like MowBite OS while its media server isn't ready)
      [RPC.cameraList]: () => (demoFlags().mowbiteDemoCameraWebrtc ? cameras.map((c) => ({...c, protocols: ['webrtc', ...c.protocols]})) : cameras),
      [RPC.cameraStream]: (params: unknown) => {
        const {id, protocol, detections, replaces} = (params ?? {}) as {id?: string; protocol?: string; detections?: boolean; replaces?: string};
        const flags = demoFlags();
        // (how often a stream was asked for, for the click tests)
        flags.mowbiteDemoCameraAsked = ((flags.mowbiteDemoCameraAsked as number | undefined) ?? 0) + 1;
        // the place of the stream it replaces freed, an unknown one passed over
        if (replaces) places.delete(/[?&]t=([^&]+)/.exec(replaces)?.[1] ?? '');
        const c = cameras.find((x) => x.id === id);
        if (!c) throw new Error(`no camera ${id}`);
        if (protocol === 'webrtc' && demoFlags().mowbiteDemoCameraWebrtc) throw new Refused('NOT_SET_UP');
        if (protocol && !c.protocols.includes(protocol)) throw new Error(`${id} has no ${protocol}`);
        if (detections && !c.detections) throw new Error(`${id} has no detections`);
        const refuse = flags.mowbiteDemoCameraRefuse as string | string[] | undefined;
        const reason = Array.isArray(refuse) ? refuse.shift() : refuse;
        if (!Array.isArray(refuse) || !refuse.length) delete flags.mowbiteDemoCameraRefuse;
        if (reason) throw new Refused(reason);
        if (!c.available) throw new Refused(c.reason ?? 'NO_SIGNAL');
        const token = `demo${++n}`;
        const boxes = detections ?? !!c.detections;
        places.set(token, {camera: c, boxes});
        return {url: `http://demo.invalid:8890/camera/${c.id}.mjpg?t=${token}`, protocol: 'mjpeg', expires: Math.floor(Date.now() / 1000) + 30, detections: boxes};
      },
      [RPC.cameraUnlock]: (params: unknown) => {
        const c = cameras.find((x) => x.id === (params as {id?: string} | null)?.id);
        if (!c) throw new Error('no such camera');
        if (c.reason !== CAMERA_LOCKED) throw new Refused('NOT_LOCKED', 'CAMERA_UNLOCK_REFUSED', 'user');
        if (bladeOn) throw new Refused('NOT_AT_REST', 'CAMERA_UNLOCK_REFUSED', 'user');
        c.available = true;
        delete c.reason;
        delete c.detail;
        setTimeout(() => changed(c), 300);
        return {unlocked: true, reason: CRASH};
      },
    } as Record<string, (params: unknown) => unknown>,
    blade(on: boolean) {
      bladeOn = on;
      for (const c of cameras) {
        if (c.available === !on || c.reason === CAMERA_LOCKED) continue;
        c.available = !on;
        if (on) c.reason = 'BLADE_RUNNING';
        else delete c.reason;
        changed(c);
        if (!c.available) [...streams].filter((s) => s.camera === c).forEach((s) => s.end());
      }
    },
    // their process ended: nobody watches any more
    stop() {
      [...streams].forEach((s) => s.end());
      places.clear();
    },
  };
}
