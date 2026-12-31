import { element } from '../ui/dom.js';
import { costText } from '../ui/format.js';
import { labelWithIcon } from '../ui/icons.js';

const CONNECTION_ICONS = { live: 'bolt', mock: 'playCircle' };

export const CONNECTION_MODES = Object.keys(CONNECTION_ICONS);
export const DEMO_ICON = CONNECTION_ICONS.mock;

function toggleLook({ sessionActive, needsKey }) {
  if (sessionActive) return { iconName: 'stop', labelKey: 'control.stop' };
  if (needsKey) return { iconName: 'key', labelKey: 'control.addKey' };
  return { iconName: 'play', labelKey: 'control.start' };
}

export function createSessionBar({ parts, translate, demoShown, onToggleSession, onToggleSound, onToggleMicrophone, onChooseConnection }) {
  function renderSession({ sessionActive, needsKey, sessionState }) {
    const { iconName, labelKey } = toggleLook({ sessionActive, needsKey });
    parts.sessionToggle.replaceChildren(...labelWithIcon(iconName, translate(labelKey)));
    parts.sessionToggle.dataset.active = String(sessionActive);
    parts.sessionToggle.dataset.needsKey = String(!sessionActive && needsKey);
    parts.sessionState.textContent = translate(`state.${sessionState}`);
    parts.sessionState.dataset.state = sessionState;
  }

  function renderCost({ sessionActive, cost, costParts }) {
    const shownCost = sessionActive ? costText({ dollars: cost, parts: costParts }, translate) : null;
    parts.sessionCost.hidden = shownCost === null;
    parts.sessionCost.title = translate('metrics.cost');
    parts.sessionCost.replaceChildren(element('span', { className: 'visually-hidden' }, `${translate('metrics.cost')} `), shownCost ?? '');
  }

  function renderMute(button, { muted, iconName, label }) {
    button.replaceChildren(...labelWithIcon(iconName, label, { textHidden: true }));
    button.title = label;
    button.dataset.muted = String(muted);
  }

  function renderMutes({ soundMuted, micMuted, micAvailable, micHeld }) {
    renderMute(parts.soundToggle, {
      muted: soundMuted,
      iconName: soundMuted ? 'speakerOff' : 'speaker',
      label: translate(soundMuted ? 'audio.unmuteSound' : 'audio.muteSound'),
    });
    renderMute(parts.micToggle, {
      muted: micMuted,
      iconName: micMuted ? 'micOff' : 'mic',
      label: translate(micMuted ? 'audio.unmuteMic' : 'audio.muteMic'),
    });
    parts.micToggle.hidden = !micAvailable;
    parts.micToggle.disabled = micHeld;
  }

  function renderConnection({ connectionMode, sessionActive }) {
    const live = connectionMode === 'live';
    parts.connectionSwitch.replaceChildren(
      ...CONNECTION_MODES.map((mode) =>
        element(
          'button',
          {
            type: 'button',
            dataset: { mode },
            disabled: sessionActive,
            'aria-pressed': String(mode === connectionMode),
            onClick: () => onChooseConnection(mode),
          },
          labelWithIcon(CONNECTION_ICONS[mode], translate(`connection.${mode}`)),
        ),
      ),
    );
    parts.connectionSwitch.setAttribute('aria-label', translate('connection.label'));
    parts.connectionSwitch.hidden = !demoShown;
    parts.modeNotice.textContent = translate(live ? 'app.liveNotice' : 'app.mockNotice');
    parts.micWave.hidden = !live;
  }

  parts.sessionToggle.addEventListener('click', onToggleSession);
  parts.soundToggle.addEventListener('click', onToggleSound);
  parts.micToggle.addEventListener('click', onToggleMicrophone);

  return { renderSession, renderCost, renderMutes, renderConnection };
}
