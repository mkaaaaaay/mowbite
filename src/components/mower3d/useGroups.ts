import {cutHeight, useMowerParams} from '@/hooks/useMowerParams';
import {sensorSilent, useMowerSensors} from '@/hooks/useMowerSensors';
import {signalQuality, type Cellular} from '@/lib/cellular';
import {CORRECTION_AGE, NTRIP, textValue} from '@/lib/correctionSensors';
import {mainOf} from '@/lib/factRows';
import {fmt, tr} from '@/lib/i18n';
import {useBladeHeight} from '@/lib/mowerOs';
import {hoursText, PARTS, type PartHours} from '@/lib/stats';
import {GPS_QUALITY_LABEL} from '@/lib/status';
import type {Vec3} from '@/lib/mower3d/matrix';
import type {Live} from '@/lib/mower3d/motion';
import {FINE, HOT} from '@/lib/mower3d/motion';
import type {Mower3d} from '@/lib/mower3d/mower';
import {placeOf, TEMP_SENSOR} from '@/lib/mower3d/places';
import type {Known} from './useLive';
import type {Blade} from './useRpm';
import type {WheelSpeeds} from './useWheelSpeeds';

// a value at its part
export interface Mark {
  key: string;
  at: Vec3;
  label: string;
  value: string;
  // plainer under it
  lines?: string[];
  warn?: boolean;
}
export interface Group {
  key: 'drive' | 'gps' | 'battery' | 'blade' | 'temps' | 'system';
  label: string;
  marks: Mark[];
}

type Said = string | false | undefined;
const lines = (...all: Said[]) => all.filter((l) => !!l) as string[];
const line = (...parts: Said[]) => lines(...parts).join(' · ');

export const cellText = (c: Cellular | null) => {
  const quality = signalQuality(c?.signal);
  return quality ? tr(quality) : undefined;
};

// what the 3D view can show at the mower's parts, a group without a single value left out
export function useGroups(mower: Mower3d, {battery, gps: quality, facts, temps}: Known, {rpm, fact: turning}: Blade, cell: string | undefined, wheels: WheelSpeeds): Group[] {
  const {place} = mower;
  const {infos, values} = useMowerSensors();
  const params = useMowerParams();
  const height = useBladeHeight();
  const has = (id: string) => infos.some((i) => i.sensor_id === id) && values[id] !== undefined && !sensorSilent(id);
  const num = (id: string, digits: number, unit: string) => has(id) && `${fmt(Number(values[id]), digits)}\u00a0${unit}`;
  const fact = (key: string) => facts.find((f) => f.key === key);
  const temp = (key: string) => temps.find((t) => t.key === key);
  const gps = fact('gps');
  const wifi = fact('wifi');
  const [motor, cells] = [temp(TEMP_SENSOR.blade), temp(TEMP_SENSOR.battery)];
  const known = rpm !== undefined;
  const cut = height && cutHeight(params, height);
  const elsewhere = temps.filter((t) => !placeOf(mower, t.key)).map((t) => `${t.label} ${t.value}`);
  const load = num('sys_cpu', 0, '%');
  const wheel = (key: 'left' | 'right', label: string) => (wheels[key] === null ? [] : [{key, at: place[key], label, value: `${fmt(wheels[key], 2)} m/s`}]);
  const groups: Group[] = [
    {
      key: 'drive',
      label: tr('Driving'),
      marks: [...wheel('left', tr('Left wheel')), ...wheel('right', tr('Right wheel'))],
    },
    {
      key: 'gps',
      label: 'GPS',
      marks: gps
        ? [
            {
              key: 'gps',
              at: place.antenna,
              label: tr('GPS accuracy'),
              value: mainOf(gps.value),
              warn: gps.warn,
              lines: lines(
                line(quality !== 'none' && tr(GPS_QUALITY_LABEL[quality]), has(NTRIP) && `NTRIP ${textValue(values[NTRIP])}`),
                has(CORRECTION_AGE) && `${tr('Corrections')} ${num(CORRECTION_AGE, 1, 's')}`,
              ),
            },
          ]
        : [],
    },
    {
      key: 'battery',
      label: tr('Battery'),
      marks: [
        {
          key: 'battery',
          at: place.battery,
          label: tr('Battery'),
          value: `${battery}\u202f%`,
          warn: cells?.warn,
          lines: lines(line(fact('battery')?.value, fact('charging')?.value), cells?.value),
        },
      ],
    },
    {
      key: 'blade',
      label: tr('Mow motor'),
      marks: [
        ...(known || motor
          ? [
              {
                key: 'motor',
                at: place.blade,
                label: tr('Mow motor'),
                value: known ? (turning?.value ?? tr('Off')) : motor!.value,
                warn: motor?.warn || turning?.warn,
                lines: known ? lines(line(num('om_mow_motor_current', 1, 'A'), motor?.value)) : [],
              },
            ]
          : []),
        ...(cut ? [{key: 'height', at: place.deck, label: tr('Cutting height'), value: `${cut} mm`}] : []),
      ],
    },
    {
      key: 'temps',
      label: tr('Temperatures'),
      marks: temps.flatMap((t) => {
        const at = placeOf(mower, t.key);
        return at ? [{key: t.key, at, label: t.label, value: t.value, warn: t.warn}] : [];
      }),
    },
    {
      key: 'system',
      label: tr('System'),
      marks:
        wifi || cell || load || elsewhere.length
          ? [
              {
                key: 'system',
                at: place.head,
                label: wifi ? wifi.label : tr('System'),
                value: wifi ? mainOf(wifi.value) : '',
                warn: wifi?.warn,
                lines: lines(cell && `${tr('Mobile data')} ${cell}`, load && `${tr('CPU Usage')} ${load}`, ...elsewhere),
              },
            ]
          : [],
    },
  ];
  return groups.filter((g) => g.marks.length);
}

// seen from below: how long the blades and since the cleaning
export const partMarks = (mower: Mower3d, parts: PartHours[]): Mark[] =>
  parts.flatMap((p) => {
    const at = placeOf(mower, p.key);
    return at ? [{key: p.key, at, label: tr(PARTS[p.key].label), value: hoursText(p), warn: p.due, lines: lines(p.due && tr('due'))}] : [];
  });

// the parts inside to see with a group open, null for the closed body
export function tintsFor(group: Group['key'] | null, temps: Known['temps']): Live['tints'] {
  if (group !== 'temps' && group !== 'blade' && group !== 'battery') return null;
  const tints: NonNullable<Live['tints']> = {};
  for (const part of ['blade', 'battery', 'left', 'right'] as const) {
    const t = temps.find((x) => x.key === TEMP_SENSOR[part]);
    if (t && (group === 'temps' || t.warn)) tints[part] = t.warn ? HOT : FINE;
  }
  return tints;
}
