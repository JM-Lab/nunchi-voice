export const HERO_STAGE = { width: 1200, height: 700, scale: 1.4 };

const ADDRESS = 'jmlabdev.com/nunchi';
const DESKTOP = { width: 1040, height: 660, shownWidth: 852 };
const PHONE = { width: 390, height: 760, shownWidth: 250 };
const SCALING_SEAM = 4;
const STAGE_COLORS = {
  light: {
    stage: '#f1f5f3',
    bar: '#e7eeeb',
    line: '#d3ddd8',
    dot: '#bccac3',
    field: '#ffffff',
    address: '#4c5a54',
    shadow: 'rgba(16, 48, 39, .16)',
    bezel: '#16181d',
  },
  dark: {
    stage: '#0c0f0e',
    bar: '#1b211f',
    line: '#2b3431',
    dot: '#3d4a45',
    field: '#101413',
    address: '#a9b8b1',
    shadow: 'rgba(0, 0, 0, .5)',
    bezel: '#2a302e',
  },
};

function screenStyle(name, { width, height, shownWidth }) {
  const shrink = shownWidth / width;
  return `.${name} { width: ${shownWidth}px; height: ${Math.floor(height * shrink)}px; overflow: hidden; }
    .${name} iframe { display: block; width: ${width}px; height: ${height + SCALING_SEAM}px; border: 0; transform: scale(${shrink}); transform-origin: 0 0; }`;
}

export function heroStageHtml({ theme, appUrl }) {
  const colors = STAGE_COLORS[theme];
  return `<style>
    body { margin: 0; background: ${colors.stage}; }
    .stage { position: relative; width: ${HERO_STAGE.width}px; height: ${HERO_STAGE.height}px; overflow: hidden; }
    .window { position: absolute; left: 32px; top: 62px; border-radius: 12px; overflow: hidden; box-shadow: 0 12px 36px ${colors.shadow}, 0 0 0 1px ${colors.line}; }
    .bar { display: flex; align-items: center; gap: 6px; height: 32px; padding: 0 12px; background: ${colors.bar}; border-bottom: 1px solid ${colors.line}; }
    .bar i { width: 10px; height: 10px; border-radius: 50%; background: ${colors.dot}; }
    .bar span { width: 330px; margin-left: 14px; padding: 0 12px; border: 1px solid ${colors.line}; border-radius: 11px; background: ${colors.field}; color: ${colors.address}; font: 12px/20px -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif; }
    .bezel { position: absolute; right: 32px; top: 98px; padding: 9px; border-radius: 38px; background: ${colors.bezel}; box-shadow: 0 16px 40px ${colors.shadow}; }
    .phone { border-radius: 29px; }
    ${screenStyle('desktop', DESKTOP)}
    ${screenStyle('phone', PHONE)}
  </style>
  <div class="stage">
    <div class="window"><div class="bar"><i></i><i></i><i></i><span>${ADDRESS}</span></div><div class="desktop"><iframe name="desktop" src="${appUrl}"></iframe></div></div>
    <div class="bezel"><div class="phone"><iframe name="phone" src="${appUrl}"></iframe></div></div>
  </div>`;
}
