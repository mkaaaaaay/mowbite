'use client';

import {useIsApp} from '@/hooks/useIsApp';
import {useHostOffers} from '@/lib/hostOs';
import {useCameras} from '@/hooks/useCameras';
import {useExpertTabs} from '@/hooks/useExpertTabs';
import {useMowerSounds} from '@/hooks/useMowerSounds';
import {useRemoteOffered} from '@/hooks/useRemoteOffered';
import {obstacleMark} from '@/components/ObstacleGlyph';
import {useRpcMethods} from '@/hooks/useRpcMethods';
import {useObstacleHead} from '@/hooks/useObstacles';
import {sensitivitiesOffered} from '@/lib/obstacles';
import {SHORT} from '@/lib/camera';
import {useAuth} from '@/lib/auth/ui';
import {useDockTestSeries, useOsApi} from '@/lib/mowerOs';
import {REMOTE_STOP_API} from '@/lib/remoteStop';
import {soundLanguageText} from '@/lib/openMowerSounds';
import {MANUAL} from '@/lib/manualMowing';
import {EXPERT_TABS} from '@/lib/expert';
import {ABOUT_CORRECTIONS, kmText} from '@/lib/ntrip';
import {DOCK_TEST_REACH, DOCK_TEST_RUNS, LEFT_OUT_API, RPC} from '@/lib/openmower';
import {boardName, hasAllBoards, useFirmware} from '@/lib/firmware';
import {fmt, tr} from '@/lib/i18n';
import {BellIcon, CubeIcon, SearchIcon, SpeakerIcon} from '@/components/icons';
import {Fragment} from 'react';
import {anim, appear, DockTestArt, PAINT, Scene, SCREEN_LOOP, tap} from '../art';
import Guide, {type GuideStep} from '../Guide';

// the dashboard's values, the push messages, the stop button, the login, the cameras, the 3D view, mowing by hand, what the obstacle sensors saw and OpenMower's sounds on a mower that has them and more than one mower, step by step with a drawing for each

const DUR = SCREEN_LOOP;
const {card, field, well, text, dim, accent, onAccent} = PAINT;

// the top of the dashboard: the mower's name over its state, the round button with its first letter
function Head({name}: {name: string}) {
  return (
    <>
      <text x={24} y={34} fontSize={11} style={dim}>
        {name}
      </text>
      <text x={24} y={56} fontSize={20} fontWeight={600} style={text}>
        {tr('Mowing')}
      </text>
      <circle cx={290} cy={40} r={16} style={accent} />
      <text x={290} y={45} fontSize={14} fontWeight={700} textAnchor="middle" style={onAccent}>
        {name.charAt(0)}
      </text>
    </>
  );
}

// a value of the status card, faded in when it is ticked
function Row({y, label, value, from}: {y: number; label: string; value: string; from?: number}) {
  return (
    <g opacity={from === undefined ? 1 : 0}>
      {from !== undefined && appear(from)}
      <text x={190} y={y} fontSize={11} style={dim}>
        {label}
      </text>
      <text x={290} y={y} fontSize={11} textAnchor="end" style={text}>
        {value}
      </text>
    </g>
  );
}

// a tick box of the list in the settings, ticked at that fraction of the loop
function Tick({y, label, at}: {y: number; label: string; at?: number}) {
  return (
    <>
      <rect x={26} y={y - 10} width={12} height={12} rx={3} style={{fill: 'none', stroke: 'var(--text-secondary)'}} />
      <path d={`M28 ${y - 4} l3 3 l5 -6`} fill="none" strokeWidth={2} strokeLinecap="round" style={{stroke: 'var(--accent)'}} opacity={at === undefined ? 1 : 0}>
        {at !== undefined && appear(at)}
      </path>
      <text x={46} y={y} fontSize={11} style={text}>
        {label}
      </text>
    </>
  );
}

function ValuesArt() {
  return (
    <Scene label={tr('Your dashboard')}>
      <rect x={12} y={70} width={150} height={118} rx={12} style={card} />
      <text x={26} y={90} fontSize={11} fontWeight={600} style={dim}>
        {tr('Dashboard')}
      </text>
      <Tick y={112} label={tr('GPS')} />
      <Tick y={134} label={tr('Speed')} />
      <Tick y={156} label={tr('Mow motor')} at={0.4} />
      <Tick y={178} label={tr('Wi-Fi')} />
      <rect x={176} y={70} width={132} height={118} rx={12} style={card} />
      <Row y={96} label={tr('GPS')} value={`${fmt(1.8, 1)} cm`} />
      <Row y={120} label={tr('Speed')} value={`${fmt(0.4, 1)} m/s`} />
      <Row y={144} label={tr('Mow motor')} value="41 °C" from={0.45} />
      <Row y={168} label={tr('Wi-Fi')} value="-61 dBm" />
      <Head name={tr('Back lawn')} />
    </Scene>
  );
}

function AddArt() {
  return (
    <Scene label={tr('More than one mower')}>
      <rect x={20} y={20} width={280} height={164} rx={12} style={card} />
      <text x={36} y={46} fontSize={14} fontWeight={600} style={text}>
        {tr('Mowers')}
      </text>
      <text x={36} y={74} fontSize={12} style={text}>
        {tr('Back lawn')}
      </text>
      <text x={284} y={74} fontSize={11} textAnchor="end" style={dim}>
        192.168.1.40
      </text>
      <g opacity={0}>
        {appear(0.45)}
        <text x={36} y={100} fontSize={12} style={text}>
          {tr('Front lawn')}
        </text>
        <text x={284} y={100} fontSize={11} textAnchor="end" style={dim}>
          192.168.1.41
        </text>
      </g>
      <rect x={36} y={136} width={124} height={30} rx={15} style={accent}>
        {anim('opacity', DUR, [0, 0.3, 0.35, 0.4, 1], [1, 1, 0.5, 1, 1])}
      </rect>
      <text x={98} y={155} fontSize={12} textAnchor="middle" style={onAccent}>
        {tr('Add mower')}
      </text>
    </Scene>
  );
}

// the search at the top of the settings: a word typed, the hit under it tapped
function SearchArt() {
  const hit = `${tr('Sounds')} › ${tr('Talk volume')}`;
  return (
    <Scene label={tr('Find a setting')}>
      <rect x={12} y={12} width={296} height={176} rx={12} style={card} />
      <text x={24} y={42} fontSize={18} fontWeight={600} style={text}>
        {tr('Settings')}
      </text>
      <rect x={24} y={56} width={272} height={32} rx={16} style={field} />
      <rect x={24} y={56} width={272} height={32} rx={16} fill="none" stroke="var(--accent)" opacity={0}>
        {appear(0.12)}
      </rect>
      <g transform="translate(36 64)" style={{color: 'var(--text-secondary)'}}>
        <SearchIcon size={16} />
      </g>
      <text x={60} y={76.5} fontSize={12} style={dim}>
        {anim('opacity', DUR, [0, 0.25, 0.28, 1], [1, 1, 0, 0])}
        {tr('Search settings')}
      </text>
      <text x={60} y={76.5} fontSize={12} style={text} opacity={0}>
        {appear(0.28)}
        {tr('volume')}
      </text>
      <g opacity={0}>
        {appear(0.4)}
        <rect x={24} y={98} width={272} height={34} rx={8} style={field}>
          {tap(0.75)}
        </rect>
        <g transform="translate(36 107)" style={{color: 'var(--text-secondary)'}}>
          <SpeakerIcon size={16} />
        </g>
        <text x={62} y={119.5} fontSize={12} style={text}>
          {hit}
        </text>
      </g>
    </Scene>
  );
}

