'use client';

import {type MarkState, SIGNS, stateWord} from '@/components/setup/StateMark';
import {StepSymbol} from '@/components/setup/StepSymbol';
import {line, LockIcon} from '@/components/icons';
import {tr} from '@/lib/i18n';
import {PORT_LISTEN_S, SETUP_WIFI_MINUTES, SETUP_WIFI_PRESSES} from '@/lib/openmower';
import {useId} from 'react';
import {anim, PAINT, Scene, SCREEN_LOOP, tap} from '../art';
import Guide, {type GuideStep} from '../Guide';

// the setup program of a mower with MowBite OS, step by step with a drawing of its screens for each

const DUR = SCREEN_LOOP;
const {card, text, dim, accent, onAccent, tile} = PAINT;
const OK = 'var(--success)';
const BAD = 'var(--error)';

// shown from one fraction of the loop to another
function Shown({from = 0, to = 1, children}: {from?: number; to?: number; children: React.ReactNode}) {
  if (from <= 0 && to >= 1) return <>{children}</>;
  const times = from <= 0 ? [0, to, to + 0.02, 1] : to >= 1 ? [0, from, from + 0.03, 1] : [0, from, from + 0.03, to, to + 0.02, 1];
  const values = from <= 0 ? [1, 1, 0, 0] : to >= 1 ? [0, 0, 1, 1] : [0, 0, 1, 1, 0, 0];
  return (
    <g opacity={from <= 0 ? 1 : 0}>
      {anim('opacity', DUR, times, values)}
      {children}
    </g>
  );
}

const MARK_FILL: Partial<Record<MarkState, string>> = {ok: OK, failed: BAD, skipped: 'var(--track)'};

// the round state mark of the setup (StateMark) at that point
function Mark({x, y, state, r = 10}: {x: number; y: number; state: MarkState; r?: number}) {
  const fill = MARK_FILL[state];
  const sign = SIGNS[state];
  const ring = state === 'open' ? 'var(--text-secondary)' : state === 'running' || state === 'waiting' ? 'var(--accent)' : null;
  return (
    <g transform={`translate(${x} ${y})`}>
      {fill && <circle r={r} fill={fill} />}
      {ring && (
        <circle r={r - 1} fill="none" stroke={ring} strokeOpacity={state === 'open' ? 0.6 : 1} strokeWidth={1.8} strokeDasharray={state === 'waiting' ? '3.4 2.4' : undefined}>
          {state === 'waiting' && <animateTransform attributeName="transform" type="rotate" from="0" to="360" dur="4s" repeatCount="indefinite" />}
        </circle>
      )}
      {state === 'running' && <circle r={r * 0.4} style={accent} />}
      {sign && (
        <g transform={`scale(${(r / 12) * 0.62}) translate(-12 -12)`} {...line} strokeWidth={2.5} style={{color: fill && state !== 'skipped' ? 'var(--accent-foreground)' : 'var(--text-secondary)'}}>
          {sign}
        </g>
      )}
    </g>
  );
}

// a button of the app, filled for the main one; tapped at that fraction of the loop
function Button({x, y, w, h = 28, size = 12, label, main, at}: {x: number; y: number; w: number; h?: number; size?: number; label: string; main?: boolean; at?: number}) {
  return (
    <>
      <rect x={x} y={y} width={w} height={h} rx={10} style={main ? accent : tile}>
        {at !== undefined && tap(at)}
      </rect>
      <text x={x + w / 2} y={y + h / 2 + size / 3} fontSize={size} fontWeight={600} textAnchor="middle" style={main ? onAccent : text}>
        {label}
      </text>
    </>
  );
}

// a tick box, ticked from that fraction of the loop on
function Tick({x, y, at}: {x: number; y: number; at: number}) {
  return (
    <>
      <rect x={x} y={y} width={14} height={14} rx={4} fill="var(--background)" stroke="var(--card-border)" />
      <Shown from={at}>
        <rect x={x} y={y} width={14} height={14} rx={4} style={accent} />
        <path d={`M${x + 3} ${y + 7} l3 3 l5 -6`} fill="none" stroke="var(--accent-foreground)" strokeWidth={1.8} strokeLinecap="round" />
      </Shown>
    </>
  );
}

// the drawing on top of a step: its symbol in a circle on a tile
function Figure({x, y, w, h, symbol}: {x: number; y: number; w: number; h: number; symbol: string}) {
  const r = Math.min(20, h / 2 - 4);
  return (
    <>
      <rect x={x} y={y} width={w} height={h} rx={10} style={tile} />
      <circle cx={x + w / 2} cy={y + h / 2} r={r} fill="var(--tint-accent)" />
      <g transform={`translate(${x + w / 2 - r * 0.6} ${y + h / 2 - r * 0.6})`} style={{color: 'var(--accent)'}}>
        <StepSymbol name={symbol} size={r * 1.2} />
      </g>
    </>
  );
}

