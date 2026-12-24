const MOCK_CONTENT = {
  en: {
    dialogue: [
      { user: 'Hi, can you recommend a quiet cafe near the station?', bot: 'Sure. There is a small cafe two blocks north of the station with soft music and plenty of seats.' },
      { user: 'Is it open late?', bot: 'It usually stays open until ten at night, and weekends run a bit later, so you should check the sign before', bargeIn: true },
      { user: 'Sorry, what about parking?', bot: 'There is no parking lot, but a public lot is about three minutes away on foot.' },
      { user: 'Great, thank you.', bot: 'You are welcome. Enjoy your coffee.' },
    ],
    typedReply: 'Got your text message. In demo mode every typed message gets this same reply.',
  },
  ko: {
    dialogue: [
      { user: '안녕하세요, 역 근처에 조용한 카페 있을까요?', bot: '네, 역에서 북쪽으로 두 블록 가면 음악이 잔잔하고 자리가 넉넉한 작은 카페가 있어요.' },
      { user: '늦게까지 하나요?', bot: '보통 밤 열 시까지 하고 주말에는 조금 더 늦게까지 하는데요, 가시기 전에 문 앞 안내를', bargeIn: true },
      { user: '아 죄송한데요, 주차는 돼요?', bot: '전용 주차장은 없지만 걸어서 삼 분 거리에 공영 주차장이 있어요.' },
      { user: '좋아요, 고마워요.', bot: '천만에요. 커피 맛있게 드세요.' },
    ],
    typedReply: '글로 보낸 메시지를 받았어요. 데모 모드에서는 글을 보내면 늘 이 답이 와요.',
  },
};
const FALLBACK_LANGUAGE = 'en';

export function mockLanguageFor(language) {
  return Object.hasOwn(MOCK_CONTENT, language) ? language : FALLBACK_LANGUAGE;
}

export function mockContentFor(language) {
  return MOCK_CONTENT[mockLanguageFor(language)];
}