// the push messages: switched on, the first two steps, then a test sent and the bell for it
function NotifyArt() {
  const step = (n: number, y: number, label: string, at: number) => (
    <g opacity={0}>
      {appear(at)}
      <circle cx={38} cy={y} r={11} style={{...accent, fillOpacity: 0.25, stroke: 'var(--accent)'}} />
      <text x={38} y={y + 4} fontSize={11} fontWeight={700} textAnchor="middle" style={text}>
        {n}
      </text>
      <text x={60} y={y + 4} fontSize={12} style={text}>
        {label}
      </text>
    </g>
  );
  return (
    <Scene label={tr('Notifications')}>
      <rect x={12} y={12} width={296} height={176} rx={12} style={card} />
      <text x={26} y={45} fontSize={13} fontWeight={600} style={text}>
        {tr('Send push messages')}
      </text>
      <rect x={256} y={30} width={38} height={22} rx={11} style={well} />
      <rect x={256} y={30} width={38} height={22} rx={11} style={accent} opacity={0}>
        {appear(0.15)}
      </rect>
      <circle cx={283} cy={41} r={8} style={{fill: '#fff'}}>
        {anim('cx', DUR, [0, 0.15, 0.2, 1], [267, 267, 283, 283])}
      </circle>
      {step(1, 82, tr('Install the ntfy app'), 0.3)}
      {step(2, 112, tr('Subscribe to the topic'), 0.45)}
      <g opacity={0}>
        {appear(0.6)}
        <g>
          {tap(0.72)}
          <rect x={26} y={138} width={130} height={32} rx={16} style={accent} />
          <text x={91} y={158} fontSize={12} textAnchor="middle" style={onAccent}>
            {tr('Send a test')}
          </text>
        </g>
      </g>
      <g opacity={0} transform="translate(262 138)" style={{color: 'var(--accent)'}}>
        {appear(0.82)}
        <BellIcon size={32} />
      </g>
    </Scene>
  );
}

// the mower in the app's list, the address for remote access added under it
function AwayArt() {
  return (
    <Scene label={tr('Connecting remotely')}>
      <rect x={20} y={20} width={280} height={164} rx={12} style={card} />
      <text x={36} y={46} fontSize={14} fontWeight={600} style={text}>
        {tr('Your mowers')}
      </text>
      <text x={36} y={74} fontSize={12} style={text}>
        {tr('Back lawn')}
      </text>
      <text x={284} y={74} fontSize={11} textAnchor="end" style={dim}>
        192.168.1.40
      </text>
      <text x={36} y={100} fontSize={11} style={dim} opacity={0}>
        {appear(0.45)}
        {tr('Remote: {address}', {address: '100.64.0.7'})}
      </text>
      <rect x={36} y={136} width={248} height={30} rx={15} style={accent}>
        {tap(0.3)}
      </rect>
      <text x={160} y={155} fontSize={12} textAnchor="middle" style={onAccent}>
        {tr('Add address for remote access')}
      </text>
    </Scene>
  );
}

// remote access in the settings: turned on, the mower signed in to Tailscale, its address there
function RemoteArt() {
  return (
    <Scene label={tr('Connecting remotely')}>
      <rect x={12} y={12} width={296} height={176} rx={12} style={card} />
      <text x={26} y={45} fontSize={13} fontWeight={600} style={text}>
        {tr('Remote access')}
      </text>
      <rect x={256} y={30} width={38} height={22} rx={11} style={well} />
      <rect x={256} y={30} width={38} height={22} rx={11} style={accent} opacity={0}>
        {appear(0.15)}
      </rect>
      <circle cx={283} cy={41} r={8} style={{fill: '#fff'}}>
        {anim('cx', DUR, [0, 0.15, 0.2, 1], [267, 267, 283, 283])}
      </circle>
      <g opacity={0}>
        {appear(0.3)}
        <text x={26} y={80} fontSize={12} style={text}>
          {tr('Sign the mower in to Tailscale')}
        </text>
        <g>
          {tap(0.5)}
          <rect x={26} y={90} width={150} height={30} rx={15} style={accent} />
          <text x={101} y={109} fontSize={12} textAnchor="middle" style={onAccent}>
            {tr('Open sign-in page')}
          </text>
        </g>
      </g>
      <g opacity={0}>
        {appear(0.7)}
        <circle cx={31} cy={147} r={5} style={{fill: 'var(--soft-good)'}} />
        <text x={44} y={151} fontSize={13} fontWeight={600} style={text}>
          {tr('Connected')}
        </text>
        <text x={26} y={173} fontSize={11} style={dim}>
          {tr('Address')}
        </text>
        <text x={82} y={173} fontSize={11} style={text}>
          100.64.0.7
        </text>
      </g>
      {/* the phone in the same network */}
      <g opacity={0}>
        {appear(0.82)}
        <path d="M126 147H236" fill="none" strokeWidth={2} strokeDasharray="5 5" style={{stroke: 'var(--soft-good)'}} />
        <rect x={244} y={92} width={42} height={70} rx={8} strokeWidth={1.5} style={{...field, stroke: 'var(--text-secondary)'}} />
        <path d="M259 98.5H271" strokeWidth={2} strokeLinecap="round" style={{stroke: 'var(--text-secondary)'}} />
        <circle cx={265} cy={129} r={6} style={{fill: 'var(--soft-good)'}} />
        <text x={265} y={178} fontSize={11} textAnchor="middle" style={dim}>
          Tailscale
        </text>
      </g>
    </Scene>
  );
}

function SwitchArt() {
  const swap = (show: 'first' | 'second') => anim('opacity', DUR, [0, 0.6, 0.62, 1], show === 'first' ? [1, 1, 0, 0] : [0, 0, 1, 1]);
  return (
    <Scene label={tr('Switching mowers')}>
      <rect x={12} y={12} width={296} height={176} rx={12} style={card} />
      <g>
        {swap('first')}
        <Head name={tr('Back lawn')} />
      </g>
      <g opacity={0}>
        {swap('second')}
        <Head name={tr('Front lawn')} />
      </g>
      {/* the list the round button opens */}
      <g opacity={0}>
        {anim('opacity', DUR, [0, 0.25, 0.3, 0.6, 0.62, 1], [0, 0, 1, 1, 0, 0])}
        <rect x={168} y={62} width={130} height={58} rx={8} style={field} />
        <text x={180} y={84} fontSize={12} style={text}>
          {tr('Back lawn')}
        </text>
        <rect x={172} y={92} width={122} height={22} rx={5} style={accent} opacity={0}>
          {anim('opacity', DUR, [0, 0.45, 0.5, 1], [0, 0, 0.35, 0.35])}
        </rect>
        <text x={180} y={108} fontSize={12} style={text}>
          {tr('Front lawn')}
        </text>
      </g>
      <rect x={24} y={140} width={272} height={8} rx={4} style={well} />
      <rect x={24} y={140} width={190} height={8} rx={4} style={{fill: 'var(--success)'}} />
    </Scene>
  );
}

