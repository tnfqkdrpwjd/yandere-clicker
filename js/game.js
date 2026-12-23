const CONFIG = {
  dialogueFile: './assets/dialogue.txt',
  imageDirectory: './assets/images/',
  endingImage: 'ending.png',
  endingText: '드디어 내 마음을 전부 받아줬네. 이제 절대 놓지 않을게.',
};

const state = {
  affection: 0,
  dialogueByRange: [],
  lastDialogueIndex: new Map(),
  ended: false,
  ready: false,
  currentEntry: null,
};

const elements = {
  affection: document.querySelector('#affection'),
  progress: document.querySelector('#progress'),
  progressFill: document.querySelector('#progress-fill'),
  stage: document.querySelector('#stage'),
  character: document.querySelector('#click-character'),
  image: document.querySelector('#character-image'),
  imagePlaceholder: document.querySelector('#image-placeholder'),
  dialogue: document.querySelector('#dialogue'),
  gain: document.querySelector('#gain-message'),
  notice: document.querySelector('#notice'),
  ending: document.querySelector('#ending'),
  endingImage: document.querySelector('#ending-image'),
  endingPlaceholder: document.querySelector('#ending-placeholder'),
  endingText: document.querySelector('#ending-text'),
};

function parseDialogueFile(text) {
  const ranges = [];
  let currentRange = null;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('//')) continue;

    // 캐릭터 이름 불러오기
    if (line.startsWith('NAME|')) {
      const name = line.slice(5).trim();

      document.querySelector('#character-name').textContent = name || '그녀';

      continue;
    }

    //호감도 구간
    const header = line.match(/^\[(\d+)\s*-\s*(\d+)\]$/);
    if (header) {
      currentRange = {
        min: Number(header[1]),
        max: Number(header[2]),
        lines: [],
      };
      ranges.push(currentRange);
      continue;
    }

    if (!currentRange) continue;

    // 기본 형식: 이미지이름|대사
    // 파이프가 없는 경우도 지원: 이미지이름 대사
    let imageName = '';
    let dialogue = '';
    const separatorIndex = line.indexOf('|');
    if (separatorIndex >= 0) {
      imageName = line.slice(0, separatorIndex).trim();
      dialogue = line.slice(separatorIndex + 1).trim();
    } else {
      const firstSpace = line.search(/\s/);
      if (firstSpace < 1) continue;
      imageName = line.slice(0, firstSpace).trim();
      dialogue = line.slice(firstSpace + 1).trim();
    }

    if (!imageName || !dialogue) continue;
    imageName = imageName.replace(/\.png$/i, '');
    currentRange.lines.push({ imageName, dialogue });
  }

  return ranges.filter(
    (range) => range.lines.length > 0 && range.min <= range.max,
  );
}

async function loadDialogues() {
  try {
    const response = await fetch(`${CONFIG.dialogueFile}?v=${Date.now()}`, {
      cache: 'no-store',
    });
    if (!response.ok)
      throw new Error(`대사 파일을 불러오지 못했습니다. (${response.status})`);
    const text = await response.text();
    state.dialogueByRange = parseDialogueFile(text);
    if (state.dialogueByRange.length === 0) {
      throw new Error('dialogue.txt에 읽을 수 있는 대사가 없습니다.');
    }
    state.ready = true;
    if (!restoreGame()) showRandomDialogue();
  } catch (error) {
    elements.dialogue.textContent =
      '대사 파일을 불러오지 못했어요. assets/dialogue.txt를 확인해주세요.';
    elements.notice.textContent = error.message;
    elements.character.disabled = true;
  }
}

function getRange(affection) {
  return state.dialogueByRange.find(
    (range) => affection >= range.min && affection <= range.max,
  );
}

function showRandomDialogue() {
  const range = getRange(state.affection);
  if (!range) {
    elements.dialogue.textContent = '이 구간에 등록된 대사가 없습니다.';
    return;
  }

  const previousIndex = state.lastDialogueIndex.get(range);
  let index = Math.floor(Math.random() * range.lines.length);

  // 같은 구간에 대사가 2개 이상이면 직전 대사와 연속해서 겹치지 않게 합니다.
  if (range.lines.length > 1 && index === previousIndex) {
    index =
      (index + 1 + Math.floor(Math.random() * (range.lines.length - 1))) %
      range.lines.length;
  }
  state.lastDialogueIndex.set(range, index);

  const entry = range.lines[index];
  state.currentEntry = entry;
  elements.dialogue.textContent = entry.dialogue;
  setCharacterImage(`${entry.imageName}.png`);
}

