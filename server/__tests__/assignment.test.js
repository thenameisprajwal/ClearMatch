import { planAssignment, planRebalance, buildComponents, expandToComponents, pickLeastLoaded, selectCasesForCount } from '../services/assignmentPlanner.js';

const c = (id, a, b, assignedTo = null) => ({ id, a, b, assignedTo });
const ownersOf = (plan, ids) => new Set(ids.map((i) => plan.get(i)));

describe('assignment planner', () => {
  it('splits independent cases evenly between two reviewers', () => {
    const cases = [c('1', 'A', 'B'), c('2', 'C', 'D'), c('3', 'E', 'F'), c('4', 'G', 'H')];
    const { plan, loads } = planAssignment({ cases, reviewers: ['r1', 'r2'] });
    expect(plan.size).toBe(4);
    expect(loads.r1).toBe(2);
    expect(loads.r2).toBe(2);
  });

  it('gives every case exactly one owner (no case is assigned twice)', () => {
    const cases = Array.from({ length: 25 }, (_, i) => c(String(i), `a${i}`, `b${i}`));
    const { plan } = planAssignment({ cases, reviewers: ['r1', 'r2', 'r3'] });
    expect(plan.size).toBe(25);
    const sum = ['r1', 'r2', 'r3'].reduce((n, r) => n + [...plan.values()].filter((v) => v === r).length, 0);
    expect(sum).toBe(25);
  });

  it('keeps chained cases (A-B, B-C) with ONE reviewer', () => {
    const cases = [c('1', 'A', 'B'), c('2', 'B', 'C'), c('3', 'X', 'Y')];
    const { plan } = planAssignment({ cases, reviewers: ['r1', 'r2'] });
    expect(ownersOf(plan, ['1', '2']).size).toBe(1);
    expect(plan.get('3') === plan.get('1')).toBe(false);
  });

  it('sends a new case touching an already-owned customer to the SAME reviewer', () => {
    const cases = [c('1', 'A', 'B', 'r2'), c('2', 'B', 'Z')];
    const { plan } = planAssignment({ cases, reviewers: ['r1', 'r2'] });
    expect(plan.get('2')).toBe('r2');
  });

  it('new unrelated cases go to the least-loaded reviewer', () => {
    const cases = [c('1', 'A', 'B', 'r1'), c('2', 'C', 'D', 'r1'), c('3', 'E', 'F', 'r1'), c('4', 'P', 'Q')];
    const { plan } = planAssignment({ cases, reviewers: ['r1', 'r2'] });
    expect(plan.get('4')).toBe('r2');
  });

  it('does not touch cases that already have an owner', () => {
    const cases = [c('1', 'A', 'B', 'r1'), c('2', 'C', 'D')];
    const { plan } = planAssignment({ cases, reviewers: ['r1', 'r2'] });
    expect(plan.has('1')).toBe(false);
  });

  it('treats a case owned by an inactive reviewer as unassigned', () => {
    const cases = [c('1', 'A', 'B', 'gone')];
    const { plan } = planAssignment({ cases, reviewers: ['r1'] });
    expect(plan.get('1')).toBe('r1');
  });

  it('assigns nothing when there is no eligible reviewer', () => {
    const { plan } = planAssignment({ cases: [c('1', 'A', 'B')], reviewers: [] });
    expect(plan.size).toBe(0);
  });

  it('is deterministic', () => {
    const cases = [c('1', 'A', 'B'), c('2', 'C', 'D'), c('3', 'E', 'F')];
    const a = [...planAssignment({ cases, reviewers: ['r1', 'r2'] }).plan.entries()];
    const b = [...planAssignment({ cases, reviewers: ['r2', 'r1'] }).plan.entries()];
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});

describe('rebalance', () => {
  it('moves whole components from the busiest to the lightest reviewer', () => {
    const cases = ['1', '2', '3', '4', '5', '6'].map((id, i) => c(id, `a${i}`, `b${i}`, 'r1'));
    const { moves, loads } = planRebalance({ cases, reviewers: ['r1', 'r2'] });
    expect(moves.length).toBeGreaterThan(0);
    expect(loads.r1).toBe(3);
    expect(loads.r2).toBe(3);
  });

  it('never splits a related set when rebalancing', () => {
    const cases = [c('1', 'A', 'B', 'r1'), c('2', 'B', 'C', 'r1'), c('3', 'C', 'D', 'r1'), c('4', 'X', 'Y', 'r1')];
    const { moves } = planRebalance({ cases, reviewers: ['r1', 'r2'] });
    for (const m of moves) {
      const has = (id) => m.caseIds.includes(id);
      expect(has('1') === has('2') && has('2') === has('3')).toBe(true);
    }
  });

  it('does nothing when already balanced', () => {
    const cases = [c('1', 'A', 'B', 'r1'), c('2', 'C', 'D', 'r2')];
    expect(planRebalance({ cases, reviewers: ['r1', 'r2'] }).moves.length).toBe(0);
  });
});

describe('helpers', () => {
  it('buildComponents joins chains', () => {
    expect(buildComponents([c('1', 'A', 'B'), c('2', 'B', 'C'), c('3', 'X', 'Y')]).length).toBe(2);
  });

  it('expandToComponents returns the full related set for a manual reassignment', () => {
    const ids = expandToComponents([c('1', 'A', 'B'), c('2', 'B', 'C'), c('3', 'X', 'Y')], ['1']).sort();
    expect(ids.join(',')).toBe('1,2');
  });

  it('escalation pick never returns the escalating user', () => {
    expect(pickLeastLoaded(['s1', 's2'], { s1: 0, s2: 5 }, 's1')).toBe('s2');
    expect(pickLeastLoaded(['s1'], {}, 's1')).toBe(null);
  });
});

describe('assign a chosen number to one reviewer', () => {
  const c = (id, a, b, score, assignedTo = null) => ({ id, a, b, score, assignedTo });

  it('takes exactly N independent cases, highest similarity first', () => {
    const cases = [c('1', 'a1', 'b1', 0.5), c('2', 'a2', 'b2', 0.9), c('3', 'a3', 'b3', 0.7), c('4', 'a4', 'b4', 0.6)];
    const { caseIds } = selectCasesForCount({ cases, toUserId: 'r1', count: 2 });
    expect(caseIds.sort()).toEqual(['2', '3']);
  });

  it('never splits a related set: a set that does not fit is skipped', () => {
    const cases = [c('1', 'A', 'B', 0.95), c('2', 'B', 'C', 0.9), c('3', 'X', 'Y', 0.6)];
    const { caseIds } = selectCasesForCount({ cases, toUserId: 'r1', count: 1 });
    expect(caseIds).toEqual(['3']);
  });

  it('skips related sets already owned by a different reviewer', () => {
    const cases = [c('1', 'A', 'B', 0.9, 'r2'), c('2', 'B', 'C', 0.9), c('3', 'X', 'Y', 0.5)];
    const { caseIds } = selectCasesForCount({ cases, toUserId: 'r1', count: 5 });
    expect(caseIds).toEqual(['3']);
  });

  it('returns nothing for a count of zero', () => {
    expect(selectCasesForCount({ cases: [c('1', 'a', 'b', 0.9)], toUserId: 'r1', count: 0 }).caseIds).toEqual([]);
  });
});