// a camera's picture with the cameras to switch to on it, the highlight going from front to the side to the back
function CameraArt() {
  const chips = (['front', 'left', 'rear'] as const).map((p) => tr(SHORT[p]));
  const at = (i: number) =>
    anim('opacity', DUR, [0, 0.33 * i, 0.33 * i + 0.02, 0.33 * (i + 1), Math.min(1, 0.33 * (i + 1) + 0.02), 1], i === 2 ? [0, 0, 1, 1, 1, 1] : [0, 0, 1, 1, 0, 0]);
  return (
    <Scene label={tr('Camera')}>
      <rect x={50} y={12} width={220} height={165} rx={12} style={{fill: '#9cc9e8'}} />
      <rect x={50} y={66} width={220} height={24} style={{fill: '#3d6b35'}} />
      <path d="M50 90 H270 V165 a12 12 0 0 1 -12 12 H62 a12 12 0 0 1 -12 -12 Z" style={{fill: '#4f8a43'}} />
      <path d="M150 90 L104 177 H138 Z M170 90 L192 177 H226 Z" style={{fill: '#5d9c50'}} />
      <rect x={75} y={143} width={170} height={26} rx={13} style={{fill: 'rgba(14, 18, 24, 0.6)'}} />
      {chips.map((label, i) => (
        <g key={label}>
          <rect x={79 + i * 55} y={146} width={52} height={20} rx={10} style={accent} opacity={i === 0 ? 1 : 0}>
            {at(i)}
          </rect>
          <text x={105 + i * 55} y={160} fontSize={11} textAnchor="middle" style={{fill: '#fff'}}>
            {label}
          </text>
        </g>
      ))}
    </Scene>
  );
}

const CAMERA_STEP: GuideStep = {
  title: 'Camera',
  text: "A mower with MowBite OS and cameras can show their picture on the dashboard: tap the camera at the top right of the status card, or check Camera picture in Settings › App › Appearance › Dashboard. On the picture you switch between the mower's cameras, such as front, side and rear, open it full screen or take it off the dashboard again. Where a camera recognizes things, AI view turns the boxes around them in the picture on and off. A tap on the picture puts these buttons away and brings them back. While recording an area, View picks the map or a camera, in landscape at the top. The mower only sends a picture while someone is watching, to at most two at a time. While the blade runs there is no picture for now, the app says why. A camera locked after a crash of the mower's system shows Unlock the camera: tap it twice, but only once it's clear the crash didn't come from the camera. In the Android app, you can talk through the mower's speaker: tap the round microphone button at the top right of the live view, and tap it again to stop. Everyone near the mower can hear you; the sound isn't saved. After 10 minutes the transmission ends automatically; a warning sound or the emergency stop ends it at once. The feature is only available on mowers with a speaker and with the login turned on.",
  Art: CameraArt,
};

// the cube on the status card tapped, the 3D view with the mower on its lawn opens over it
function View3dArt() {
  const wheel = (cx: number, cy: number, r: number) => (
    <g key={`${cx} ${cy}`}>
      <ellipse cx={cx} cy={cy} rx={r * 0.72} ry={r} fill="#17181b" />
      <ellipse cx={cx + 2} cy={cy} rx={r * 0.4} ry={r * 0.6} fill="#4a4c52" />
    </g>
  );
  return (
    <Scene label={tr('3D view')}>
      <rect x={12} y={12} width={296} height={176} rx={12} style={card} />
      <circle cx={58} cy={58} r={26} fill="none" strokeWidth={6} style={{stroke: 'var(--success)'}} />
      <text x={58} y={63} fontSize={13} fontWeight={700} textAnchor="middle" style={text}>
        {`91\u202f%`}
      </text>
      <text x={98} y={63} fontSize={17} fontWeight={600} style={text}>
        {tr('Mowing')}
      </text>
      <g>
        {tap(0.2)}
        <circle cx={280} cy={40} r={16} style={field} />
        <g transform="translate(270 30)" style={text}>
          <CubeIcon size={20} />
        </g>
      </g>
      {[0, 1].map((i) => (
        <rect key={i} x={26 + 137 * i} y={104} width={131} height={24} rx={8} style={well} />
      ))}
      <g opacity={0}>
        {appear(0.32)}
        <rect x={12} y={12} width={296} height={176} rx={12} fill="#2a3040" />
        <ellipse cx={160} cy={150} rx={138} ry={34} fill="#4a873b" />
        <path d="M34 160 L176 118 L236 123 L90 181 Z" fill="#5d9c50" />
        <ellipse cx={166} cy={152} rx={76} ry={14} fill="#000" opacity={0.3} />
        {wheel(214, 124, 23)}
        {wheel(110, 132, 13)}
        <path d="M108 118 L122 88 L184 62 L212 70 L218 120 L172 144 L118 140 Z" fill="#6d6259" />
        <path d="M122 88 L184 62 L212 70 L158 98 Z" fill="#93867a" />
        <path d="M108 118 L122 88 L158 98 L166 143 L118 140 Z" fill="#25272c" />
        <path d="M154 80 L170 74 L178 76 L162 83 Z" fill="#b3261e" />
        <path d="M96 138 L164 152 L172 146 L172 154 L164 160 L96 146 Z" fill="#1d1f23" />
        {wheel(176, 143, 16)}
        <text x={26} y={36} fontSize={14} fontWeight={600} fill="#f1f3f6">
          {tr('3D view')}
        </text>
      </g>
    </Scene>
  );
}

const VIEW_3D_STEP: GuideStep = {
  title: '3D view',
  text: `You can also see many mowers in 3D: tap the cube on the status card. If you don't see it, choose your mower under "Icons" in Map settings. Use "Show" to put the model on the dashboard too.`,
  Art: View3dArt,
};

