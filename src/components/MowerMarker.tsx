'use client';

import {useComputedSpeed} from '@/hooks/useComputedSpeed';
import {useSensorValue} from '@/hooks/useMowerSensors';
import {useTrailingPose} from '@/hooks/useTrailingPose';
import {stillPreferred} from '@/lib/eggs';
import type {Above} from '@/lib/mower3d/above';
import {bladeSeconds, bodyShape, type MowerBody} from '@/lib/mowerBody';
import {createEaser, type Easer, type Pose} from '@/lib/poseEaser';
import {bladeSpin} from '@/lib/sensorLimits';
import type {Settings} from '@/lib/settings';
import {useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react';
import {MapHat} from './Costumes';
import type {Cover} from './gardenLife';
import {MapGhost} from './Halloween';
import {driving, speedStep} from './iconArt';
import {MowerArt, mowerIcon} from './mapIcons';
import {HEIGHT, LEAST_REAL, MOWER_SIZE, WIDTH, type Fit} from './mapFrame';
import {charging as chargingSign} from './mapSigns';
import styles from './MapView.module.css';

// what tells where the mower is at a time: the live poses, a simulated drive played back
type Glide = Pick<Easer, 'at' | 'still' | 'listen'>;

// an icon moves a little even while the mower stands (it breathes, the sign on the charger pulses), but only for this long
// (s): the browser draws every frame for that, and a mower charges for hours. at this moment of theirs none of them blinks
const REST_AFTER = 11;
// how far the shadow of its model falls on the realistic map (m)
const SHADE = {x: 0.06, y: 0.055};

// the mower. It glides between the poses that come in and moves itself every frame for that without drawing again:
// its parts are drawn once around its position and the frame loop only moves and turns the groups they sit in. The rest
// of the map stays as it is meanwhile. With under it's only its outline where crowns hide it, for the layer over them
export function MowerMarker({
  mower,
  poses,
  fit,
  k,
  icons,
  body,
  above,
  outline,
  showIcon,
  emergency,
  blades,
  charging,
  ghost,
  hat,
  still,
  under,
  covers,
  coverId,
}: {
  mower: Pose;
  // the live poses as they came (useMowerPosition) or a simulated drive's clock, else it eases along mower on its own
  poses: Glide | null;
  fit: Fit;
  k: number;
  icons: Settings['icons'];
  // the mower's sizes when set, its outline and blade drawn with outline
  body: MowerBody | null;
  // its model from above in place of the icon, on its body
  above?: Above | null;
  outline: boolean;
  showIcon: boolean;
  emergency?: boolean;
  blades: boolean;
  charging?: boolean;
  // halloween night: a little ghost follows a moment behind while it drives
  ghost?: boolean;
  // halloween: a witch's hat on its icon
  hat?: boolean;
  // nothing of its icon moves
  still?: boolean;
  // only its outline where the crowns and parasols over it (circles in svg units) hide it, while it's near one: drawn in
  // the layer over them, the one under them is drawn again every frame without them. coverId starts the ids for that
  under?: boolean;
  covers?: Cover[];
  coverId?: string;
}) {
  const [own] = useState(createEaser);
  useEffect(() => {
    own.push(poses ? null : mower);
  }, [own, poses, mower]);
  // the blade turning the way the mow motor does, drawn only with the outline
  const rpm = useSensorValue('om_mow_motor_rpm', (v) => (outline && body?.blade ? Math.round(parseFloat(v ?? '') || 0) : 0));
  const speed = useComputedSpeed(mower);
  const [step, setStep] = useState(0);
  const nextStep = speedStep(step, speed);
  if (nextStep !== step) setStep(nextStep);
  // which way a side view faces. it only turns once the mower clearly heads the other way, so it doesn't flicker while
  // the mower drives up or down the map
  const [facing, setFacing] = useState(1);
  const across = Math.cos(mower.heading);
  if (across > 0.3 && facing !== 1) setFacing(1);
  if (across < -0.3 && facing !== -1) setFacing(-1);
  const {scale} = fit;
  // the parts around the mower's position with it heading along x, in svg units (svg's y points down)
  const shape = body ? bodyShape(body, 0, 0, 0) : null;
  const local = (p: {x: number; y: number}): [number, number] => [p.x * scale, -p.y * scale];
  // with its sizes set it's drawn at its real size, the icon in the middle of the body and as long as it. without them the
  // same size on screen like the dock or about a mower's, as chosen. (at its real size never smaller than a few pixels)
  const long = body ? (body.front + body.rear) / 2 : MOWER_SIZE;
  const size = (body || icons?.mowerRealSize ? Math.max(long * scale, LEAST_REAL * k) : 8 * k) * (body ? 1 : (icons?.mowerSize ?? 1));
  const icon = mowerIcon(icons?.mower);
  // a real mower: on the body, exactly as long and wide as set
  const model = body ? above : null;
  const fitted = showIcon && (icon.fit || !!model) && !!body;
  const fitX = fitted ? size : 0;
  const fitY = body ? (fitX * body.width) / 2 / long : 0;
  // where the icon sits: the body's middle, else the mower's position
  const [mx, my] = shape ? local(shape.middle) : [0, 0];
  // a side view heading left would stand on its head, mirrored it keeps its feet on the ground. a figure
  // isn't turned with the heading at all, it only looks left or right. css, so it turns around instead of
  // flipping over at once
  const turn = !icon.side ? undefined : icon.upright ? `scaleX(${charging ? 1 : facing})` : `scaleY(${facing})`;
  const points = (list: {x: number; y: number}[]) => list.map((c) => local(c).join(',')).join(' ');
  const [bx, by] = shape ? local(shape.blade) : [0, 0];
  const r = body ? (body.blade / 2) * scale : 0;
  // OpenMower's rpm is negative when the motor turns the other way round (randomize_mow_motor_direction), forwards is
  // drawn clockwise
  const spin = bladeSpin(rpm);

  // moved to the eased pose: all of it, the parts that turn with the heading (under the icon and over it), and the
  // ones that stay upright at the turned middle
  const moveRefs = useRef<(SVGGElement | null)[]>([]);
  const turnRefs = useRef<(SVGGElement | null)[]>([]);
  const uprightRefs = useRef<(SVGGElement | null)[]>([]);
  const placed = useRef({sx: NaN, sy: NaN, deg: NaN});
  const latest = useRef({fit, k, mx, my, mower});
  // the time of the frame being shown: placed again after a render at that time, a later one would put it a bit ahead
  // until the next frame and it would twitch with every render
  const shownAt = useRef<number | null>(null);
  const place = useCallback(
    (now: number = shownAt.current ?? performance.now()) => {
      const {fit: f, k: unit, mx: ox, my: oy, mower: m} = latest.current;
      const p = (poses ?? own).at(now) ?? m;
      const sx = (p.x - f.minX) * f.scale + f.padX;
      const sy = HEIGHT - ((p.y - f.minY) * f.scale + f.padY);
      // svg y points down, so the map's ccw heading becomes a cw rotation
      const deg = (-p.heading * 180) / Math.PI;
      const last = placed.current;
      // (a fiftieth of a pixel, a twentieth of a degree: nothing is set again while it stands)
      if (Math.abs(sx - last.sx) < 0.02 * unit && Math.abs(sy - last.sy) < 0.02 * unit && Math.abs(deg - last.deg) < 0.05) return;
      placed.current = {sx, sy, deg};
      for (const g of moveRefs.current) g?.setAttribute('transform', `translate(${sx} ${sy})`);
      for (const g of turnRefs.current) g?.setAttribute('transform', `rotate(${deg})`);
      const a = (deg * Math.PI) / 180;
      const up = `translate(${ox * Math.cos(a) - oy * Math.sin(a)} ${ox * Math.sin(a) + oy * Math.cos(a)})`;
      for (const g of uprightRefs.current) g?.setAttribute('transform', up);
    },
    [poses, own],
  );
  // after every render: what's drawn may be new, it's placed before it shows
  useLayoutEffect(() => {
    latest.current = {fit, k, mx, my, mower};
    placed.current = {sx: NaN, sy: NaN, deg: NaN};
    place();
  });
  // every frame while it moves, at rest until a pose comes that's somewhere else
  useEffect(() => {
    const eased = poses ?? own;
    let frame = 0;
    const tick = (now: number) => {
      shownAt.current = now;
      place(now);
      frame = eased.still(now) ? 0 : requestAnimationFrame(tick);
    };
    const wake = () => void (frame ||= requestAnimationFrame(tick));
    frame = requestAnimationFrame(tick);
    const off = eased.listen(wake);
    return () => {
      off();
      cancelAnimationFrame(frame);
    };
  }, [place, poses, own]);

  // its icon at rest a while after the mower, moving again once anything changes. at once for who wants less motion (css
  // doesn't reach these animations), and while the map is hidden
  const idle = step === 0 && !blades && !emergency && spin === 0;
  useEffect(() => {
    const svg = moveRefs.current[0]?.ownerSVGElement;
    if (!svg) return;
    const rest = () => {
      svg.pauseAnimations();
      svg.setCurrentTime(REST_AFTER);
    };
    if (still || stillPreferred()) return rest();
    svg.setCurrentTime(0);
    svg.unpauseAnimations();
    const timer = idle ? setTimeout(rest, REST_AFTER * 1000) : undefined;
    return () => {
      clearTimeout(timer);
      svg.pauseAnimations();
    };
  }, [idle, charging, icon, still]);

  const iconSize = fitted ? fitX : size;
  // (only an outline: without what flies and shines around it)
  const look = {speed: under ? 0 : step, emergency, blades: blades && !under, charging, px: Math.round((2 * iconSize) / k)};
  const drawIcon = (
    <g className={styles.turn} style={turn ? {transform: turn} : undefined}>
      <MowerArt icon={icon} {...look} />
    </g>
  );
  // its outline where a crown or a parasol hides it: the body's (a real model's contour with its sizes), without sizes the
  // icon's drawn round its shape (a pixel and a bit wide at any zoom)
  // (near one: within its length and a meter of where it is, it's eased a little behind that)
  const [px, py] = [(mower.x - fit.minX) * scale + fit.padX, HEIGHT - ((mower.y - fit.minY) * scale + fit.padY)];
  const reach = Math.max(size, fitX, long * scale, (body?.width ?? 0) * scale) + scale;
  const near = (c: Cover) => {
    if (!c.pts) return Math.hypot(c.cx - px, c.cy - py) < c.r + reach;
    const [xs, ys] = [c.pts.map((q) => q[0]), c.pts.map((q) => q[1])];
    return px > Math.min(...xs) - reach && px < Math.max(...xs) + reach && py > Math.min(...ys) - reach && py < Math.max(...ys) + reach;
  };
  const hidden = under && covers && coverId && covers.some(near);
  const iconOutline = showIcon && !shape;
  const [ox, oy] = fitted ? [fitX, fitY] : [size, size];
  const silhouette = (
    <filter id={coverId + 'o'} x="-30%" y="-30%" width="160%" height="160%">
      <feMorphology in="SourceAlpha" operator="dilate" radius={`${(1.4 * k) / ox} ${(1.4 * k) / oy}`} result="grown" />
      <feComposite in="grown" in2="SourceAlpha" operator="out" result="ring" />
      <feFlood floodColor="#fff" floodOpacity={0.9} />
      <feComposite in2="ring" operator="in" />
    </filter>
  );
  if (under)
    return hidden ? (
      <>
        <defs>
          <mask id={coverId} maskUnits="userSpaceOnUse" x={-10 * WIDTH} y={-10 * HEIGHT} width={21 * WIDTH} height={21 * HEIGHT}>
            {covers.map((c, i) =>
              c.pts ? <polygon key={i} points={c.pts.map((p) => p.join(',')).join(' ')} fill="#fff" /> : <circle key={i} cx={c.cx} cy={c.cy} r={c.r} fill="#fff" />,
            )}
          </mask>
          {iconOutline && silhouette}
        </defs>
        <g mask={`url(#${coverId})`} className={styles.mowerUnder}>
          <g ref={(el) => void (moveRefs.current[1] = el)}>
            <g ref={(el) => void (turnRefs.current[2] = el)}>
              {shape && <polygon className={styles.mowerUnderBody} points={points(shape.corners)} />}
              {iconOutline &&
                (fitted ? (
                  <g transform={`translate(${mx} ${my}) scale(${ox} ${oy})`} filter={`url(#${coverId}o)`}>
                    <MowerArt icon={icon} fitted {...look} />
                  </g>
                ) : (
                  !icon.upright && (
                    <g transform={`translate(${mx} ${my}) scale(${size})`} filter={`url(#${coverId}o)`}>
                      {drawIcon}
                    </g>
                  )
                ))}
            </g>
            {iconOutline && !fitted && icon.upright && (
              <g ref={(el) => void (uprightRefs.current[2] = el)}>
                <g transform={`scale(${size})`} filter={`url(#${coverId}o)`}>
                  {drawIcon}
                </g>
              </g>
            )}
          </g>
        </g>
      </>
    ) : null;
  return (
    <>
      <g ref={(el) => void (moveRefs.current[0] = el)}>
        {/* its shadow falls to where the light of the map throws it, whichever way the mower stands */}
        {fitted && model && (
          <g transform={`translate(${SHADE.x * scale} ${SHADE.y * scale})`}>
            <g ref={(el) => void (turnRefs.current[3] = el)}>
              <g transform={`translate(${mx} ${my}) scale(${fitX * (1 + model.room)} ${fitY * (1 + model.room)})`}>
                <image href={model.shadow} x={-1} y={-1} width={2} height={2} preserveAspectRatio="none" opacity={0.6} />
              </g>
            </g>
          </g>
        )}
        <g ref={(el) => void (turnRefs.current[0] = el)}>
          {outline && shape && <polygon className={styles.mowerBody} points={points(shape.corners)} />}
          {fitted ? (
            <g
              className={styles.mower}
              transform={`translate(${mx} ${my}) scale(${fitX} ${fitY})`}
            >
              {model ? <MowerAbove above={model} emergency={emergency} /> : <MowerArt icon={icon} fitted {...look} />}
            </g>
          ) : (
            showIcon &&
            !icon.upright && (
              <g className={styles.mower} transform={`translate(${mx} ${my}) scale(${size})`}>
                {drawIcon}
              </g>
            )
          )}
        </g>
        {showIcon && !fitted && icon.upright && (
          <g ref={(el) => void (uprightRefs.current[0] = el)}>
            <g className={styles.mower} transform={`scale(${size})`}>
              {drawIcon}
            </g>
          </g>
        )}
        <g ref={(el) => void (turnRefs.current[1] = el)}>
          {/* the blade over the icon, where it sits under the mower */}
          {outline && shape && r > 0 && (
            <g transform={`translate(${bx} ${by})`}>
              <circle className={blades ? styles.mowerBladeOn : styles.mowerBlade} r={r} />
              {/* the blade itself, turning like the mow motor: svg's y points down, so a positive angle turns clockwise */}
              <g className={styles.mowerBladeBar}>
                <rect x={-r * 0.92} y={-r * 0.09} width={r * 1.84} height={r * 0.18} rx={r * 0.05} />
                <rect x={-r * 0.92} y={-r * 0.09} width={r * 0.3} height={r * 0.18} transform={`rotate(-20 ${-r * 0.77} 0)`} />
                <rect x={r * 0.62} y={-r * 0.09} width={r * 0.3} height={r * 0.18} transform={`rotate(-20 ${r * 0.77} 0)`} />
                {spin !== 0 && (
                  <animateTransform
                    attributeName="transform"
                    type="rotate"
                    from="0 0 0"
                    to={`${spin * 360} 0 0`}
                    dur={`${bladeSeconds(rpm)}s`}
                    repeatCount="indefinite"
                  />
                )}
              </g>
            </g>
          )}
          {outline && shape && (
            <>
              {!showIcon && <polyline className={styles.mowerArrow} points={points(shape.arrow)} />}
              <circle className={styles.mowerAxle} cx={0} cy={0} r={1.5 * k} />
            </>
          )}
        </g>
        {showIcon && charging && !emergency && (
          <g ref={(el) => void (uprightRefs.current[3] = el)}>
            <g transform={`scale(${iconSize})`}>{chargingSign(icon.upright)}</g>
          </g>
        )}
        {showIcon && hat && (
          // upright over any icon, also one seen from above, at the size it's drawn
          <g ref={(el) => void (uprightRefs.current[1] = el)}>
            <g transform={`scale(${iconSize})`} className={styles.hat}>
              <MapHat high={!!icon.side} />
            </g>
          </g>
        )}
      </g>
      {ghost && <MarkerGhost mower={mower} on={driving(speed)} fit={fit} size={size} />}
    </>
  );
}

function MowerAbove({above: {body, stop}, emergency}: {above: Above; emergency?: boolean}) {
  return (
    <>
      <image href={body} x={-1} y={-1} width={2} height={2} preserveAspectRatio="none" data-above />
      {emergency && (
        <ellipse cx={stop.x} cy={stop.y} rx={stop.rx} ry={stop.ry} fill="#fff" opacity={0}>
          <animate attributeName="opacity" values="0;1;0" dur="0.8s" repeatCount="indefinite" />
        </ellipse>
      )}
    </>
  );
}

// halloween night: a little ghost follows a moment behind while it drives, drawn again every frame on its own
export function MarkerGhost({mower, on, fit, size}: {mower: Pose; on: boolean; fit: Fit; size: number}) {
  const haunt = useTrailingPose(mower, on);
  if (!haunt) return null;
  const sx = (haunt.x - fit.minX) * fit.scale + fit.padX;
  const sy = HEIGHT - ((haunt.y - fit.minY) * fit.scale + fit.padY);
  return (
    <g transform={`translate(${sx} ${sy}) scale(${(size * 2.2) / 30})`} className={styles.ghost}>
      <g className={styles.ghostBob}>
        <MapGhost />
      </g>
    </g>
  );
}
