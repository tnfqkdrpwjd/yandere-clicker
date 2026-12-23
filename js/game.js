const CONFIG = {
  dialogueFile: './assets/dialogue.txt',
  imageDirectory: './assets/images/',
  defaultName: '그녀',
  defaultEnding: {
    imageName: 'ending',
    dialogue: '드디어 내 마음을 전부 받아줬네. 이제 절대 놓지 않을게.',
  },
  defaultEndingScreen: { imageName: 'ending', dialogue: '영원히 함께' },
};

//이미지캐시
const imageCache = new Map();

const state = {
  affection: 0,
  phase: 'playing', // playing | ending | finished
  endingIndex: 0,
  ready: false,
  currentEntry: null,
  dialogueByRange: [],
  endingLines: [],
  endingScreen: CONFIG.defaultEndingScreen,
  lastDialogueIndex: new Map(),
};

const $ = (selector) => document.querySelector(selector);
const elements = {
  status: $('#status'),
  affection: $('#affection'),
  progress: $('#progress'),
  progressFill: $('#progress-fill'),
  stage: $('#stage'),
  character: $('#click-character'),
  image: $('#character-image'),
  imagePlaceholder: $('#image-placeholder'),
  characterName: $('#character-name'),
  panel: $('#dialogue-panel'),
  dialogue: $('#dialogue'),
  gain: $('#gain-message'),
  notice: $('#notice'),
  ending: $('#ending'),
  endingImage: $('#ending-image'),
  endingPlaceholder: $('#ending-placeholder'),
  endingText: $('#ending-text'),
  menu: $('#menu'),
  menuButton: $('#menu-button'),
};

// 이미지이름|대사 형식. 기존 공백 구분 형식도 허용합니다.
function parseEntry(line) {
  const pipe = line.indexOf('|');
  const separator = pipe >= 0 ? pipe : line.search(/\s/);
  if (separator < 1) return null;

  const imageName = line
    .slice(0, separator)
    .trim()
    .replace(/\.png$/i, '');
  const dialogue = line.slice(separator + 1).trim();
  return imageName && dialogue ? { imageName, dialogue } : null;
}

function parseDialogueFile(text) {
  const data = {
    name: CONFIG.defaultName,
    ranges: [],
    endingLines: [],
    endingScreen: null,
  };
  let section = null;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('//')) continue;

    if (line.startsWith('NAME|')) {
      data.name = line.slice(5).trim() || CONFIG.defaultName;
      continue;
    }

    const header = line.match(/^\[(\d+)\s*-\s*(\d+)\]$/);
    if (header) {
      const min = Number(header[1]);
      const max = Number(header[2]);
      section = null;
      if (min <= max && min >= 0 && max <= 99) {
        const range = { min, max, lines: [] };
        data.ranges.push(range);
        section = range.lines;
      }
      continue;
    }

    if (line === '[ENDING]') {
      section = data.endingLines;
      continue;
    }
    if (line === '[ENDING_SCREEN]') {
      section = 'endingScreen';
      continue;
    }
    if (/^\[.*\]$/.test(line)) {
      section = null;
      continue;
    }

    const entry = parseEntry(line);
    if (!entry || !section) continue;
    if (section === 'endingScreen') {
      // 최종 엔딩 화면은 첫 번째 유효한 줄을 사용합니다.
      if (!data.endingScreen) data.endingScreen = entry;
    } else {
      section.push(entry);
    }
  }

  data.ranges = data.ranges.filter((range) => range.lines.length);
  return data;
}

// 게임에 사용되는 모든 이미지 사전 로딩
async function preloadImages(data) {
  const entries = [
    ...data.ranges.flatMap((range) => range.lines),
    ...state.endingLines,
    state.endingScreen,
  ];

  // 중복 이미지 제거
  const filenames = [
    ...new Set(entries.map((entry) => `${entry.imageName}.png`)),
  ];

  await Promise.all(
    filenames.map(async (filename) => {
      const image = new Image();

      image.src = CONFIG.imageDirectory + encodeURIComponent(filename);

      try {
        await image.decode();
        imageCache.set(filename, image);
      } catch (error) {
        console.warn(`이미지 로딩 실패: ${filename}`, error);
      }
    }),
  );
}

