import {isValidElement, type ReactElement, type ReactNode} from 'react';
import {beforeEach, expect, it, vi} from 'vitest';
import {newPage, rendered} from '@/test/hooks';

const settings = {obstacle_margin: {value: 0.1, default: 0.1, stored: false, type: 'number', settable: true}};
vi.mock('react', async (orig) => ({
  ...(await orig<typeof import('react')>()),
  ...(await import('@/test/hooks')).react,
  useSyncExternalStore: (_: unknown, now: () => unknown) => now(),
}));
vi.mock('next/navigation', () => ({useRouter: () => ({})}));
vi.mock('@/lib/mowerBody', async (orig) => ({...(await orig<typeof import('@/lib/mowerBody')>()), usePlannerSettings: () => ({settings})}));
vi.mock('@/lib/mowerOs', async (orig) => ({...(await orig<typeof import('@/lib/mowerOs')>()), usePlatform: () => 'om'}));

const {PlannerSimple} = await import('./PlannerSimple');

type Field = ReactElement<{value: string; onChange: (e: unknown) => void; onBlur: () => void; 'aria-invalid': boolean}>;
const inputs = (node: ReactNode): Field[] => {
  if (Array.isArray(node)) return node.flatMap(inputs);
  if (!isValidElement<{children?: ReactNode}>(node)) return [];
  return [...(node.type === 'input' ? [node as Field] : []), ...inputs(node.props.children)];
};
// the only field, the safety distance to obstacles
const field = (id?: string) => inputs(rendered(PlannerSimple, {area: id === undefined ? undefined : {id, own: {}, set: () => {}}}))[0].props;

beforeEach(newPage);

it('says why it turned down a value typed in only at the area it was typed for', () => {
  field('a').onChange({target: {value: 'x'}});
  field('a').onBlur();
  expect([field('a'), field('b'), field()].map((f) => f['aria-invalid'])).toEqual([true, false, false]);
  field('a').onChange({target: {value: '5'}});
  field('a').onBlur();
  expect(field('a')['aria-invalid']).toBe(false);
});