function setCharacterImage(filename) {
  const path = `${CONFIG.imageDirectory}${encodeURIComponent(filename)}`;
  elements.image.onload = () => {
    elements.image.hidden = false;
    elements.imagePlaceholder.hidden = true;
  };
  elements.image.onerror = () => {
    elements.image.hidden = true;
    elements.imagePlaceholder.hidden = false;
    elements.notice.textContent = `이미지를 찾을 수 없습니다: assets/images/${filename}`;
  };
  elements.image.src = path;
}

function getClickGain(affection) {
  if (affection < 30) return Math.random() < 0.5 ? 0 : 1;
  if (affection < 50) return 1;
  if (affection < 70) return 2;
  return 5;
}

function getStage(affection) {
  if (affection < 30) return '아직은 조금 어색한 사이';
  if (affection < 50) return '조금씩 가까워지고 있어';
  if (affection < 70) return '나에게 점점 익숙해졌구나';
  if (affection < 100) return '이제 나 없이는 안 되겠지?';
  return '영원히 함께야.';
}

function updateStatus() {
  elements.affection.textContent = state.affection;
  elements.progressFill.style.width = `${state.affection}%`;
  elements.progress.setAttribute('aria-valuenow', String(state.affection));
  elements.stage.textContent = getStage(state.affection);
}

function clickCharacter() {
  if (!state.ready || state.ended || !document.querySelector('#menu').hidden)
    return;

  const before = state.affection;
  const gain = getClickGain(before);
  state.affection = Math.min(100, state.affection + gain);

  updateStatus();
  elements.gain.textContent =
    gain > 0
      ? `호감도 +${state.affection - before} ♥`
      : '아직 마음을 열지 않았어요…';
  elements.notice.textContent = '';

  if (state.affection >= 100) {
    state.ended = true;
    showEnding();
    saveGame();
    return;
  }

  // 클릭할 때마다 현재 호감도 구간에서 새 대사를 선택합니다.
  showRandomDialogue();
  saveGame();
}

function showEnding() {
  elements.endingText.textContent = CONFIG.endingText;
  elements.ending.hidden = false;
  elements.character.disabled = true;

  elements.endingImage.onload = () => {
    elements.endingImage.hidden = false;
    elements.endingPlaceholder.hidden = true;
  };
  elements.endingImage.onerror = () => {
    elements.endingImage.hidden = true;
    elements.endingPlaceholder.hidden = false;
  };
  elements.endingImage.src = `${CONFIG.imageDirectory}${CONFIG.endingImage}`;
}

function resetGame() {
  if (!state.ready) return;
  closeMenu();
  state.affection = 0;
  state.ended = false;
  state.lastDialogueIndex.clear();
  elements.ending.hidden = true;
  elements.character.disabled = false;
  elements.gain.textContent = '';
  elements.notice.textContent = '';
  updateStatus();
  showRandomDialogue();
  saveGame();
}

document
  .querySelector('#click-character')
  .addEventListener('click', clickCharacter);
document.querySelector('#reset-button').addEventListener('click', () => {
  if (confirm('호감도를 초기화할까요?')) resetGame();
});
document.querySelector('#play-again').addEventListener('click', resetGame);

const menu = document.querySelector('#menu');
const menuButton = document.querySelector('#menu-button');
function closeMenu() {
  menu.hidden = true;
  menuButton.setAttribute('aria-expanded', 'false');
}
menuButton.addEventListener('click', () => {
  menu.hidden = false;
  menuButton.setAttribute('aria-expanded', 'true');
});
document.querySelector('#resume-button').addEventListener('click', closeMenu);
document
  .querySelector('#dialogue-panel')
  .addEventListener('click', clickCharacter);
const saveKey = `yandere-clicker:${location.pathname}`;
function saveGame() {
  try {
    localStorage.setItem(
      saveKey,
      JSON.stringify({ affection: state.affection, entry: state.currentEntry }),
    );
  } catch (_) {}
}
function restoreGame() {
  try {
    const saved = JSON.parse(localStorage.getItem(saveKey));
    if (
      !saved ||
      !Number.isInteger(saved.affection) ||
      saved.affection < 0 ||
      saved.affection > 100
    )
      return false;
    state.affection = saved.affection;
    updateStatus();
    if (state.affection === 100) {
      state.ended = true;
      showEnding();
      return true;
    }
    const range = getRange(state.affection);
    const index =
      range?.lines.findIndex(
        (e) =>
          e.imageName === saved.entry?.imageName &&
          e.dialogue === saved.entry?.dialogue,
      ) ?? -1;
    if (index >= 0) {
      state.currentEntry = range.lines[index];
      state.lastDialogueIndex.set(range, index);
      elements.dialogue.textContent = state.currentEntry.dialogue;
      setCharacterImage(`${state.currentEntry.imageName}.png`);
    } else showRandomDialogue();
    return true;
  } catch (_) {
    return false;
  }
}
updateStatus();
loadDialogues();