// a part or step on its tile: the mark, the name and the word for its state, each state from one fraction on
function Row({x, y, w, name, states}: {x: number; y: number; w: number; name: string; states: {from: number; state: MarkState; word?: string; bad?: boolean}[]}) {
  return (
    <>
      <rect x={x} y={y} width={w} height={32} rx={10} style={tile} />
      <text x={x + 32} y={y + 14} fontSize={12} fontWeight={600} style={text}>
        {name}
      </text>
      {states.map((s, i) => (
        <Shown key={i} from={s.from} to={states[i + 1]?.from ?? 1}>
          <Mark x={x + 16} y={y + 16} state={s.state} />
          <text x={x + 32} y={y + 26} fontSize={10} style={s.bad ? {fill: BAD} : dim}>
            {s.word ?? stateWord(s.state)}
          </text>
        </Shown>
      ))}
    </>
  );
}

function OverviewArt() {
  // the next step passes: its stage gets a tick, the bar a segment, the next stage opens; Go on leads on
  const stage = (y: number, name: string, states: {from: number; state: MarkState; word?: string; faint?: boolean}[]) => (
    <>
      {states.map((s, i) => (
        <Shown key={i} from={s.from} to={states[i + 1]?.from ?? 1}>
          <Mark x={46} y={y} state={s.state} r={11} />
          <text x={66} y={y - 1} fontSize={12} fontWeight={600} style={s.faint ? dim : text}>
            {name}
          </text>
          <text x={66} y={y + 12} fontSize={10} style={dim}>
            {s.word ?? stateWord(s.state)}
          </text>
        </Shown>
      ))}
      <path d={`M279 ${y - 4} l4 4 l-4 4`} fill="none" strokeWidth={1.6} strokeLinecap="round" style={{stroke: 'var(--text-secondary)'}} />
    </>
  );
  const of = 6;
  const w = (252 - (of - 1) * 4) / of;
  return (
    <Scene label={tr('The setup')}>
      <rect x={20} y={10} width={280} height={182} rx={14} style={card} />
      {[2, 3].map((done) => (
        <Shown key={done} from={done === 3 ? 0.3 : 0} to={done === 2 ? 0.3 : 1}>
          <text x={34} y={34} fontSize={12.5} fontWeight={600} style={text}>
            {tr('{done} of {of} steps done', {done, of})}
          </text>
        </Shown>
      ))}
      {Array.from({length: of}, (_, i) => (
        <g key={i}>
          <rect x={34 + i * (w + 4)} y={42} width={w} height={5} rx={2.5} fill={i < 2 ? OK : 'var(--track)'} />
          {i === 2 && (
            <Shown from={0.3}>
              <rect x={34 + i * (w + 4)} y={42} width={w} height={5} rx={2.5} fill={OK} />
            </Shown>
          )}
        </g>
      ))}
      <Button x={34} y={56} w={252} h={28} label={tr('Continue: {step}', {step: tr('Wheel motor left')})} main at={0.8} />
      {stage(108, tr('Device'), [{from: 0, state: 'ok'}])}
      {stage(140, tr('Inputs'), [
        {from: 0, state: 'open', word: tr('{done} of {of} done', {done: 2, of: 3})},
        {from: 0.3, state: 'ok'},
      ])}
      {stage(172, tr('Driving'), [
        {from: 0, state: 'locked', faint: true},
        {from: 0.45, state: 'open', word: tr('{n} steps', {n: 3})},
      ])}
    </Scene>
  );
}

function StepArt() {
  // Start checks the parts one by one: the first passes, the second fails, Repeat passes it
  return (
    <Scene label={tr('A step')}>
      <rect x={20} y={8} width={280} height={186} rx={14} style={card} />
      <Figure x={30} y={18} w={260} h={48} symbol="wheels" />
      <text x={30} y={84} fontSize={13} fontWeight={600} style={text}>
        {tr('Check the parts')}
      </text>
      <Row
        x={30}
        y={92}
        w={260}
        name={tr('Wheel motor left')}
        states={[
          {from: 0, state: 'open'},
          {from: 0.12, state: 'running'},
          {from: 0.3, state: 'ok'},
        ]}
      />
      <Row
        x={30}
        y={128}
        w={260}
        name={tr('Wheel motor right')}
        states={[
          {from: 0, state: 'open'},
          {from: 0.3, state: 'running'},
          {from: 0.45, state: 'failed', bad: true},
          {from: 0.64, state: 'running'},
          {from: 0.78, state: 'ok'},
        ]}
      />
      <Shown to={0.12}>
        <Button x={30} y={166} w={260} h={24} label={tr('Start')} main at={0.06} />
      </Shown>
      <Shown from={0.5}>
        <Button x={30} y={166} w={260} h={24} label={tr('Repeat')} main at={0.6} />
      </Shown>
    </Scene>
  );
}

