const DEMO_CHOICE_KEY = 'nunchi-voice.demo';

export function isDemoWanted(query, openStorage) {
  try {
    const storage = openStorage();
    const isBackFromSignIn = query.has('state');
    if (!isBackFromSignIn) storage.setItem(DEMO_CHOICE_KEY, query.get('demo') ?? 'on');
    return storage.getItem(DEMO_CHOICE_KEY) !== 'off';
  } catch {
    return query.get('demo') !== 'off';
  }
}
