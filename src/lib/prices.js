import { isPlainObject } from './plain-object.js';

const REQUIRED_TOKEN_PRICES = ['audioInputPerMillion', 'audioOutputPerMillion'];
const TOKEN_USAGE_KEYS = ['inputAudioTokens', 'inputTextTokens', 'cachedAudioTokens', 'cachedTextTokens', 'outputAudioTokens', 'outputTextTokens'];

export function pricesWith(prices, keys) {
  if (!isPlainObject(prices)) return null;
  return keys.every((key) => Number.isFinite(prices[key])) ? prices : null;
}

function rateOr(prices, key, fallback) {
  return Number.isFinite(prices[key]) ? prices[key] : fallback;
}

export function addTokenUsage(totals, usage) {
  return Object.fromEntries(TOKEN_USAGE_KEYS.map((key) => [key, (totals[key] ?? 0) + (usage[key] ?? 0)]));
}

export function tokenCost(totals, prices) {
  const price = pricesWith(prices, REQUIRED_TOKEN_PRICES);
  if (!price) return null;
  const count = (key) => totals[key] ?? 0;
  const textInputRate = rateOr(price, 'textInputPerMillion', 0);
  const cachedAudio = Math.min(count('cachedAudioTokens'), count('inputAudioTokens'));
  const cachedText = Math.min(count('cachedTextTokens'), count('inputTextTokens'));
  const dollars =
    (count('inputAudioTokens') - cachedAudio) * price.audioInputPerMillion +
    cachedAudio * rateOr(price, 'cachedAudioInputPerMillion', price.audioInputPerMillion) +
    (count('inputTextTokens') - cachedText) * textInputRate +
    cachedText * rateOr(price, 'cachedTextInputPerMillion', textInputRate) +
    count('outputAudioTokens') * price.audioOutputPerMillion +
    count('outputTextTokens') * rateOr(price, 'textOutputPerMillion', 0);
  return dollars / 1_000_000;
}