function LinesArt() {
  // the STOP button is pressed: its line lights up, the step asks to take it, a tap gives the line its role, the next waits
  const lines = ['IN1', 'IN2', 'IN3'];
  return (
    <Scene label={tr('Sensors on their lines')}>
      <rect x={20} y={8} width={280} height={186} rx={14} style={card} />
      <Row
        x={30}
        y={16}
        w={260}
        name={tr('STOP button')}
        states={[
          {from: 0, state: 'waiting'},
          {from: 0.72, state: 'ok'},
        ]}
      />
      {lines.map((l, i) => {
        const x = 30 + i * 88;
        return (
          <g key={l}>
            <rect x={x} y={54} width={84} height={32} rx={10} style={tile} />
            <circle cx={x + 12} cy={65} r={4.5} fill="var(--track)" />
            {i === 0 && (
              <Shown from={0.2} to={0.55}>
                <rect x={x} y={54} width={84} height={32} rx={10} fill="var(--tint-accent)" />
                <circle cx={x + 12} cy={65} r={7.5} fill="var(--tint-accent)" />
                <circle cx={x + 12} cy={65} r={4.5} style={accent} />
              </Shown>
            )}
            <text x={x + 22} y={69} fontSize={12} fontWeight={600} style={text}>
              {l}
            </text>
            <Shown to={i === 0 ? 0.72 : 1}>
              <text x={x + 8} y={80} fontSize={9.5} style={dim}>
                {tr('Watched only')}
              </text>
            </Shown>
            {i === 0 && (
              <Shown from={0.72}>
                <text x={x + 8} y={80} fontSize={9.5} style={dim}>
                  {tr('STOP button')}
                </text>
              </Shown>
            )}
          </g>
        );
      })}
      <Shown from={0.3} to={0.72}>
        <rect x={30} y={92} width={260} height={62} rx={10} fill="var(--tint-accent)" />
        <text x={42} y={110} fontSize={12} fontWeight={600} style={text}>
          {tr('Take this line?')}
        </text>
        <text x={42} y={124} fontSize={10} style={accent}>
          {tr('{part}: seen on line {line}', {part: tr('STOP button'), line: 'IN1'})}
        </text>
        <Button x={42} y={129} w={116} h={20} size={11} label={tr('Take it')} at={0.62} />
        <Button x={166} y={129} w={116} h={20} size={11} label={tr('Not this one')} />
      </Shown>
      <Shown from={0.74}>
        <Row x={30} y={92} w={260} name={tr('Lifting')} states={[{from: 0, state: 'waiting'}]} />
      </Shown>
    </Scene>
  );
}

function MoveArt() {
  // Start on a step that moves the mower brings up the sheet: tick both points, then start
  const clip = useId();
  return (
    <Scene label={tr('Before it moves')}>
      <defs>
        <clipPath id={clip}>
          <rect x={20} y={8} width={280} height={186} rx={14} />
        </clipPath>
      </defs>
      <rect x={20} y={8} width={280} height={186} rx={14} style={card} />
      <g clipPath={`url(#${clip})`}>
        <Figure x={30} y={18} w={260} h={50} symbol="wheels" />
        <text x={30} y={88} fontSize={13} fontWeight={600} style={text}>
          {tr('Wheel motor left')}
        </text>
        <text x={30} y={102} fontSize={11} style={dim}>
          {tr('The wheels turn')}
        </text>
        <Button x={30} y={112} w={260} h={26} label={tr('Start')} main at={0.05} />
        <rect x={20} y={8} width={280} height={186} fill="rgb(16 18 24)" opacity={0}>
          {anim('opacity', DUR, [0, 0.1, 0.16, 1], [0, 0, 0.45, 0.45])}
        </rect>
        <g transform="translate(0 130)">
          <animateTransform attributeName="transform" type="translate" dur={`${DUR}s`} repeatCount="indefinite" keyTimes="0;0.1;0.18;1" values="0 130;0 130;0 0;0 0" />
          <rect x={20} y={76} width={280} height={140} rx={16} fill="var(--background)" />
          <rect x={144} y={83} width={32} height={4} rx={2} fill="var(--track)" />
          <text x={34} y={106} fontSize={13} fontWeight={600} style={text}>
            {tr('The mower moves in a moment')}
          </text>
          {[tr('Rear propped up, wheels free'), tr('Hand at the STOP button')].map((label, i) => (
            <g key={i}>
              <Tick x={34} y={114 + i * 22} at={0.3 + i * 0.12} />
              <text x={56} y={125 + i * 22} fontSize={12} style={text}>
                {label}
              </text>
            </g>
          ))}
          <Button x={34} y={160} w={122} h={26} label={tr('Cancel')} />
          <g opacity={0.4}>
            {anim('opacity', DUR, [0, 0.44, 0.46, 1], [0.4, 0.4, 1, 1])}
            <Button x={164} y={160} w={122} h={26} label={tr('Start')} main at={0.68} />
          </g>
        </g>
      </g>
    </Scene>
  );
}

