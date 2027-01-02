const DEMO = 'demo';
const DEMO_ON = 'on';
const DEMO_OFF = 'off';

export function isDemoWanted({ query, values }) {
  const isBackFromSignIn = query.has('state');
  if (isBackFromSignIn) return values.read(DEMO) !== DEMO_OFF;
  const chosen = query.get('demo') ?? DEMO_ON;
  values.write(DEMO, chosen);
  return chosen !== DEMO_OFF;
}