// mowing by hand: the stick pushed, blade on asked at the first tap and on at the second, the pill saying so while it
// turns, blade off tapped and it's back
function HandArt() {
  const red = {fill: '#ff8a96'};
  return (
    <Scene label={tr('Hand mowing')}>
      <rect x={12} y={12} width={296} height={176} rx={12} style={card} />
      <circle cx={32} cy={36} r={5} style={red} />
      <text x={44} y={41} fontSize={13} fontWeight={600} style={red}>
        {anim('opacity', DUR, [0, 0.45, 0.48, 0.82, 0.85, 1], [1, 1, 0, 0, 1, 1])}
        {tr('Hand mowing')}
      </text>
      <text x={44} y={41} fontSize={13} fontWeight={600} style={red} opacity={0}>
        {anim('opacity', DUR, [0, 0.45, 0.48, 0.82, 0.85, 1], [0, 0, 1, 1, 0, 0])}
        {tr('Blade running')}
      </text>
      <circle cx={72} cy={118} r={40} style={well} />
      <circle cx={72} cy={118} r={15} style={field}>
        {anim('cy', DUR, [0, 0.1, 0.2, 0.28, 0.55, 0.62, 0.72, 0.78, 1], [118, 96, 96, 118, 118, 96, 96, 118, 118])}
      </circle>
      <rect x={124} y={132} width={92} height={34} rx={8} style={field} />
      <text x={170} y={153} fontSize={11} textAnchor="middle" style={text}>
        {anim('opacity', DUR, [0, 0.3, 0.32, 0.45, 0.47, 0.85, 0.87, 1], [1, 1, 0, 0, 0.4, 0.4, 1, 1])}
        {tr('Blade on')}
      </text>
      <text x={170} y={153} fontSize={10} fontWeight={600} textAnchor="middle" style={red} opacity={0}>
        {anim('opacity', DUR, [0, 0.3, 0.32, 0.45, 0.47, 1], [0, 0, 1, 1, 0, 0])}
        {tr('Sure? Blade on')}
      </text>
      <g>
        {tap(0.8)}
        <rect x={224} y={132} width={78} height={34} rx={8} style={{...field, stroke: '#ff8a96'}} />
        <text x={263} y={153} fontSize={11} fontWeight={600} textAnchor="middle" style={red}>
          {tr('Blade off')}
        </text>
      </g>
    </Scene>
  );
}

const HAND_STEP: GuideStep = {
  title: 'Hand mowing',
  text: "A mower with MowBite OS that offers it lets you mow by hand. Each time the app first says what matters. Then you drive with the joystick and turn the blade on with two taps. The blade goes off when you tap Blade off, leave the page or the app, don't drive for a while, and a few seconds after the connection drops. Keep the mower in sight yourself, the camera picture is only a help, and nothing keeps it inside the map. When you're done, tap End mowing by hand. While it runs, every other page shows a bar with Blade off.",
  Art: HandArt,
};

// the map with a hedgehog seen on the lawn, its card with the photo coming up as it's tapped
function ObstaclesArt() {
  return (
    <Scene label={tr('Obstacles')}>
      <rect x={24} y={12} width={272} height={165} rx={12} style={{fill: '#4f8a43'}} />
      <path d="M60 40 H260 M60 70 H260 M60 100 H260" style={{stroke: '#5d9c50', strokeWidth: 14}} />
      <circle cx={200} cy={60} r={22} style={{fill: 'color-mix(in srgb, var(--c-seen) 22%, transparent)', stroke: 'var(--c-seen)', strokeWidth: 1.5, strokeDasharray: '4 3'}} />
      <g transform="translate(200 60) scale(0.9)">{obstacleMark('ANIMAL')}</g>
      <g opacity={0}>
        {appear(0.35)}
        <rect x={40} y={100} width={240} height={68} rx={10} style={card} />
        <rect x={50} y={108} width={68} height={52} rx={6} style={{fill: '#9cc9e8'}} />
        <rect x={50} y={130} width={68} height={30} style={{fill: '#4f8a43'}} />
        <ellipse cx={84} cy={144} rx={13} ry={7} style={{fill: '#5c4630'}} />
        <rect x={68} y={134} width={32} height={18} style={{fill: 'none', stroke: '#ffd400', strokeWidth: 2}} />
        <text x={130} y={126} fontSize={13} fontWeight={600} style={text}>
          {tr('Hedgehog')}
        </text>
        <text x={130} y={146} fontSize={11} style={dim}>
          {tr('Only seen')}
        </text>
      </g>
    </Scene>
  );
}

const OBSTACLES_STEP: GuideStep = {
  title: 'Obstacles',
  text: "A mower with MowBite OS and an obstacle sensor shows the obstacles it saw on the map. The dashboard and the map show only the obstacles of the latest mow. Turn it on in Settings › Mower › Obstacles. Each one is a circle with a sign for a person, an animal or a thing, it pulses when it was seen a moment ago. Tap the sign: when and how often it was seen and, with photos on, its photo with a box around it, to download as well. Delete one there, or all of them in the settings.{cleared} Activity › Obstacles lists what it saw day by day, older sightings too, with the photo where there is one. Where the mower can, it also stops for them: it stands with the blade off and goes on by itself once the place is free. Set to drive around, it drives around an object that stands still, with the blade on, and the circle around it shows on the map as unmowed. It never drives around people and animals.{sensitivity} Set to show, the settings count how often it would have stopped. When the sensor can't see, for example because it's too dark or covered, the dashboard says so with the reason: before a start and, a few seconds on, while the mower is out. It still mows then, but sees nothing in its way. The camera looks ahead. On a mower with a camera behind, that one looks back while it backs into the dock; near the dock the mower then only stops for people and animals. If that camera can't see, the mower waits a few seconds, docks anyway and says so. The camera is a help and no replacement for keeping an eye on the mower. The photos stay on the mower and can show people.",
  Art: ObstaclesArt,
};

const OBSTACLES_SENSITIVITY =
  'Sensitivity sets how early and how often it reports obstacles: Careful reports more, Relaxed fewer and can miss something; people and animals are always reported as with Normal.';
const OBSTACLES_CLEARED = 'One you delete while the mower still sees it only comes back once it was out of sight for a while and is seen again.';

const DOCK_TEST_STEP: GuideStep = {
  title: 'Docking test',
  text: "A mower with MowBite OS and a dock camera can test docking by the camera alone. Put it in front of the dock: at most {cm} cm beside the line straight out of the dock and less than {deg}° skewed. Then tap Test docking by camera in the settings under The mower itself and confirm.{series} It drives off by itself, slowly and with the blade off, without map or GPS: stay at the STOP button. Stop docking on the dashboard or STOP on the mower ends it. If it doesn't get onto the contacts, the activity says why.",
  Art: DockTestArt,
};
// where the mower takes several dockings in a row
const DOCK_TEST_SERIES = 'Before you confirm, you can pick up to {n} dockings in a row: after each one the mower drives out of the dock by itself and docks again. The first one that fails ends the test.';

// the sounds card of the settings: switched on, the volume and the language, then saved
function SoundsArt() {
  return (
    <Scene label={tr('Sounds')}>
      <rect x={12} y={14} width={296} height={172} rx={12} style={card} />
      <Tick y={44} label={tr('Play sounds')} at={0.2} />
      <text x={26} y={76} fontSize={11} style={text}>
        {tr('Volume {n} %', {n: 60})}
      </text>
      <rect x={26} y={88} width={268} height={6} rx={3} style={well} />
      <rect x={26} y={88} width={161} height={6} rx={3} style={accent} />
      <circle cx={187} cy={91} r={8} style={accent} />
      <text x={26} y={124} fontSize={11} style={dim}>
        {tr('Language')}
      </text>
      <rect x={26} y={134} width={130} height={28} rx={8} style={field} />
      <text x={38} y={152} fontSize={12} style={text}>
        {soundLanguageText('en')}
      </text>
      <g opacity={0}>
        {appear(0.6)}
        <rect x={210} y={133} width={84} height={30} rx={15} style={accent} />
        <text x={252} y={152} fontSize={12} textAnchor="middle" style={onAccent}>
          {tr('Save')}
        </text>
      </g>
    </Scene>
  );
}