// a wheel of the mower seen from behind, its tread running and an arrow over it while it turns (between fractions of the loop)
const TIRE = {y: 84, h: 42, w: 16};
function Tire({x, turns}: {x: number; turns: [number, number][]}) {
  const clip = useId();
  const {y, h, w} = TIRE;
  const tread = (moving: boolean) => (
    <g clipPath={`url(#${clip})`}>
      <g>
        {moving && <animateTransform attributeName="transform" type="translate" dur="0.4s" repeatCount="indefinite" values="0 0;0 6" />}
        {Array.from({length: 9}, (_, i) => (
          <path key={i} d={`M${x + 2} ${y - 6 + i * 6} h${w - 4}`} stroke="var(--background)" strokeOpacity={0.45} strokeWidth={1.5} />
        ))}
      </g>
    </g>
  );
  return (
    <>
      <defs>
        <clipPath id={clip}>
          <rect x={x} y={y} width={w} height={h} rx={5} />
        </clipPath>
      </defs>
      <rect x={x} y={y} width={w} height={h} rx={5} fill="var(--foreground)" fillOpacity={0.75} />
      {tread(false)}
      {turns.map(([from, to], i) => (
        <Shown key={i} from={from} to={to}>
          <rect x={x} y={y} width={w} height={h} rx={5} fill="var(--accent)" />
          {tread(true)}
          <path d={`M${x - 1} ${y - 6} q${w / 2 + 1} -9 ${w + 2} 0`} fill="none" strokeWidth={1.6} strokeLinecap="round" style={{stroke: 'var(--accent)'}} />
          <path d={`M${x + w - 3} ${y - 9} l4 3 l-4 2`} fill="none" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" style={{stroke: 'var(--accent)'}} />
        </Shown>
      ))}
    </>
  );
}

function WheelsArt() {
  // the mower on a stand, seen from behind: both wheels turn, then only one, the step asks which with the time left: a tap on the right one, it passes
  const edge = {stroke: 'var(--text-secondary)'};
  return (
    <Scene label={tr('Wheels in the air')}>
      <rect x={20} y={8} width={280} height={186} rx={14} style={card} />
      <path d="M80 118 h28 l7 32 h-42 z" fill="var(--text-secondary)" fillOpacity={0.45} />
      <path d="M30 150 h128" strokeWidth={1.6} strokeLinecap="round" style={edge} />
      <rect x={52} y={110} width={84} height={10} rx={3} fill="var(--foreground)" fillOpacity={0.35} />
      <path d="M42 112 V90 Q42 68 94 64 Q146 68 146 90 V112 Z" fill="var(--track)" strokeWidth={1.4} style={edge} />
      <path d="M74 66 Q94 46 114 66" fill="none" strokeWidth={3.5} strokeLinecap="round" style={edge} />
      <rect x={84} y={72} width={20} height={7} rx={3} fill="var(--error)" />
      <rect x={42} y={102} width={104} height={10} rx={4} fill="var(--text-secondary)" fillOpacity={0.55} />
      <Tire x={26} turns={[[0, 0.15]]} />
      <Tire x={146} turns={[[0, 0.15], [0.15, 0.6]]} />
      <path d="M34 132 v12 M154 132 v12" strokeWidth={1.2} strokeDasharray="2 2.5" style={edge} />
      {['L', 'R'].map((side, i) => (
        <text key={side} x={34 + i * 120} y={166} fontSize={10} fontWeight={600} textAnchor="middle" style={dim}>
          {side}
        </text>
      ))}
      <Row
        x={166}
        y={18}
        w={126}
        name={tr('Forwards')}
        states={[
          {from: 0, state: 'waiting'},
          {from: 0.15, state: 'ok'},
        ]}
      />
      <Row
        x={166}
        y={56}
        w={126}
        name={tr('One wheel only')}
        states={[
          {from: 0, state: 'open'},
          {from: 0.15, state: 'waiting'},
          {from: 0.75, state: 'ok'},
        ]}
      />
      <Shown from={0.25} to={0.75}>
        <rect x={166} y={94} width={126} height={92} rx={10} fill="var(--tint-accent)" />
        <text x={176} y={111} fontSize={11} fontWeight={600} style={text}>
          {tr('Which wheel turns?')}
        </text>
        <circle cx={280} cy={107} r={6} fill="none" stroke="var(--track)" strokeWidth={2.5} />
        <circle cx={280} cy={107} r={6} fill="none" strokeWidth={2.5} strokeLinecap="round" pathLength={100} strokeDasharray="65 100" transform="rotate(-90 280 107)" stroke="var(--accent)" />
        <Button x={176} y={122} w={106} h={24} size={11} label={tr('Left wheel')} />
        <Button x={176} y={152} w={106} h={24} size={11} label={tr('Right wheel')} at={0.6} />
      </Shown>
    </Scene>
  );
}

