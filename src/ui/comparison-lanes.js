import { createComparisonLaneCard } from './comparison-lane-card.js';
import { element, replaceKeepingFocus } from './dom.js';
import { labelWithIcon } from './icons.js';

const LANE_GAP_PX = 12;
const HAND_SCROLLS = ['wheel', 'pointerdown', 'keydown'];

function addProfileButton(translate, onClick, className) {
  return element(
    'button',
    { type: 'button', className, onClick },
    labelWithIcon('plus', () => translate('compare.addProfile')),
  );
}

export function createComparisonLanes(container, { translate, describeProfile, debugOf, actions, onAdd }) {
  const tabs = element('div', { className: 'compare-tabs', role: 'group', 'aria-label': () => translate('compare.lanes') });
  const strip = element('div', { className: 'compare-lanes' });
  const emptyText = element('p');
  const firstAddButton = addProfileButton(translate, onAdd, 'primary');
  const empty = element('div', { className: 'empty compare-empty' }, [emptyText, firstAddButton]);
  const cards = new Map();
  let shownLanes = [];
  let isLocked = false;
  let askedProfileId = null;
  let revealedProfileId = null;

  function markedProfileId() {
    if (strip.scrollWidth <= strip.clientWidth) return null;
    return shownLanes.some(({ lane }) => lane.profile.id === askedProfileId) ? askedProfileId : nearestProfileId();
  }

  function nearestProfileId() {
    if (strip.scrollLeft + strip.clientWidth >= strip.scrollWidth - 1) return shownLanes.at(-1)?.lane.profile.id ?? null;
    let nearest = null;
    let nearestGap = Infinity;
    for (const { lane } of shownLanes) {
      const gap = Math.abs(cards.get(lane.profile.id).root.offsetLeft - strip.offsetLeft - strip.scrollLeft - LANE_GAP_PX);
      if (gap >= nearestGap) continue;
      nearestGap = gap;
      nearest = lane.profile.id;
    }
    return nearest;
  }

  function renderTabs() {
    const marked = markedProfileId();
    replaceKeepingFocus(tabs, [
      ...shownLanes.map(({ lane, phase }) =>
        element(
          'button',
          {
            type: 'button',
            className: 'ghost compare-tab',
            dataset: { phase },
            'aria-pressed': String(lane.profile.id === marked),
            onClick: () => show(lane.profile.id),
          },
          lane.profile.name,
        ),
      ),
      Object.assign(addProfileButton(translate, onAdd, 'ghost compare-tab'), { disabled: isLocked }),
    ]);
  }

  function markTab() {
    const marked = markedProfileId();
    const position = shownLanes.findIndex(({ lane }) => lane.profile.id === marked);
    tabs.querySelectorAll('button').forEach((tab, index) => {
      if (index < shownLanes.length) tab.setAttribute('aria-pressed', String(index === position));
    });
    if (marked !== null && marked !== revealedProfileId) revealTab(tabs.children[position]);
    revealedProfileId = marked;
  }

  function revealTab(tab) {
    const left = tab.offsetLeft - tabs.offsetLeft;
    tabs.scrollLeft = Math.min(left, Math.max(tabs.scrollLeft, left + tab.offsetWidth - tabs.clientWidth));
  }

  function show(profileId, { takesFocus = false } = {}) {
    const card = cards.get(profileId);
    if (!card) return;
    askedProfileId = profileId;
    strip.scrollTo?.({ left: card.root.offsetLeft - strip.offsetLeft - LANE_GAP_PX });
    markTab();
    if (takesFocus) card.focus();
  }

  function focusNear(position) {
    const nearest = shownLanes[Math.min(position, shownLanes.length - 1)];
    if (nearest) show(nearest.lane.profile.id, { takesFocus: true });
    else firstAddButton.focus();
  }

  function noteHandScroll() {
    askedProfileId = null;
  }

  function cardFor(profile) {
    if (cards.get(profile.id)?.profile !== profile) {
      cards.set(profile.id, createComparisonLaneCard({ translate, profile, detail: describeProfile(profile), debug: debugOf(profile), actions }));
    }
    return cards.get(profile.id);
  }

  function placeCards() {
    const roots = shownLanes.map(({ lane }) => cardFor(lane.profile).root);
    const isInPlace = roots.length === strip.children.length && roots.every((root, index) => strip.children[index] === root);
    if (isInPlace) return;
    const { scrollLeft } = strip;
    strip.replaceChildren(...roots);
    strip.scrollLeft = scrollLeft;
  }

  function forgetOldCards() {
    const shownIds = new Set(shownLanes.map(({ lane }) => lane.profile.id));
    for (const profileId of cards.keys()) if (!shownIds.has(profileId)) cards.delete(profileId);
  }

  function updateLane(laneView) {
    const { profile } = laneView.lane;
    cardFor(profile).update({ ...laneView, isLocked });
    const tab = tabs.children[shownLanes.findIndex(({ lane }) => lane.profile.id === profile.id)];
    if (tab) tab.dataset.phase = laneView.phase;
  }

  function update({ lanes, isLocked: locked, isDemo }) {
    emptyText.textContent = translate(isDemo ? 'compare.emptyProfilesDemo' : 'compare.emptyProfiles');
    shownLanes = lanes;
    isLocked = locked;
    empty.hidden = lanes.length > 0;
    strip.hidden = !lanes.length;
    tabs.hidden = !lanes.length;
    placeCards();
    forgetOldCards();
    lanes.forEach(updateLane);
    renderTabs();
  }

  strip.addEventListener('scroll', markTab);
  for (const eventName of HAND_SCROLLS) strip.addEventListener(eventName, noteHandScroll, { passive: true });
  container.replaceChildren(empty, strip);
  return { tabs, update, updateLane, show, focusNear };
}