async function loadDialogues() {
  try {
    const response = await fetch(CONFIG.dialogueFile, {
      cache: 'no-store',
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const data = parseDialogueFile(await response.text());

    if (!data.ranges.length) {
      throw new Error('유효한 일반 대사가 없습니다.');
    }

    state.dialogueByRange = data.ranges;

    state.endingLines = data.endingLines.length
      ? data.endingLines
      : [CONFIG.defaultEnding];

    state.endingScreen = data.endingScreen || {
      imageName: state.endingLines.at(-1).imageName,
      dialogue: CONFIG.defaultEndingScreen.dialogue,
    };

    elements.characterName.textContent = data.name;

    // 모든 이미지 사전 로딩
    elements.dialogue.textContent = '이미지를 준비 중입니다…';

    await preloadImages(data);

    state.ready = true;

    if (!restoreGame()) renderGame(true);

    saveGame();
  } catch (error) {
    console.error('게임 초기화 실패:', error);

    elements.dialogue.textContent = '게임을 불러오는 중 오류가 발생했습니다.';

    elements.notice.textContent =
      location.protocol === 'file:'
        ? 'GitHub Pages 또는 로컬 웹 서버에서 실행해주세요.'
        : error.message;

    elements.character.disabled = true;
  }
}

function getRange(affection) {
  return state.dialogueByRange.find(
    (range) => affection >= range.min && affection <= range.max,
  );
}

// 다른 표정으로 전환할 때 이전 그림이 늦게 표시되는 현상을 방지합니다.
function displayImage(element, placeholder, filename, onError) {
  const cachedImage = imageCache.get(filename);

  element.onload = null;
  element.onerror = null;

  // 미리 로딩한 이미지 사용
  if (cachedImage) {
    element.src = cachedImage.src;
    element.hidden = false;
    placeholder.hidden = true;
    return;
  }

  // 사전 로딩에 실패한 이미지의 경우
  const path = CONFIG.imageDirectory + encodeURIComponent(filename);

  const expected = new URL(path, document.baseURI).href;

  element.onload = () => {
    if (element.src !== expected) return;

    element.hidden = false;
    placeholder.hidden = true;
  };

  element.onerror = () => {
    if (element.src !== expected) return;

    element.hidden = true;
    placeholder.hidden = false;

    if (onError) onError();
  };

  // 기존 이미지를 먼저 숨기지 않음
  element.src = path;
}

function showEntry(entry) {
  state.currentEntry = entry;
  elements.dialogue.textContent = entry.dialogue;
  elements.notice.textContent = '';
  displayImage(
    elements.image,
    elements.imagePlaceholder,
    `${entry.imageName}.png`,
    () => {
      elements.notice.textContent = `이미지가 없습니다: ${entry.imageName}.png`;
    },
  );
}

function showRandomDialogue() {
  const range = getRange(state.affection);
  if (!range) {
    state.currentEntry = null;
    elements.dialogue.textContent = '이 구간에 등록된 대사가 없습니다.';
    elements.notice.textContent = '';
    elements.image.onload = elements.image.onerror = null;
    elements.image.removeAttribute('src');
    elements.image.hidden = true;
    elements.imagePlaceholder.hidden = false;
    return;
  }

  const previous = state.lastDialogueIndex.get(range);
  let index = Math.floor(Math.random() * range.lines.length);
  if (range.lines.length > 1 && index === previous) {
    index =
      (index + 1 + Math.floor(Math.random() * (range.lines.length - 1))) %
      range.lines.length;
  }
  state.lastDialogueIndex.set(range, index);
  showEntry(range.lines[index]);
}

function getClickGain(affection) {
  if (affection < 30) return Math.random() < 0.5 ? 0 : 1;
  if (affection < 50) return Math.random() < 0.5 ? 1 : 2;
  if (affection < 70) return Math.random() < 0.5 ? 3 : 1;
  return Math.random() < 0.5 ? 5 : 3;
}

//대사
function getStage(affection) {
  if (affection < 30) return '아직은 조금 어색한 사이';
  if (affection < 50) return '조금 친해진걸까';
  if (affection < 70) return '자주보는 사이!';
  if (affection < 100) return '';
  return '친구.';
}

function updateStatus() {
  elements.affection.textContent = state.affection;
  elements.progressFill.style.width = `${state.affection}%`;
  elements.progress.setAttribute('aria-valuenow', String(state.affection));
  elements.stage.textContent = getStage(state.affection);
}

function renderGame(randomize = false) {
  const playing = state.phase === 'playing';
  const ending = state.phase === 'ending';
  const finished = state.phase === 'finished';

  elements.status.hidden = !playing;
  elements.gain.hidden = !playing;
  elements.menuButton.hidden = ending;
  elements.panel.hidden = finished;
  elements.character.hidden = finished;
  elements.character.disabled = !state.ready || finished;
  elements.ending.hidden = !finished;
  updateStatus();

  if (playing) {
    if (randomize || !state.currentEntry) showRandomDialogue();
    else showEntry(state.currentEntry);
  } else if (ending) {
    showEntry(state.endingLines[state.endingIndex]);
  } else {
    elements.endingText.textContent = state.endingScreen.dialogue;
    displayImage(
      elements.endingImage,
      elements.endingPlaceholder,
      `${state.endingScreen.imageName}.png`,
    );
  }
}

function clickCharacter() {
  if (!state.ready || !elements.menu.hidden || state.phase === 'finished')
    return;

  // 엔딩 중에는 클릭할 때마다 다음 대사로 이동합니다.
  if (state.phase === 'ending') {
    if (state.endingIndex < state.endingLines.length - 1) {
      state.endingIndex++;
    } else {
      state.phase = 'finished';
    }
    renderGame();
    saveGame();
    return;
  }

  const before = state.affection;
  state.affection = Math.min(100, before + getClickGain(before));
  const gain = state.affection - before;

  elements.gain.textContent = gain > 0 ? `+${gain} ♥` : '';

  if (state.affection === 100) {
    state.phase = 'ending';
    state.endingIndex = 0;
    renderGame(); // 100에 도달한 클릭에서 첫 엔딩 대사를 즉시 표시
  } else {
    renderGame(true);
  }
  saveGame();
}

function closeMenu() {
  elements.menu.hidden = true;
  elements.menuButton.setAttribute('aria-expanded', 'false');
}

function resetGame() {
  if (!state.ready) return;
  closeMenu();
  state.affection = 0;
  state.phase = 'playing';
  state.endingIndex = 0;
  state.currentEntry = null;
  state.lastDialogueIndex.clear();
  elements.gain.textContent = '';
  renderGame(true);
  saveGame();
}

// 기존 버전과 같은 저장 키를 유지합니다.
const saveKey = `yandere-clicker:${location.pathname}`;

function saveGame() {
  try {
    localStorage.setItem(
      saveKey,
      JSON.stringify({
        affection: state.affection,
        phase: state.phase,
        endingIndex: state.endingIndex,
        entry: state.currentEntry,
      }),
    );
  } catch (_) {
    // 저장이 제한된 브라우저에서도 플레이 자체는 계속 가능합니다.
  }
}

function restoreGame() {
  let saved;
  try {
    saved = JSON.parse(localStorage.getItem(saveKey));
  } catch (_) {
    return false;
  }
  if (
    !saved ||
    !Number.isInteger(saved.affection) ||
    saved.affection < 0 ||
    saved.affection > 100
  )
    return false;

  state.affection = saved.affection;
  if (saved.affection === 100) {
    // 이전 버전에서 이미 100에 도달했던 경우 새 엔딩의 첫 대사부터 보여줍니다.
    state.phase = saved.phase === 'finished' ? 'finished' : 'ending';
    const index = Number.isInteger(saved.endingIndex) ? saved.endingIndex : 0;
    state.endingIndex = Math.max(
      0,
      Math.min(index, state.endingLines.length - 1),
    );
    renderGame();
    return true;
  }

  state.phase = 'playing';
  const range = getRange(state.affection);
  const index =
    range?.lines.findIndex(
      (entry) =>
        entry.imageName === saved.entry?.imageName &&
        entry.dialogue === saved.entry?.dialogue,
    ) ?? -1;
  if (index >= 0) {
    state.currentEntry = range.lines[index];
    state.lastDialogueIndex.set(range, index);
  }
  renderGame(index < 0);
  return true;
}

elements.character.addEventListener('click', clickCharacter);
elements.panel.addEventListener('click', clickCharacter);
elements.panel.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    clickCharacter();
  }
});
elements.menuButton.addEventListener('click', () => {
  if (!state.ready || state.phase === 'ending') return;
  elements.menu.hidden = false;
  elements.menuButton.setAttribute('aria-expanded', 'true');
});
$('#resume-button').addEventListener('click', closeMenu);
$('#reset-button').addEventListener('click', () => {
  if (confirm('호감도를 초기화할까요?')) resetGame();
});

updateStatus();
loadDialogues();
