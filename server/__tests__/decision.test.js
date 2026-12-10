import { scoreCandidate } from '../services/scoring.js';
import { decide } from '../services/decisionEngine.js';
import { generateBlockingKeys } from '../services/blocking.js';
import { getConfig } from '../config/pipelineConfig.js';

const config = getConfig();

// Build a minimal Customer-like object (what the pipeline stores after normalization)
const cust = ({ name, dob, phone, email, pincode, city, ucic, verified } = {}) => {
  const parts = name ? name.trim().split(/\s+/) : [];
  return {
    ucic: ucic || null,
    ucicVerification: { isVerified: !!verified },
    normalized: {
      fullName: name || null,
      firstName: parts[0] || null,
      lastName: parts.length > 1 ? parts[parts.length - 1] : null,
      dob: dob || null,
      phone: phone || null,
      email: email || null,
      addressLine: null,
      city: city || null,
      state: null,
      pincode: pincode || null,
    },
  };
};

const run = (a, b) => {
  const s = scoreCandidate(a, b, config);
  return { s, d: decide(s, config) };
};

describe('decision engine', () => {
  it('auto-links: same verified UCIC, minor spelling difference', () => {
    const { d } = run(
      cust({ name: 'Rahul Sharma', ucic: 'UC1', verified: true }),
      cust({ name: 'Rahul Sharmaa', ucic: 'UC1', verified: true })
    );
    expect(d.status).toBe('auto_linked');
  });

  it('does NOT auto-link: verified UCIC match but completely different name', () => {
    const { d } = run(
      cust({ name: 'Rahul Sharma', ucic: 'UC1', verified: true }),
      cust({ name: 'Priya Rao', ucic: 'UC1', verified: true })
    );
    expect(d.status).toBe('pending_review');
  });

  it('blocks: different verified UCICs, everything else identical', () => {
    const base = { name: 'Rahul Sharma', dob: '1999-05-10', phone: '9876543210', email: 'r@x.com', pincode: '560001' };
    const { d } = run(
      cust({ ...base, ucic: 'UC1', verified: true }),
      cust({ ...base, ucic: 'UC2', verified: true })
    );
    expect(d.status).toBe('pending_review');
    expect(d.reasonCodes).toContain('UCIC_CONTRADICTION_HARD_BLOCK');
  });

  it('auto-links: exact DOB + strong name + corroborating email, no conflict', () => {
    const { d } = run(
      cust({ name: 'Rahul Sharma', dob: '1999-05-10', email: 'rahul@gmail.com', phone: '9876543210' }),
      cust({ name: 'Rahul Kumar Sharma', dob: '1999-05-10', email: 'rahul@gmail.com', phone: '9876543210' })
    );
    expect(d.status).toBe('auto_linked');
  });

  it('does NOT auto-link: exact DOB + same name but nothing corroborates (placeholder DOB risk)', () => {
    const { d } = run(
      cust({ name: 'Mohammed Khan', dob: '1970-01-01' }),
      cust({ name: 'Mohammed Khan', dob: '1970-01-01' })
    );
    expect(d.status).toBe('pending_review');
    expect(d.reasonCodes).toContain('NO_CORROBORATING_EVIDENCE');
  });

  it('never auto-links on phone alone', () => {
    const { d } = run(cust({ phone: '9876543210' }), cust({ phone: '9876543210' }));
    expect(d.status).toBe('pending_review');
    expect(d.reasonCodes).toContain('PHONE_ONLY_INSUFFICIENT_FOR_AUTOLINK');
  });

  it('does NOT auto-link: same name, same phone, same email, different DOB (father/son)', () => {
    const { d } = run(
      cust({ name: 'Rahul Sharma', dob: '1970-03-01', phone: '9876543210', email: 'r@x.com' }),
      cust({ name: 'Rahul Sharma', dob: '1999-05-10', phone: '9876543210', email: 'r@x.com' })
    );
    expect(d.status).toBe('pending_review');
    expect(d.reasonCodes).toContain('DOB_MISMATCH');
  });

  it('rejects: family sharing a phone and address (different DOB and different given name)', () => {
    const { d } = run(
      cust({ name: 'Rahul Sharma', dob: '1999-05-10', phone: '9876543210', pincode: '560001' }),
      cust({ name: 'Sunita Sharma', dob: '1972-02-02', phone: '9876543210', pincode: '560001' })
    );
    expect(d.status).toBe('rejected');
  });

  it('review (not reject): same person, new phone number, same address, no DOB', () => {
    const { d } = run(
      cust({ name: 'Rahul Sharma', phone: '9845012345', pincode: '560001', city: 'Bengaluru' }),
      cust({ name: 'Rahul Kumar Sharma', phone: '9000011111', pincode: '560001', city: 'Bengaluru' })
    );
    expect(d.status).toBe('pending_review');
  });

  it('initial-only name never reaches auto-link', () => {
    const { d } = run(
      cust({ name: 'R K Sharma', dob: '1999-05-10', email: 'rahul@gmail.com' }),
      cust({ name: 'Rahul K Sharma', dob: '1999-05-10', email: 'rahul@gmail.com' })
    );
    expect(d.status).toBe('pending_review');
  });

  it('missing fields are unavailable evidence, not mismatches', () => {
    const { s } = run(
      cust({ name: 'Rahul Sharma', dob: '1999-05-10' }),
      cust({ name: 'Rahul Sharma' })
    );
    expect(s.hardConflicts.length).toBe(0);
    expect(s.overallScore).toBeGreaterThan(0.9);
  });

  it('no comparable fields scores 0 and is rejected, not linked', () => {
    const { s, d } = run(cust({}), cust({}));
    expect(s.overallScore).toBe(0);
    expect(d.status).toBe('rejected');
  });
});

describe('blocking', () => {
  it('finds a no-DOB, new-phone duplicate through pincode + surname + initial', () => {
    const a = generateBlockingKeys({ ...cust({ name: 'Rahul Sharma', phone: '9845012345', pincode: '560001' }), ucic: null });
    const b = generateBlockingKeys({ ...cust({ name: 'Rahul Kumar Sharma', phone: '9000011111', pincode: '560001' }), ucic: null });
    const shared = a.filter((k) => b.includes(k));
    expect(shared.length).toBeGreaterThan(0);
  });
});
