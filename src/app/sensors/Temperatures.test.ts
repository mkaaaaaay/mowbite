import type {SensorInfo} from '@/hooks/useMowerSensors';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it} from 'vitest';
import Temperatures, {type Temperature} from './Temperatures';

const info = (max: number, crit?: number) =>
  ({sensor_id: 't', value_type: 'DOUBLE', value_description: 'TEMPERATURE', max_value: max, has_critical_high: crit !== undefined, upper_critical_value: crit ?? 0}) as SensorInfo;
const samples = [0, 1, 2].map((i) => ({t: i * 300000, v: 20 + i}));
const row = (t: Partial<Temperature>) =>
  renderToStaticMarkup(createElement(Temperatures, {temps: [{key: 'motor', label: 'Mow motor', info: info(70, 80), out: false, ...t}]}));
const summary = (html: string) => html.match(/<summary>(.*?)<\/summary>/)![1];

describe('Temperatures', () => {
  it('has the name, the line, the value and the bar in a row, the scale under it, the large history only once open', () => {
    const html = row({value: 46, samples});
    expect(summary(html)).toMatch(/Mow motor.*<polyline.*46\.0.°C/);
    // green up to 46 of 90, the marks at both limits
    expect(summary(html)).toMatch(/width:51\.1+%.*#43a047.*#fbc02d.*#e53935/);
    expect(summary(html)).not.toContain('30°');
    expect(html.split('</summary>')[1]).toContain('30°');
    expect(html.split('</summary>')[1]).not.toContain('<polyline');
  });

  it('is red past the limit', () => {
    expect(row({value: 85, out: true})).toMatch(/<strong class="[^"]*out/);
    expect(row({value: 85, out: true})).toContain('background:#e53935');
    expect(row({value: 46})).not.toMatch(/<strong class="[^"]*out/);
  });

  it('has a row without a value and without a history too', () => {
    expect(summary(row({}))).toMatch(/Mow motor.*–/);
    expect(summary(row({}))).not.toMatch(/polyline|Collecting|width/);
  });
});