// four parts of a step passing one after the other
function PartsArt({label, parts}: {label: string; parts: string[]}) {
  return (
    <Scene label={label}>
      <rect x={20} y={8} width={280} height={186} rx={14} style={card} />
      {parts.map((name, i) => (
        <Row
          key={i}
          x={30}
          y={16 + i * 44}
          w={260}
          name={name}
          states={[
            {from: 0, state: i ? 'open' : 'waiting'},
            ...(i ? [{from: 0.2 * i, state: 'waiting' as const}] : []),
            {from: 0.2 * (i + 1), state: 'ok'},
          ]}
        />
      ))}
    </Scene>
  );
}

// on the ground: straight on, a turn, STOP pressed while it drives back, the bumper
const GroundArt = () => <PartsArt label={tr('Driving on the ground')} parts={[tr('Straight on'), tr('Turn'), tr('Press STOP'), tr('Bumper')]} />;
// the blade: switched off and off without control by itself, then STOP and lifting while it turns
const BladeArt = () => <PartsArt label={tr('The blade')} parts={[tr('On and off'), tr('Off without controller'), tr('Press STOP'), tr('Lift')]} />;
// the measurement of firmware: the link, the inputs held, wheels and stops, then the release
const FirmwareArt = () => <PartsArt label={tr('Measure firmware')} parts={[tr('Link to the board'), tr('Holding of the inputs'), tr('Wheels and stops'), tr('Release the firmware')]} />;

// the lock on top of the setup, closed or open
function LockBar({open}: {open: boolean}) {
  const color = open ? 'var(--soft-good)' : 'var(--soft-warn)';
  return (
    <>
      <rect x={20} y={22} width={280} height={44} rx={12} fill={open ? 'var(--tint-good)' : 'var(--tint-warn)'} />
      <g transform="translate(32 35)" style={{color}}>
        <LockIcon open={open} size={18} />
      </g>
      <text x={58} y={open ? 48 : 41} fontSize={12} fontWeight={600} style={{fill: color}}>
        {open ? tr('Safety measured') : tr('Safety measurement missing')}
      </text>
      {!open && (
        <text x={58} y={56} fontSize={10} style={{fill: color}}>
          {tr('Drives only while you watch')}
        </text>
      )}
    </>
  );
}

function SafetyArt() {
  // a step skipped for now, then the release passes and the lock on top opens
  return (
    <Scene label={tr('Skipping and the safety measurement')}>
      <Shown to={0.62}>
        <LockBar open={false} />
      </Shown>
      <Shown from={0.62}>
        <LockBar open />
      </Shown>
      <rect x={20} y={76} width={280} height={100} rx={14} style={card} />
      <Row
        x={30}
        y={86}
        w={260}
        name={tr('Calibration drive')}
        states={[
          {from: 0, state: 'open'},
          {from: 0.18, state: 'skipped'},
        ]}
      />
      <Shown to={0.18}>
        <Button x={200} y={92} w={82} h={20} size={11} label={tr('Skip')} at={0.1} />
      </Shown>
      <Row
        x={30}
        y={130}
        w={260}
        name={tr('Release safety')}
        states={[
          {from: 0, state: 'open'},
          {from: 0.3, state: 'running'},
          {from: 0.56, state: 'ok'},
        ]}
      />
    </Scene>
  );
}