// mowed lanes solid, one piece left out dashed like the open lanes below, then the warning on it and below
function LeftOutArt() {
  const open = {stroke: '#fff', strokeOpacity: 0.7, strokeWidth: 1.5, strokeDasharray: '5 5'};
  return (
    <Scene label={tr('Pieces left out')}>
      <rect x={24} y={12} width={272} height={165} rx={12} style={{fill: '#4f8a43'}} />
      <path d="M50 36 H270 M50 64 H130 M190 64 H270" style={{stroke: '#6aa85c', strokeWidth: 18}} />
      <path d="M130 64 H190 M50 92 H270 M50 120 H270" style={open} />
      <circle cx={260} cy={92} r={9} style={accent} />
      <g opacity={0}>
        {appear(0.45)}
        <path d="M152 70 l8 -14 l8 14 z" style={{fill: '#e0a100'}} />
        <rect x={40} y={134} width={240} height={34} rx={10} style={card} />
        <path d="M58 158 l8 -14 l8 14 z" style={{fill: '#e0a100'}} />
        <text x={84} y={156} fontSize={12} fontWeight={600} style={text}>
          {tr('Piece left out')}
        </text>
      </g>
    </Scene>
  );
}

// MowBite OS skips a piece where the position is lost again and comes back for it once
const LEFT_OUT_STEP: GuideStep = {
  title: 'Pieces left out',
  text: "If the mower loses its position at one spot again and again, it skips a short piece there and mows the rest of the area. On the map these spots stay dashed like open lanes and don't count towards the progress. As soon as the rest of the area is done, it comes back for them once. If that doesn't work either, they stay unmowed and you get a warning.",
  Art: LeftOutArt,
};

// OpenMower's own sounds, on a mower that has them (1.5.0 on)
const SOUNDS_STEP: GuideStep = {
  title: 'Sounds',
  text: 'OpenMower 1.5.0 and later can speak. Settings › Mower › Sounds turns that on or off and sets the volume and the language. Save passes it to the MowBite Updater: it restarts OpenMower once the mower rests quietly in the dock, and from then on it applies. Without the updater, the card shows the lines to enter in mower_params.yaml yourself.',
  Art: SoundsArt,
};

// the support package's sheet: its parts ticked, the track left out, then saved
function SupportArt() {
  return (
    <Scene label={tr('Support package')}>
      <rect x={12} y={14} width={296} height={172} rx={12} style={card} />
      <text x={26} y={40} fontSize={14} fontWeight={600} style={text}>
        {tr('Support package')}
      </text>
      <Tick y={68} label={tr('Mower log')} />
      <Tick y={92} label={tr('Events')} />
      <Tick y={116} label={tr('Planner log')} />
      <Tick y={140} label={tr('The driven track')} at={0.25} />
      <g opacity={0}>
        {appear(0.6)}
        <rect x={190} y={150} width={104} height={28} rx={14} style={accent} />
        <text x={242} y={168} fontSize={12} textAnchor="middle" style={onAccent}>
          {tr('Save the file')}
        </text>
      </g>
    </Scene>
  );
}

// the expert page: one tab after the other, lines of the log, the track with the mower, sensors with their values
function ExpertArt() {
  const tabs = ['Mower log', 'Position', 'Sensors'];
  const sensors = [
    ['Battery Voltage', `${fmt(26.1, 1)} V`, 'l13 -3 l13 1 l13 -5 l13 2 l13 -6'],
    ['GPS Accuracy', `${fmt(1.8, 1)} cm`, 'l13 -4 l13 5 l13 -3 l13 -4 l13 3'],
    ['Blade Speed', `${fmt(3050)} ${tr('rpm')}`, 'l13 1 l13 -2 l13 2 l13 -1 l13 0'],
  ];
  return (
    <Scene label={tr('Expert')}>
      <rect x={12} y={6} width={296} height={188} rx={12} style={card} />
      <text x={26} y={28} fontSize={13} fontWeight={600} style={text}>
        {tr('Expert')}
      </text>
      <rect x={24} y={38} width={272} height={26} rx={13} style={well} />
      <rect x={24} y={38} width={90} height={26} rx={13} style={card}>
        {anim('x', DUR, [0, 0.32, 0.35, 0.64, 0.67, 1], [24, 24, 115, 115, 206, 206])}
      </rect>
      {tabs.map((name, i) => (
        <text key={name} x={69 + 91 * i} y={55} fontSize={11} textAnchor="middle" style={text}>
          {tr(name)}
        </text>
      ))}
      <g opacity={0}>
        {anim('opacity', DUR, [0, 0.32, 0.34, 1], [1, 1, 0, 0])}
        {[180, 132, 206, 160].map((width, i) => (
          <g key={width}>
            <circle cx={34} cy={88 + 26 * i} r={4} style={{fill: i === 1 ? 'var(--error)' : 'var(--soft-warn)'}} />
            <rect x={48} y={84 + 26 * i} width={width} height={8} rx={4} style={well} />
          </g>
        ))}
      </g>
      <g opacity={0}>
        {anim('opacity', DUR, [0, 0.33, 0.35, 0.64, 0.66, 1], [0, 0, 1, 1, 0, 0])}
        <rect x={24} y={74} width={272} height={84} rx={8} style={field} />
        <path d="M44 144 H150 a10 10 0 0 0 0 -20 H70 a10 10 0 0 1 0 -20 H196" fill="none" strokeWidth={2} style={{stroke: 'var(--accent)'}} />
        <path d="M196 96 l16 8 l-16 8 z" style={accent} />
        <text x={26} y={180} fontSize={11} style={dim}>
          {tr('Accuracy')}
        </text>
        <text x={294} y={180} fontSize={11} textAnchor="end" style={text}>
          {sensors[1][1]}
        </text>
      </g>
      <g opacity={0}>
        {appear(0.66)}
        {sensors.map(([name, value, line], i) => (
          <g key={name}>
            <rect x={24} y={78 + 34 * i} width={272} height={28} rx={8} style={well} />
            <text x={34} y={96 + 34 * i} fontSize={11} style={text}>
              {tr(name)}
            </text>
            <path d={`M146 ${96 + 34 * i} ${line}`} fill="none" strokeWidth={1.5} style={{stroke: 'var(--accent)'}} />
            <text x={286} y={96 + 34 * i} fontSize={11} textAnchor="end" style={text}>
              {value}
            </text>
          </g>
        ))}
      </g>
    </Scene>
  );
}

const EXPERT_STEP: GuideStep = {
  title: 'Expert page',
  text: 'Settings › Mower › Expert shows what the mower reports in more detail. "Mower log" shows its warnings and errors, with the newest at the top. You can filter, search, and copy them. "Position" shows where the mower is right now, how accurate the position is, and which way it\'s facing. You also see its track from the last 5 minutes. The track only starts when you open the page. "Sensors" shows all sensors with their latest value. Tap a sensor to see its history from the last 48 hours. The coordinates under "Position" reveal where your garden is. Only share them if you\'re fine with that.',
  Art: ExpertArt,
};

