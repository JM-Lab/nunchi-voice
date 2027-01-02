const QUESTION_MARK = /[?\uff1f\u061f]/;
const CURLY_APOSTROPHE = /\u2019/g;
const BETWEEN_WORDS = /[^\p{L}\p{M}\p{N}']+|(?<!\p{L})'|'(?!\p{L})/gu;

function plainWords(text) {
  return text.normalize('NFKC').toLowerCase().replace(CURLY_APOSTROPHE, "'").replace(BETWEEN_WORDS, ' ').trim();
}

function phrasesOf(languages, meaning) {
  return languages.flatMap(({ hasNoSpaces = false, [meaning]: phrases }) =>
    phrases
      .split(',')
      .map(plainWords)
      .filter(Boolean)
      .map((phrase) => (hasNoSpaces ? phrase : ` ${phrase} `)),
  );
}

export function isQuestion(text) {
  return QUESTION_MARK.test(text);
}

export function createAnswerReader(languages) {
  const [yes, no, neither] = ['yes', 'no', 'neither'].map((meaning) => phrasesOf(languages, meaning));

  return function meaningOf(text) {
    if (isQuestion(text)) return 'unclear';
    const words = neither.reduce((rest, phrase) => rest.replaceAll(phrase, ' '), ` ${plainWords(text)} `);
    const has = (phrases) => phrases.some((phrase) => words.includes(phrase));
    if (has(no)) return 'no';
    return has(yes) ? 'yes' : 'unclear';
  };
}