function ReleaseArt() {
  // the release sheet: what the mower records, the tick, Release, the restart, then the lock on top opens
  const valueTile = (x: number, name: string, value: string) => (
    <>
      <rect x={x} y={118} width={122} height={32} rx={8} style={tile} />
      <text x={x + 8} y={129} fontSize={9.5} style={dim}>
        {name}
      </text>
      <text x={x + 8} y={144} fontSize={12.5} fontWeight={700} style={text}>
        {value}
      </text>
    </>
  );
  return (
    <Scene label={tr('Releasing the safety')}>
      <Shown to={0.74}>
        <LockBar open={false} />
      </Shown>
      <Shown from={0.74}>
        <LockBar open />
      </Shown>
      <g transform="translate(0 130)">
        <animateTransform attributeName="transform" type="translate" dur={`${DUR}s`} repeatCount="indefinite" keyTimes="0;0.04;0.12;1" values="0 130;0 130;0 0;0 0" />
        <rect x={20} y={74} width={280} height={140} rx={16} fill="var(--background)" />
        <rect x={144} y={80} width={32} height={4} rx={2} fill="var(--track)" />
        <text x={34} y={100} fontSize={13} fontWeight={600} style={text}>
          {tr('Release safety')}
        </text>
        <text x={34} y={112} fontSize={10} style={dim}>
          {tr('The mower records:')}
        </text>
        {valueTile(34, tr('Date'), tr('Today'))}
        {valueTile(164, tr('Stop without controller'), '0.6 s')}
        <Tick x={34} y={154} at={0.22} />
        <text x={56} y={165} fontSize={10} style={text}>
          {tr('I saw every safety check myself')}
        </text>
        <Shown to={0.46}>
          <Button x={34} y={174} w={100} h={20} size={11} label={tr('Cancel')} />
          <g opacity={0.4}>
            {anim('opacity', DUR, [0, 0.24, 0.26, 1], [0.4, 0.4, 1, 1])}
            <Button x={142} y={174} w={144} h={20} size={11} label={tr('Release the mower')} main at={0.38} />
          </g>
        </Shown>
        <Shown from={0.46} to={0.74}>
          <Mark x={92} y={184} state="waiting" r={7} />
          <text x={104} y={188} fontSize={11} fontWeight={600} style={dim}>
            {tr('MowBite OS is restarting')}
          </text>
        </Shown>
        <Shown from={0.74}>
          <Mark x={132} y={184} state="ok" r={7} />
          <text x={144} y={188} fontSize={11} fontWeight={600} style={{fill: 'var(--soft-good)'}}>
            {tr('Passed')}
          </text>
        </Shown>
      </g>
    </Scene>
  );
}

function PortsArt() {
  // Listen on the free port, the note on DTR confirmed, then what came; the port the driver uses has no Listen
  return (
    <Scene label={tr('Serial ports')}>
      <rect x={20} y={8} width={280} height={186} rx={14} style={card} />
      <text x={34} y={30} fontSize={13} fontWeight={600} style={text}>
        {tr('Serial ports')}
      </text>
      <rect x={30} y={40} width={260} height={96} rx={10} style={tile} />
      <text x={42} y={60} fontSize={12} fontWeight={600} style={text}>
        /dev/ttyUSB0
      </text>
      <text x={278} y={60} fontSize={11} textAnchor="end" style={{fill: 'var(--soft-good)'}}>
        {tr('free')}
      </text>
      <text x={42} y={76} fontSize={10} style={dim}>
        USB Serial
      </text>
      <Shown to={0.2}>
        <Button x={42} y={88} w={80} h={26} label={tr('Listen in')} at={0.12} />
      </Shown>
      <Shown from={0.2} to={0.4}>
        <rect x={42} y={84} width={236} height={20} rx={6} fill="var(--tint-warn)" />
        <text x={50} y={98} fontSize={10} style={{fill: 'var(--soft-warn)'}}>
          {tr('Can restart a device on the port')}
        </text>
        <Button x={42} y={108} w={80} h={22} size={11} label={tr('Cancel')} />
        <Button x={130} y={108} w={80} h={22} size={11} label={tr('Listen in')} main at={0.34} />
      </Shown>
      <Shown from={0.4} to={0.62}>
        <text x={42} y={104} fontSize={11} style={dim}>
          {tr('Listening, up to {s} s…', {s: PORT_LISTEN_S})}
        </text>
      </Shown>
      <Shown from={0.62}>
        <text x={42} y={104} fontSize={11} fontWeight={600} style={text}>
          {[tr('GPS (NMEA)'), tr('{baud} baud', {baud: 115200}), tr('RTK fix')].join(', ')}
        </text>
      </Shown>
      <rect x={30} y={144} width={260} height={40} rx={10} style={tile} />
      <text x={42} y={168} fontSize={12} fontWeight={600} style={text}>
        /dev/ttyS3
      </text>
      <text x={278} y={168} fontSize={11} textAnchor="end" style={dim}>
        {tr('used by {holder}', {holder: 'gnss'})}
      </text>
    </Scene>
  );
}