const SUPPORT_STEP: GuideStep = {
  title: 'Support package',
  text: 'If something went wrong, create a support package: from a mow under Activity, or for the last few days in the settings. You see every part before you save it and can leave parts out. The app uploads nothing.',
  Art: SupportArt,
};

// the dashboard with the red STOP at the bottom right, pressed, and its answer coming up over it
function StopArt() {
  return (
    <Scene label={tr('Stop button')}>
      <rect x={12} y={12} width={296} height={176} rx={12} style={card} />
      <Head name={tr('Back lawn')} />
      <g opacity={0}>
        {appear(0.45)}
        <rect x={60} y={96} width={176} height={40} rx={10} style={field} />
        <text x={72} y={121} fontSize={12} fontWeight={600} style={text}>
          {tr('Mower stopped')}
        </text>
      </g>
      <polygon points="262,140 280,140 293,153 293,171 280,184 262,184 249,171 249,153" style={{fill: '#c62828'}}>
        {anim('opacity', DUR, [0, 0.3, 0.35, 0.4, 1], [1, 1, 0.6, 1, 1])}
      </polygon>
      <text x={271} y={166} fontSize={11} fontWeight={800} textAnchor="middle" style={{fill: '#fff'}}>
        STOP
      </text>
    </Scene>
  );
}

const STOP_STEP: GuideStep = {
  title: 'Stop button',
  text: "On a mower with MowBite OS a red STOP button sits at the bottom right while the mower drives, mows or calibrates, also in an emergency stop and without the connection. While it stands still, in the dock or on the lawn, the button is gone. One press stops a mower that drives or mows, like STOP on the mower: the emergency stop is on then, and the dashboard says what to do next. Without Wi-Fi the press doesn't reach the mower, then press STOP on the mower. The button doesn't replace STOP on the mower.",
  Art: StopArt,
};

// the theft alarm on the dashboard, cleared with a tap
function AlarmArt() {
  return (
    <Scene label={tr('Alarm')}>
      <rect x={12} y={12} width={296} height={176} rx={12} style={card} />
      <rect x={26} y={30} width={268} height={84} rx={10} style={{fill: '#c62828'}}>
        {anim('opacity', DUR, [0, 0.2, 0.25, 0.3, 1], [1, 1, 0.6, 1, 1])}
      </rect>
      <text x={40} y={58} fontSize={13} fontWeight={700} style={{fill: '#fff'}}>
        {tr('Alarm: mower moved')}
      </text>
      <text x={40} y={84} fontSize={11} style={{fill: '#fff'}}>
        {tr('Google Maps')}
      </text>
      <g>
        {tap(0.6)}
        <rect x={26} y={132} width={150} height={34} rx={17} style={accent} />
        <text x={101} y={154} fontSize={12} fontWeight={600} textAnchor="middle" style={{fill: '#fff'}}>
          {tr('Clear the alarm')}
        </text>
      </g>
    </Scene>
  );
}

const ALARM_STEP: GuideStep = {
  title: 'Alarm',
  text: "In the dock, the alarm goes off as soon as the mower is lifted. In the garden, it only goes off once the mower leaves your areas. It can then sound a siren, flash its lights, take photos, and send you its location. A button code turns the alarm off on the mower. After five wrong codes, code entry is locked for at least 5 min. It can only send an alert while the mower is on and connected. It won't stop anyone.",
  Art: AlarmArt,
};

// a profile in use and the way the data go, in the settings
function CellularArt() {
  return (
    <Scene label={tr('Mobile data')}>
      <rect x={12} y={12} width={296} height={176} rx={12} style={card} />
      <text x={30} y={44} fontSize={13} fontWeight={700}>
        {tr('eSIM profiles')}
      </text>
      <rect x={26} y={58} width={268} height={40} rx={10} style={accent}>
        {anim('opacity', DUR, [0, 0.4, 0.5, 1], [0.5, 0.5, 1, 1])}
      </rect>
      <text x={40} y={83} fontSize={12} style={{fill: '#fff'}}>
        {tr('In use')}
      </text>
      <text x={30} y={130} fontSize={12}>
        {tr('Use mobile data')}
      </text>
      <text x={30} y={156} fontSize={11}>
        {tr('Only without Wi-Fi')}
      </text>
    </Scene>
  );
}

const CELLULAR_STEP: GuideStep = {
  title: 'Mobile data',
  text: 'A Tron with a modem can go online over mobile data: Settings › Mower › Mobile data. Add an eSIM there from the QR code of your provider; the code works only once. Choose when the mower uses mobile data and whether the correction data for RTK may come over it. The app still reaches the mower only over Wi-Fi; over mobile data go the correction data, push messages and SMS. Who gets an SMS is set under Notifications. Updates and the live view only go over mobile data if you allow it there. At 80 % and at 100 % of your data limit the mower lets you know.',
  Art: CellularArt,
};

// the list of a caster under its field: the station at the garden tapped, its name in the field
function MountpointsArt() {
  const rows = [
    ['VRS_3_4G', tr('for your location')],
    ['DEMO00', kmText(4210)],
    ['DEMO01', kmText(9960)],
  ];
  return (
    <Scene label={tr('Correction data (NTRIP)')}>
      <rect x={12} y={6} width={296} height={188} rx={12} style={card} />
      <text x={26} y={28} fontSize={13} fontWeight={600} style={text}>
        {tr('Correction data (NTRIP)')}
      </text>
      <text x={26} y={48} fontSize={11} style={dim}>
        {tr('Mountpoint')}
      </text>
      <rect x={24} y={54} width={272} height={26} rx={6} style={field} />
      <text x={34} y={71} fontSize={11} style={text} opacity={0}>
        {appear(0.5)}
        {rows[0][0]}
      </text>
      {rows.map(([name, about], i) => (
        <g key={name}>
          {i === 0 && tap(0.4)}
          <rect x={24} y={90 + 33 * i} width={272} height={28} rx={8} style={well} />
          <text x={34} y={108 + 33 * i} fontSize={11} fontWeight={600} style={text}>
            {name}
          </text>
          <text x={286} y={108 + 33 * i} fontSize={11} textAnchor="end" style={i ? dim : {fill: 'var(--soft-good)'}}>
            {about}
          </text>
        </g>
      ))}
    </Scene>
  );
}

const MOUNTPOINTS_STEP: GuideStep = {
  title: 'Correction data (NTRIP)',
  text: '{about} You can also choose the mountpoint from a list in Settings › Mower › Correction data (NTRIP). First enter the host and port of the service, then tap "Choose from a list".',
  Art: MountpointsArt,
};

// what docking learned at the station, in the docking settings
function LearnArt() {
  return (
    <Scene label={tr('Learn from dockings')}>
      <rect x={12} y={12} width={296} height={176} rx={12} style={card} />
      <rect x={130} y={40} width={60} height={40} rx={6} style={accent}>
        {anim('x', DUR, [0, 0.4, 0.6, 1], [130, 130, 138, 138])}
      </rect>
      <line x1={160} y1={170} x2={160} y2={84} stroke="currentColor" strokeDasharray="6 6" />
      <text x={40} y={130} fontSize={12}>
        {tr('What the mower learned for docking')}
      </text>
    </Scene>
  );
}

