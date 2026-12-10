/**
 * Assignment planner — PURE logic (no database), so it can be unit tested.
 *
 * Goal: every pending case has exactly ONE owner, and cases that touch the same
 * customer always have the SAME owner, so two reviewers never work on overlapping
 * records and nobody opens a case that someone else is already deciding.
 *
 * A "case" here is { id, a, b, assignedTo } where a and b are customer ids and
 * assignedTo is a reviewer id (string) or null.
 */

const sid = (x) => (x === null || x === undefined ? null : String(x));

/**
 * Group cases into connected components: cases sharing any customer (directly or through
 * a chain A-B, B-C) end up in the same component.
 * @returns {Array<{ caseIds: string[], cases: object[] }>}
 */
export function buildComponents(cases) {
  const parent = new Map();
  const find = (x) => {
    if (!parent.has(x)) parent.set(x, x);
    let root = x;
    while (parent.get(root) !== root) root = parent.get(root);
    // path compression
    let cur = x;
    while (parent.get(cur) !== root) {
      const next = parent.get(cur);
      parent.set(cur, root);
      cur = next;
    }
    return root;
  };
  const union = (x, y) => {
    const rx = find(x);
    const ry = find(y);
    if (rx !== ry) parent.set(ry, rx);
  };

  for (const c of cases) union(sid(c.a), sid(c.b));

  const comps = new Map();
  for (const c of cases) {
    const root = find(sid(c.a));
    if (!comps.has(root)) comps.set(root, []);
    comps.get(root).push(c);
  }
  return [...comps.values()].map((list) => ({
    caseIds: list.map((c) => sid(c.id)),
    cases: list,
  }));
}

/**
 * Decide who gets each UNASSIGNED case.
 *
 * Rules
 *  1. A component that already has an owner (an eligible reviewer owns one of its cases)
 *     keeps that owner: new related cases go to the reviewer who already has the customer.
 *  2. Otherwise the whole component goes to the least-loaded eligible reviewer.
 *     Biggest components are placed first so the split stays even.
 *
 * @param {object} p
 * @param {Array}  p.cases      all OPEN pending cases (assigned and unassigned)
 * @param {string[]} p.reviewers ids of eligible reviewers
 * @returns {{ plan: Map<string,string>, loads: Record<string,number> }} plan: caseId -> reviewerId
 */
export function planAssignment({ cases, reviewers }) {
  const eligible = new Set(reviewers.map(sid));
  const loads = Object.fromEntries([...eligible].map((r) => [r, 0]));
  for (const c of cases) {
    const owner = sid(c.assignedTo);
    if (owner && eligible.has(owner)) loads[owner] += 1;
  }

  const plan = new Map();
  if (eligible.size === 0) return { plan, loads };

  const ownerless = [];
  for (const comp of buildComponents(cases)) {
    const unassigned = comp.cases.filter((c) => !sid(c.assignedTo) || !eligible.has(sid(c.assignedTo)));
    if (unassigned.length === 0) continue;

    // Rule 1: an eligible owner already exists in this component.
    const counts = {};
    for (const c of comp.cases) {
      const o = sid(c.assignedTo);
      if (o && eligible.has(o)) counts[o] = (counts[o] || 0) + 1;
    }
    const owners = Object.keys(counts);
    if (owners.length > 0) {
      owners.sort((x, y) => counts[y] - counts[x] || loads[x] - loads[y] || (x < y ? -1 : 1));
      const owner = owners[0];
      for (const c of unassigned) plan.set(sid(c.id), owner);
      loads[owner] += unassigned.length;
    } else {
      ownerless.push(unassigned);
    }
  }

  // Rule 2: biggest first, each to the currently least-loaded reviewer.
  ownerless.sort((x, y) => y.length - x.length || (sid(x[0].id) < sid(y[0].id) ? -1 : 1));
  const order = [...eligible].sort();
  for (const group of ownerless) {
    let best = order[0];
    for (const r of order) if (loads[r] < loads[best]) best = r;
    for (const c of group) plan.set(sid(c.id), best);
    loads[best] += group.length;
  }

  return { plan, loads };
}

/**
 * Balance workload by moving WHOLE components from the busiest reviewer to the lightest.
 * Related cases are never split. Stops when no move improves the balance.
 * @returns {{ moves: Array<{ caseIds: string[], from: string, to: string }>, loads: Record<string,number> }}
 */
