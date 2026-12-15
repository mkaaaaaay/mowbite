import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it, vi} from 'vitest';

const planner = vi.hoisted(() => ({answer: {} as unknown}));
vi.mock('@/lib/plannerProgress', async (real) => ({...(await real<typeof import('@/lib/plannerProgress')>()), askPlan: async () => planner.answer}));
vi.mock('@/lib/rpc', async (real) => ({...(await real<typeof import('@/lib/rpc')>()), rpcMethods: async () => new Set(['planner.plan'])}));

const {PlanChecks} = await import('./BodyCheck');
const {checkBody} = await import('@/lib/mowerBody');

describe('the body check', () => {
  it("doesn't say the body fits when the planner sent no result for the plan", () => {
    const html = renderToStaticMarkup(createElement(PlanChecks, {checks: undefined, on: true}));
    expect(html).not.toContain('The body fits everywhere');
    expect(html).toContain('Not checked');
  });

  it('a planner answer without a report is no check', async () => {
    planner.answer = {};
    expect((await checkBody({} as never))?.checked).toBe(false);
    planner.answer = {report: {body_out: []}};
    expect((await checkBody({} as never))?.checked).toBe(true);
  });
});