const LEARN_STEP: GuideStep = {
  title: 'Learn from dockings',
  text: "On MowBite OS the mower learns from its dockings by position. After each docking with RTK fix it notes where it really stands in the dock and where the contacts begin. After at least 3 such dockings it shifts its line into the dock by that, only within fixed limits. The recorded dock on the map doesn't change. In the settings under Docking you see what it learned and the last docking attempts, and Forget what was learned resets it, as does recording the dock again. If it docks clearly off the recorded dock several times in a row, it stops shifting the line and shows Dock moved?: check the dock, then record it again.",
  Art: LearnArt,
};

// the way back to OpenMower in the updates
function FirmwareArt() {
  const boards = [
    ['chassis', '1.4.2'],
    ['cutter', '2.0.7 → 2.1.0'],
    ['rtk', '5.1.0'],
  ];
  return (
    <Scene label={tr('Board firmware')}>
      <rect x={12} y={12} width={296} height={176} rx={12} style={card} />
      {boards.map(([board, version], i) => (
        <Fragment key={board}>
          <text x={26} y={36 + i * 36} fontSize={12} fontWeight={600} style={text}>
            {boardName(board)}
          </text>
          <text x={26} y={50 + i * 36} fontSize={11} style={dim}>
            {version}
          </text>
        </Fragment>
      ))}
      <g>
        {tap(0.25)}
        <rect x={188} y={60} width={106} height={30} rx={15} style={accent} />
        <text x={241} y={79} fontSize={12} textAnchor="middle" style={onAccent}>
          {tr('Update')}
        </text>
      </g>
      <g opacity={0}>
        {appear(0.5)}
        <rect x={26} y={136} width={268} height={42} rx={10} style={field} />
        <path d="M52 143v9M48 148.5l4 4 4-4" fill="none" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" style={{stroke: 'var(--foreground)'}} />
        <path d="M42 164c0-5 4-7 10-7s10 2 10 7z" style={{fill: '#c62828'}} />
        <path d="M36 170c1-4 3-6 6-6h20c3 0 5 2 6 6" fill="none" strokeWidth={2} strokeLinecap="round" style={{stroke: 'var(--foreground)'}} />
        <text x={80} y={161} fontSize={12} fontWeight={600} style={text}>
          {tr('Test STOP on the mower')}
        </text>
      </g>
    </Scene>
  );
}

const FIRMWARE_STEP: GuideStep = {
  title: 'Board firmware',
  text: "The Tron has three boards with their own firmware: drive, blade, and GPS. If there's a newer version, you'll find it under Settings › Software and data › Updates. It is only installed when you start the update there. The mower has to be charging in the dock with at least 50% battery, and it must not lose power. A test follows: for the drive and blade boards, press STOP on the mower once and release it. For the GPS board, the mower needs to receive positions. The mower won't drive again until the test passes. If time runs out, start the test again under Updates.",
  Art: FirmwareArt,
};

// what is restarted, as asked in the updates
function RestartArt() {
  return (
    <Scene label={tr('Restart')}>
      <rect x={12} y={12} width={296} height={176} rx={12} style={card} />
      <text x={26} y={38} fontSize={14} fontWeight={600} style={text}>
        {tr('Restart')}
      </text>
      {[tr('MowBite OS only'), tr('Whole mower')].map((name, i) => (
        <g key={name}>
          <rect x={26} y={50 + 44 * i} width={268} height={36} rx={10} strokeWidth={i ? 1 : 1.5} style={i ? field : {...field, stroke: 'var(--accent)'}} />
          <circle cx={44} cy={68 + 44 * i} r={7} fill="none" strokeWidth={1.5} style={{stroke: i ? 'var(--text-secondary)' : 'var(--accent)'}} />
          {!i && <circle cx={44} cy={68} r={4} style={accent} />}
          <text x={60} y={72 + 44 * i} fontSize={12} fontWeight={600} style={text}>
            {name}
          </text>
        </g>
      ))}
      <g>
        {tap(0.6)}
        <rect x={26} y={142} width={166} height={32} rx={16} style={{fill: '#c62828'}} />
        <text x={109} y={162} fontSize={12} fontWeight={600} textAnchor="middle" style={{fill: '#fff'}}>
          {tr('Restart MowBite OS')}
        </text>
      </g>
      <rect x={200} y={142} width={94} height={32} rx={16} style={field} />
      <text x={247} y={162} fontSize={12} textAnchor="middle" style={text}>
        {tr('Cancel')}
      </text>
    </Scene>
  );
}

const RESTART_STEP: GuideStep = {
  title: 'Restart',
  text: 'If something isn\'t responding, a restart often helps. Under Settings › Software and data › Updates, tap "Restart" and try "MowBite OS only" first. If that doesn\'t help, choose "Whole mower": the base system restarts too, which takes about a minute. The mower has to be idle, with no emergency stop active.',
  Art: RestartArt,
};

function BackArt() {
  return (
    <Scene label={tr('Back to OpenMower')}>
      <rect x={12} y={12} width={296} height={176} rx={12} style={card} />
      <text x={40} y={60} fontSize={13} fontWeight={700}>
        {tr('Back to OpenMower')}
      </text>
      <g>
        {tap(0.6)}
        <rect x={40} y={110} width={200} height={34} rx={17} style={accent} />
        <text x={140} y={132} fontSize={12} fontWeight={600} textAnchor="middle" style={{fill: '#fff'}}>
          {tr('Back to OpenMower')}
        </text>
      </g>
    </Scene>
  );
}

const BACK_STEP: GuideStep = {
  title: 'Back to OpenMower',
  text: "While MowBite OS runs in place of OpenMower, Settings › Software and data › Updates offers Back to OpenMower. It works only while the mower is idle in the dock with the blade off and no emergency stop on. Leave it in the dock until it's done, that takes a few minutes. OpenMower gets MowBite OS's map without what it can't take. If that would let OpenMower mow areas that aren't meant to be mowed, it gets its map from before the switch instead. Then the app finds the mower at the same address again, otherwise the updater's own page shows how far it got. To go back to MowBite OS, open \"MowBite OS\" in Updates and tap \"Switch to MowBite OS\".",
  Art: BackArt,
};