function SwitchArt() {
  // from OpenMower: the updater's steps one after the other, then MowBite OS drives only while you watch
  const rows = [tr('Prepared'), tr('Downloaded'), tr('OpenMower stopped'), tr('MowBite OS started')];
  return (
    <Scene label={tr('From OpenMower')}>
      <rect x={20} y={8} width={280} height={164} rx={14} style={card} />
      {rows.map((name, i) => (
        <Row
          key={name}
          x={30}
          y={16 + i * 38}
          w={260}
          name={name}
          states={[
            {from: 0, state: i ? 'open' : 'running'},
            ...(i ? [{from: 0.1 + 0.18 * i, state: 'running' as const}] : []),
            {from: 0.1 + 0.18 * (i + 1), state: 'ok'},
          ]}
        />
      ))}
      <Shown from={0.84}>
        <text x={160} y={190} fontSize={11} fontWeight={600} textAnchor="middle" style={{fill: 'var(--soft-warn)'}}>
          {tr('Drives only while you watch')}
        </text>
      </Shown>
    </Scene>
  );
}

const STEPS: GuideStep[] = [
  {
    title: 'The setup',
    text: "Settings › Mower › Setup checks the mower step by step: its parts, its sensors and how it drives. The steps come in stages, a stage opens once the steps it needs are done. Go on takes you to the next step to do, the bar on top shows how far it got. The first step names the mower. A mower that doesn't know yet which one it is shows only this step: choose it from the list, then it starts again as that mower. After an installation the mower doesn't talk to its board yet: the next step turns the hardware on and restarts, nothing moves. Start the setup over, under the stages, takes every result back and closes the safety lock again. On a newly installed mower confirm its start first, on the dashboard: otherwise it goes back to the installer's USB mode. Settings › Mower › Wi-Fi changes the network it is in. Settings › Mower › SSH access lets root sign in from a computer in your home network, with a new password entered twice, the app doesn't keep it; the setup asks once, Skip leaves it off. After the trial a Tron opens its setup Wi-Fi for {minutes} minutes when On/OK is pressed {presses} times quickly on the mower, the dashboard says until when. When the app can't reach the mower, the dashboard shows what to do.",
    vars: {presses: SETUP_WIFI_PRESSES, minutes: SETUP_WIFI_MINUTES},
    Art: OverviewArt,
  },
  {
    title: 'A step',
    text: "Each step explains what to do and shows it in a drawing or on your mower's 3D model. Tap Start: the mower checks the parts and values listed, each gets a checkmark or a cross. If it's not passed, it says why and how to fix it, then tap Repeat. If a step asks a question while it runs, it comes up on top with the time left: one tap answers it. Once a step passes, the next one opens by itself; a passed step can be repeated at any time. You enter your correction service login right in setup, and you test docking there too. The dock, mowing area, and calibration drive each open their own page. Afterward, the app goes back to setup on its own.",
    Art: StepArt,
  },
  {
    title: 'Sensors on their lines',
    text: 'For the sensors, such as the STOP button or lifting, the step shows the lines of the board live. Trigger the sensor it waits for and let go: the step names the line it saw and asks whether to take it. After the last one MowBite OS starts again, the step waits for it. How long a sensor has to stay triggered is under Advanced once the step has passed.',
    Art: LinesArt,
  },
  {
    title: 'Before it moves',
    text: 'A step that turns the wheels or the blade asks first: check off what it lists, then start. Stay by the mower, Cancel stops the step, and so does the STOP button on the mower. While the emergency stop is on, the step waits. Keep the page open: if it closes or the phone locks, the mower stops the step. In the Android app, the screen stays on while it runs.',
    Art: MoveArt,
  },
  {
    title: 'Wheels in the air',
    text: "Prop up the rear of the mower and keep a hand on the STOP button. Keep the front wheels on the ground. Block them so they can't roll, and make sure the stand can't slip. The wheels turn forward, backward, both ways around and then only one: tap which one turns. It takes about 15 seconds. Further steps check that the wheels stop at the STOP button and, on some mowers, the bumpers and stay still without a command. The STOP button, lifting and bumper have to pass before any wheel turns.",
    Art: WheelsArt,
  },
  {
    title: 'The blade',
    text: "Take the blade disc off and keep a hand on the STOP button, the wheels stay still. At the first start MowBite OS releases the blade and restarts, then tap Start again. The motor starts several times and is stopped in several ways: by switching it off, when the timer expires and when the controller goes silent, then with the STOP button, by lifting the mower and, on some mowers, with the bumper. It must stop in time each time. After the first three stops, it starts again on its own. This is part of the test. If you stopped it yourself, it waits until you tap \"Go on\". Don't touch the motor until the step is finished.",
    Art: BladeArt,
  },
  {
    title: 'Driving on the ground',
    text: "Once every other safety check has passed, it drives on the lawn: with an exact position, on a lawn without obstacles, 3 m clear in front and behind, and you next to it at the STOP button. It drives about 2 m straight on and stops by itself, turns to the left and back, drives back until you press STOP and finally, slowly into a soft obstacle. Use something heavy and padded, and don't hold it. It drives slowly and without the borders of the map, like the remote control. If it doesn't stop in time, don't let it mow.",
    Art: GroundArt,
  },
  {
    title: 'Skipping and the safety measurement',
    text: "A step you can't do now can be skipped with a reason and done later. Until the safety is released, the mower drives only while you watch: the lock on top of the setup says so, and why. If a safety step fails, for instance a wheel turns the wrong way, the lock closes again until that step passes; if you repeat a passed safety step, the app says so first.",
    Art: SafetyArt,
  },
  {
    title: 'Releasing the safety',
    text: "The last safety step releases the mower. It needs every safety check passed, a skipped one doesn't count: the step names the ones missing, tap one to go there; Start stays off until then. Before the release it shows what the mower records, the date and how quickly it stops without control. Confirm that you saw every check yourself and tap Release the mower: MowBite OS restarts once, then the lock opens. If a safety step fails later, release again once it has passed.",
    Art: ReleaseArt,
  },
  {
    title: 'Measuring new firmware',
    text: "A Tron doesn't drive if MowBite OS doesn't know the firmware of its boards yet. The stage Measure firmware checks it on your mower: rear propped up, wheels free, blade disc off and a hand on STOP. A run is every step of the stage in order: the link to the board, STOP, lifting and bumper, how the board holds them, the wheels, the stops and the blade. The first start releases the blade and restarts MowBite OS, then tap Start again. A handling mistake doesn't count against the firmware; if a run fails for real, two have to pass in a row. The last step releases exactly this firmware on exactly this mower and restarts MowBite OS, it drives by itself only after the safety measurement. Then the stage goes away and the overview of the setup shows the firmware as released. For firmware MowBite OS knows already the last step is called Finish the check: it checks the run and releases nothing. Firmware older than every known one is not measured: update it through the manufacturer first. Share the result (at the last step, after the release in the overview) saves the measurement as a file to send to the project, for example on Discord or GitHub; the app uploads nothing. Starting the setup over or choosing another mower takes the release back.",
    Art: FirmwareArt,
  },
  {
    title: 'Serial ports',
    text: 'Serial ports, under the stages, lists the ports of the mower: what is plugged in, and which driver or program uses a port. Listen in on a free port tells what comes there, for example a GPS with its rate and fix, an IMU or corrections. It only reads and never sends, but opening a port can switch its DTR line and restart a device on it, so the app asks first. It works while the mower stands idle and no step runs.',
    Art: PortsArt,
  },
  {
    title: 'From OpenMower',
    text: "Where the MowBite Updater offers it, a mower with OpenMower switches to MowBite OS: Settings › Software and data › Updates, the \"MowBite OS\" row. Make a full image of the eMMC by hand before the first switch. There, first choose the mower model under \"Choose the mower\", only the ones that fit it are listed; one with a warning only once its box is checked. With the mower idle in the dock tap Switch to MowBite OS and confirm: the updater backs up OpenMower's map and mower_params.yaml, downloads MowBite OS, stops OpenMower and starts MowBite OS, which takes the map. If it doesn't run as it should, OpenMower comes back by itself. Then the mower drives only by remote control until this setup is done. \"Back to OpenMower\", in the same place, brings the map along, what OpenMower can't take is lost and the result says so.",
    Art: SwitchArt,
  },
];

export default function SetupGuidePage() {
  return <Guide steps={STEPS} done={{label: 'To the setup', href: '/setup'}} />;
}
