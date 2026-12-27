const SKIES = ['clear', 'partly cloudy', 'cloudy', 'light rain', 'windy'];
const KNOWN_WEATHER = { seoul: { sky: 'clear', temperatureC: 21 } };
const MIN_TEMPERATURE_C = 4;
const TEMPERATURE_SPAN_C = 26;
const MAX_DICE = 10;
const DEFAULT_SIDES = 6;
const MAX_SIDES = 100;
const READ_ONLY = { readOnlyHint: true, openWorldHint: false };

function wholeNumberIn(value, { min, max, fallback }) {
  const number = Math.round(Number(value ?? fallback));
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
}

function inventedWeather(city) {
  const seed = [...city].reduce((sum, letter) => sum + letter.codePointAt(0), 0);
  return { sky: SKIES[seed % SKIES.length], temperatureC: MIN_TEMPERATURE_C + (seed % TEMPERATURE_SPAN_C) };
}

export function createSampleTools({ now = () => new Date(), random = Math.random } = {}) {
  function currentTime({ timeZone }) {
    const date = now();
    const zone = timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone;
    const localTime = new Intl.DateTimeFormat('en-GB', { dateStyle: 'full', timeStyle: 'medium', timeZone: zone }).format(date);
    return { localTime, timeZone: zone, utc: date.toISOString() };
  }

  function rollDice({ count, sides }) {
    const diceCount = wholeNumberIn(count, { min: 1, max: MAX_DICE, fallback: 1 });
    const sideCount = wholeNumberIn(sides, { min: 2, max: MAX_SIDES, fallback: DEFAULT_SIDES });
    const rolls = Array.from({ length: diceCount }, () => 1 + Math.floor(random() * sideCount));
    return { rolls, total: rolls.reduce((sum, roll) => sum + roll, 0), sides: sideCount };
  }

  function sampleWeather({ city }) {
    const name = String(city ?? '').trim();
    if (!name) throw new Error('A city is needed.');
    return { city: name, ...(KNOWN_WEATHER[name.toLowerCase()] ?? inventedWeather(name)), sample: true };
  }

  return [
    {
      name: 'get_current_time',
      title: 'Current time',
      description: 'Get the current date and time, in a given IANA time zone or in the time zone of this browser.',
      inputSchema: {
        type: 'object',
        properties: { timeZone: { type: 'string', description: 'IANA time zone such as Asia/Seoul. Leave out for the local time.' } },
      },
      annotations: READ_ONLY,
      run: currentTime,
    },
    {
      name: 'roll_dice',
      title: 'Roll dice',
      description: 'Roll one or more dice and get each roll and the total.',
      inputSchema: {
        type: 'object',
        properties: {
          count: { type: 'integer', description: 'How many dice, 1 to 10.', minimum: 1, maximum: MAX_DICE },
          sides: { type: 'integer', description: 'Sides on each die, 2 to 100. Six when left out.', minimum: 2, maximum: MAX_SIDES },
        },
      },
      annotations: READ_ONLY,
      run: rollDice,
    },
    {
      name: 'get_sample_weather',
      title: 'Sample weather',
      description: 'Get invented weather for a city, for testing. The values are not real.',
      inputSchema: { type: 'object', properties: { city: { type: 'string', description: 'City name.' } }, required: ['city'] },
      annotations: READ_ONLY,
      run: sampleWeather,
    },
  ];
}