// the login in the settings: turned on, On/OK pressed at the mower, a password set, then it's on
function LoginArt() {
  return (
    <Scene label={tr('Login')}>
      <rect x={12} y={12} width={296} height={176} rx={12} style={card} />
      <text x={26} y={40} fontSize={13} fontWeight={600} style={text}>
        {tr('Login')}
      </text>
      <path d="M272 34v-6a8 8 0 0 1 16 0v6" fill="none" strokeWidth={2.5} style={{stroke: 'var(--accent)'}} />
      <rect x={267} y={34} width={26} height={18} rx={4} style={accent} />
      <g>
        {tap(0.15)}
        <rect x={26} y={56} width={110} height={30} rx={15} style={accent} />
        <text x={81} y={75} fontSize={12} textAnchor="middle" style={onAccent}>
          {tr('Turn on')}
        </text>
      </g>
      <g opacity={0}>
        {appear(0.3)}
        <circle cx={52} cy={122} r={20} style={field} />
        <circle cx={52} cy={122} r={20} fill="none" strokeWidth={2} style={{stroke: 'var(--accent)'}}>
          {anim('r', DUR, [0, 0.3, 0.45, 1], [20, 20, 30, 30])}
          {anim('opacity', DUR, [0, 0.3, 0.45, 1], [0, 1, 0, 0])}
        </circle>
        <text x={52} y={126} fontSize={10} fontWeight={700} textAnchor="middle" style={text}>
          {tr('On/OK')}
        </text>
      </g>
      <g opacity={0}>
        {appear(0.55)}
        <text x={96} y={104} fontSize={11} style={dim}>
          {tr('Password')}
        </text>
        <rect x={96} y={110} width={198} height={28} rx={8} style={field} />
        <text x={108} y={129} fontSize={12} style={text}>
          ••••••••••
        </text>
      </g>
      <g opacity={0}>
        {appear(0.8)}
        <path d="M28 165l5 5 9-10" fill="none" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" style={{stroke: 'var(--accent)'}} />
        <text x={50} y={170} fontSize={12} fontWeight={600} style={text}>
          {tr('The login is on')}
        </text>
      </g>
    </Scene>
  );
}

const LOGIN_STEP: GuideStep = {
  title: 'Login',
  text: 'The login is optional. With a login you enter a password once on each device, then the device stays signed in. Turn it on in Settings › Mower › Login: tap “Turn on”, briefly press On/OK on the mower, set a password. STOP works without a login too.',
  Art: LoginArt,
};

// only the app keeps a second address
const AWAY_STEP: GuideStep = {
  title: 'Connecting remotely',
  text: `You need a VPN such as Tailscale on your phone and at home. In the app, go to Settings › App › Your mowers, tap "Add address for remote access", and enter the address from your VPN. The app uses it when it can't reach the mower at home. Driving the mower yourself, Wi-Fi, and SSH only work at home.`,
  Art: AwayArt,
};
// with MowBite OS's own way from away the app keeps the address itself
const REMOTE_STEP: GuideStep = {
  title: AWAY_STEP.title,
  text: 'In Settings › Mower › Remote access, turn on remote access and sign the mower in to Tailscale. On your phone, you need the Tailscale app with the same account. Driving the mower yourself, Wi-Fi, and SSH only work at home.',
  Art: RemoteArt,
};

const STEPS: GuideStep[] = [
  {
    title: 'Your dashboard',
    text: "The dashboard shows what the mower is doing, its battery and a few values under it, such as GPS, speed and temperatures. You pick which values it shows in Settings › App › Appearance › Dashboard: check or uncheck each one. One that's off still shows while it warns. Next to each page title, you can see what the mower is doing. Tap there to go to the dashboard. During an emergency stop, the Dashboard tab turns red.",
    Art: ValuesArt,
  },
  {
    title: 'Find a setting',
    text: 'At the top of Settings, use Search settings to find an option by name, such as “volume”. Tap a result to jump straight to it.',
    Art: SearchArt,
  },
  {
    title: 'Notifications',
    text: 'In Settings › App › Notifications, turn on "Send push messages". Install the ntfy app, subscribe to the topic, and send a test message.',
    Art: NotifyArt,
  },
  {
    title: 'More than one mower',
    text: "You can add each of your mowers with MowBite: in Settings › App › Your mowers, under Add another mower, enter a name and its address in your home network (IP or name) and tap Add mower. If a different mower responds at this address, the app asks if it's yours. Until you confirm this, the app won't send it any commands except STOP.",
    Art: AddArt,
  },
  {
    title: 'Switching mowers',
    text: "With more than one, the dashboard has a round button with the first letter of the mower's name at the top right (on a computer the choice is in the sidebar). Tap it and pick a mower. Its name stands above the state, so you always see which one you're looking at.",
    Art: SwitchArt,
  },
];

export default function AppGuidePage() {
  const app = useIsApp();
  const cameras = useCameras().on;
  const obstacles = !!useRpcMethods()?.has(RPC.obstaclesList);
  const hand = !!useRpcMethods()?.has(MANUAL.start);
  const dockTest = !!useRpcMethods()?.has(RPC.dockingTest);
  const alarm = !!useRpcMethods()?.has(RPC.alarmGet);
  const learn = !!useRpcMethods()?.has(RPC.dockingLearned);
  const back = !!useRpcMethods()?.has(RPC.openmowerStatus);
  const firmware = hasAllBoards(useFirmware());
  const restart = useHostOffers(RPC.hostReboot);
  const cellular = useHostOffers(RPC.hostCellularGet);
  const mountpoints = !!useRpcMethods()?.has(RPC.ntripMountpoints);
  // a mower with all of its tabs
  const expert = useExpertTabs()?.length === EXPERT_TABS.length;
  const remote = useRemoteOffered();
  const series = useDockTestSeries() ? ` ${tr(DOCK_TEST_SERIES, {n: DOCK_TEST_RUNS})}` : '';
  const testStep = {...DOCK_TEST_STEP, vars: {...DOCK_TEST_REACH, series}};
  const sounds = useMowerSounds()?.kind === 'openmower';
  const api = useOsApi();
  const stop = api >= REMOTE_STOP_API;
  // a mower with the login (mowbite/auth/status), on or off
  const login = useAuth().status !== null;
  // api 91: what a deleted one does, and the sensitivity where the mower offers levels
  const head = useObstacleHead();
  const obstaclesStep = {
    ...OBSTACLES_STEP,
    vars: {
      cleared: head?.sensitivities ? ` ${tr(OBSTACLES_CLEARED)}` : '',
      sensitivity: sensitivitiesOffered(head).length > 1 ? ` ${tr(OBSTACLES_SENSITIVITY)}` : '',
    },
  };
  const steps = [
    ...STEPS.slice(0, 3),
    ...(stop ? [STOP_STEP] : []),
    ...(login ? [LOGIN_STEP] : []),
    ...(alarm ? [ALARM_STEP] : []),
    ...(cellular ? [CELLULAR_STEP] : []),
    ...(mountpoints ? [{...MOUNTPOINTS_STEP, vars: {about: tr(ABOUT_CORRECTIONS)}}] : []),
    ...(cameras ? [CAMERA_STEP] : []),
    VIEW_3D_STEP,
    ...(hand ? [HAND_STEP] : []),
    ...(obstacles ? [obstaclesStep] : []),
    ...(dockTest ? [testStep] : []),
    ...(learn ? [LEARN_STEP] : []),
    ...(api >= LEFT_OUT_API ? [LEFT_OUT_STEP] : []),
    ...(firmware ? [FIRMWARE_STEP] : []),
    ...(restart ? [RESTART_STEP] : []),
    ...(back ? [BACK_STEP] : []),
    ...(sounds ? [SOUNDS_STEP] : []),
    ...STEPS.slice(3),
    ...(app ? [remote ? REMOTE_STEP : AWAY_STEP] : []),
    ...(expert ? [EXPERT_STEP] : []),
    SUPPORT_STEP,
  ];
  return <Guide steps={steps} done={{label: 'To the dashboard', href: '/'}} />;
}
