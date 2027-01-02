import { en } from './en.js';
import { ko } from './ko.js';

const BUILT_IN = { en, ko };
const PLACEHOLDER = /\{(\w+)\}/g;
const FALLBACK_LANGUAGE = 'en';
export const SUPPORTED_LANGUAGES = Object.keys(BUILT_IN);

export function availableLanguages(extraStrings = {}) {
  return [...new Set([...SUPPORTED_LANGUAGES, ...Object.keys(extraStrings)])];
}

export function pickLanguage(candidates, languages = SUPPORTED_LANGUAGES) {
  return candidates.find((candidate) => typeof candidate === 'string' && languages.includes(candidate)) ?? FALLBACK_LANGUAGE;
}

function layersOf(language, extraStrings) {
  const ownBuiltIn = Object.hasOwn(BUILT_IN, language) ? BUILT_IN[language].strings : null;
  const ownExtra = Object.hasOwn(extraStrings, language) ? extraStrings[language] : null;
  const fallbackExtra = Object.hasOwn(extraStrings, FALLBACK_LANGUAGE) ? extraStrings[FALLBACK_LANGUAGE] : null;
  return [ownExtra, ownBuiltIn, fallbackExtra, BUILT_IN[FALLBACK_LANGUAGE].strings].filter(Boolean);
}

export function createTranslator(firstLanguage, extraStrings = {}) {
  let layers = [];
  const templateFor = (key) => layers.find((layer) => Object.hasOwn(layer, key) && typeof layer[key] === 'string')?.[key];

  function translate(key, params = {}) {
    const template = templateFor(key) ?? key;
    return template.replace(PLACEHOLDER, (placeholder, name) => String(params[name] ?? placeholder));
  }

  translate.has = (key) => templateFor(key) !== undefined;
  translate.speak = (language) => {
    layers = layersOf(language, extraStrings);
    translate.language = language;
  };
  translate.speak(firstLanguage);
  return translate;
}

export function dictionaryKeys(language) {
  return Object.keys(BUILT_IN[language].strings);
}