export function planRebalance({ cases, reviewers }) {
  const eligible = reviewers.map(sid).sort();
  const loads = Object.fromEntries(eligible.map((r) => [r, 0]));
  const byOwner = Object.fromEntries(eligible.map((r) => [r, []]));

  for (const comp of buildComponents(cases.filter((c) => sid(c.assignedTo)))) {
    const counts = {};
    for (const c of comp.cases) counts[sid(c.assignedTo)] = (counts[sid(c.assignedTo)] || 0) + 1;
    const owner = Object.keys(counts).sort((x, y) => counts[y] - counts[x])[0];
    if (!(owner in loads)) continue; // owned by someone not in the pool: leave alone
    byOwner[owner].push({ caseIds: comp.caseIds, size: comp.caseIds.length });
    loads[owner] += comp.caseIds.length;
  }

  const moves = [];
  for (let guard = 0; guard < 10000; guard++) {
    const heavy = eligible.reduce((a, b) => (loads[b] > loads[a] ? b : a));
    const light = eligible.reduce((a, b) => (loads[b] < loads[a] ? b : a));
    const gap = loads[heavy] - loads[light];
    if (gap <= 1) break;
    // largest component that strictly improves balance (size < gap)
    const candidates = byOwner[heavy].filter((c) => c.size < gap).sort((x, y) => y.size - x.size);
    if (candidates.length === 0) break;
    const chosen = candidates[0];
    byOwner[heavy] = byOwner[heavy].filter((c) => c !== chosen);
    byOwner[light].push(chosen);
    loads[heavy] -= chosen.size;
    loads[light] += chosen.size;
    moves.push({ caseIds: chosen.caseIds, from: heavy, to: light });
  }
  return { moves, loads };
}

/**
 * All case ids connected to the requested ones (so a manual reassignment moves the whole
 * related set together instead of splitting it between two reviewers).
 */
export function expandToComponents(cases, requestedIds) {
  const want = new Set(requestedIds.map(sid));
  const out = new Set();
  for (const comp of buildComponents(cases)) {
    if (comp.caseIds.some((id) => want.has(id))) comp.caseIds.forEach((id) => out.add(id));
  }
  return [...out];
}

/** Pick the escalation owner: least loaded in the pool, never the escalating user. */
export function pickLeastLoaded(poolIds, loads, excludeId = null) {
  const candidates = poolIds.map(sid).filter((id) => id !== sid(excludeId)).sort();
  if (candidates.length === 0) return null;
  return candidates.reduce((a, b) => ((loads[b] || 0) < (loads[a] || 0) ? b : a));
}

/**
 * Choose up to `count` UNASSIGNED cases for one reviewer, highest similarity first.
 * Related cases (sharing a customer, directly or through a chain) are taken together or not
 * at all. A related set that already belongs to a DIFFERENT reviewer is skipped, because
 * giving part of it to this reviewer would split it.
 *
 * @param {object} p
 * @param {Array}  p.cases      all OPEN pending cases: { id, a, b, assignedTo, score }
 * @param {string} p.toUserId   the reviewer receiving the cases
 * @param {number} p.count      how many cases to hand over
 * @returns {{ caseIds: string[] }}
 */
export function selectCasesForCount({ cases, toUserId, count }) {
  const target = sid(toUserId);
  const limit = Math.max(0, Math.floor(Number(count) || 0));
  const caseIds = [];
  if (limit === 0) return { caseIds };

  const groups = [];
  for (const comp of buildComponents(cases)) {
    const owners = new Set(comp.cases.map((c) => sid(c.assignedTo)).filter(Boolean));
    if ([...owners].some((o) => o !== target)) continue; // belongs to someone else
    const free = comp.cases.filter((c) => !sid(c.assignedTo));
    if (free.length === 0) continue;
    groups.push({ free, top: Math.max(...free.map((c) => c.score || 0)) });
  }
  groups.sort((x, y) => y.top - x.top || (sid(x.free[0].id) < sid(y.free[0].id) ? -1 : 1));

  for (const g of groups) {
    if (caseIds.length + g.free.length <= limit) g.free.forEach((c) => caseIds.push(sid(c.id)));
    if (caseIds.length >= limit) break;
  }
  return { caseIds };
}
