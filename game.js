/* ============================================================
   连连看 - 游戏逻辑
   ============================================================ */

// ============================================================
// 配置
// ============================================================
const CONFIG = {
  small:  { rows: 6, cols: 8,  time: 180, copies: 2, label: '6×8 简单' },
  medium: { rows: 8, cols: 10, time: 300, copies: 4, label: '8×10 中等' },
  large:  { rows: 10, cols: 10, time: 420, copies: 4, label: '10×10 困难' },
};

const EMPTY = 0;

// 棋子图标池（emoji）- 需≥25个用于大棋盘4副本模式
const TILE_POOL = [
  '🌸','🌺','🌻','🌹','🌷','🌼','💮','🍀',
  '🍎','🍊','🍋','🍇','🍓','🍒','🥝','🍑',
  '🥮','🍜','🐼','🐯','🐲','🦊','🐸','🦋',
  '🐳','🦄','⭐','🌙','🔥','💎','⚡','🌈',
  '❄️','🌀','🏮','🧧','🎋','🎏','🎐','🏯',
  '🥁','🎭','❤️','💛','💚','💙','💜','🟡',
  '🔶','🟢','🍩','🎪','🪷','🏵️','💠','☀️',
  '🍄','🎈','🫧','🐣','🦀','🍉','🥥','🧩',
];

// ============================================================
// 游戏状态
// ============================================================
const state = {
  board:        [],       // 2D数组 [rows+2][cols+2], 0=空
  rows:         8,        // 可玩行数
  cols:         10,       // 可玩列数
  currentSize:  'medium', // 'small' | 'medium' | 'large'
  score:        0,
  timeRemaining: 300,     // 秒
  timerInterval: null,
  timerStartReal: 0,
  timerStartGame: 0,
  gameState:    'READY',  // READY | IDLE | ONE_SELECTED | ANIMATING | PAUSED | STUCK | WON | GAME_OVER
  accumulatedTime: 0,     // 已用秒数（跨暂停累计）
  selectedTile: null,     // { r, c } | null
  hintPair:     null,     // [{r,c}, {r,c}] | null
  hintTimeout:  null,     // 提示自动清除计时器
  remainingCount: 0,
  matchCount:   0,
  comboCount:   0,
  lastMatchTime: 0,
  hintsUsed:    0,
  shufflesUsed: 0,
  tileSize:     54,       // 棋子像素尺寸（动态计算）
  tileGap:      3,        // 棋子间距
};

// ============================================================
// DOM 缓存
// ============================================================
const DOM = {
  boardGrid:      document.getElementById('board-grid'),
  pathCanvas:     document.getElementById('path-canvas'),
  boardWrapper:   document.getElementById('board-wrapper'),
  scoreValue:     document.getElementById('score-value'),
  timerValue:     document.getElementById('timer-value'),
  movesValue:     document.getElementById('moves-value'),
  comboValue:     document.getElementById('combo-value'),
  overlayStuck:   document.getElementById('overlay-stuck'),
  overlayWin:     document.getElementById('overlay-win'),
  overlayGameOver: document.getElementById('overlay-gameover'),
  overlayPause:   document.getElementById('overlay-pause'),
  overlayReady:   document.getElementById('overlay-ready'),
  btnStart:       document.getElementById('btn-start'),
  btnPause:       document.getElementById('btn-pause'),
  winScore:       document.getElementById('win-score'),
  winTimeBonus:   document.getElementById('win-time-bonus'),
  loseScore:      document.getElementById('lose-score'),
  confettiContainer: document.getElementById('confetti-container'),
  overlayHistory:  document.getElementById('overlay-history'),
  historyList:     document.getElementById('history-list'),
};

// ============================================================
// 工具函数
// ============================================================

/** Fisher-Yates 洗牌（纯函数，返回新数组） */
function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** 延迟函数 */
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/** 格式化时间为 MM:SS */
function formatTime(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

// ============================================================
// 初始化
// ============================================================
function init() {
  resizeCanvas();
  bindEvents();
  initGame('medium');
}

/** 开始/重开一局游戏 */
function initGame(sizeKey) {
  // 清除旧状态
  stopTimer();
  clearHint();
  hideAllModals();
  DOM.confettiContainer.innerHTML = '';

  const cfg = CONFIG[sizeKey];
  state.rows = cfg.rows;
  state.cols = cfg.cols;
  state.currentSize = sizeKey;
  state.score = 0;
  state.timeRemaining = cfg.time;
  state.timerInterval = null;
  state.gameState = 'IDLE';
  state.selectedTile = null;
  state.hintPair = null;
  state.hintTimeout = null;
  state.remainingCount = cfg.rows * cfg.cols;
  state.matchCount = 0;
  state.comboCount = 0;
  state.lastMatchTime = 0;
  state.hintsUsed = 0;
  state.shufflesUsed = 0;
  state.accumulatedTime = 0;

  calcTileSize();
  generateBoard();
  renderBoard();
  updateScoreDisplay();
  updateTimerDisplay();
  updateMovesDisplay();
  updateComboDisplay();
  updateDifficultyButtons();
  resizeCanvas();

  // 进入准备状态，不自动开始
  state.gameState = 'READY';
  DOM.overlayReady.classList.remove('hidden');
  DOM.overlayPause.classList.add('hidden');
  DOM.btnStart.disabled = false;
  DOM.btnPause.disabled = true;
  updateButtonStates();
}

// ============================================================
// 棋盘生成
// ============================================================

/** 动态计算棋子尺寸，使棋盘适配屏幕 */
function calcTileSize() {
  const { rows, cols } = state;
  const isMobile = window.innerWidth < 480;

  // 根据屏幕大小动态估算 UI 占用
  const headerH = isMobile ? 50 : 80;
  const infoH = isMobile ? 55 : 80;
  const controlsH = isMobile ? 65 : 90;
  const paddingV = isMobile ? 24 : 60;
  const paddingH = isMobile ? 12 : 50;
  const otherH = headerH + infoH + controlsH + paddingV;

  const maxW = Math.min(window.innerWidth * 0.98 - paddingH, 700);
  const maxH = Math.min(window.innerHeight * 0.95 - otherH, 700);

  const gap = isMobile ? 2 : 3;
  const tileByW = (maxW - (cols - 1) * gap) / cols;
  const tileByH = (maxH - (rows - 1) * gap) / rows;
  const raw = Math.floor(Math.min(tileByW, tileByH, isMobile ? 46 : 58));

  state.tileSize = Math.max(isMobile ? 26 : 28, raw);
  state.tileGap = state.tileSize <= 32 ? 2 : gap;
}

function generateBoard() {
  const { rows, cols } = state;
  const cfg = CONFIG[state.currentSize];
  const copies = cfg.copies; // 每个图标出现的次数（2=经典模式, 4=连通性更好）
  const totalRows = rows + 2;
  const totalCols = cols + 2;
  const totalCells = rows * cols;
  const uniqueCount = totalCells / copies;

  // 初始化全空棋盘
  const board = [];
  for (let r = 0; r < totalRows; r++) {
    board[r] = new Array(totalCols).fill(EMPTY);
  }

  // 选图标：洗牌池子 → 取前 uniqueCount 个 → 每个复制 copies 份 → 再洗牌
  const shuffledPool = shuffle(TILE_POOL);
  const selectedIcons = shuffledPool.slice(0, uniqueCount);
  let tileList = [];
  for (const icon of selectedIcons) {
    for (let i = 0; i < copies; i++) {
      tileList.push(icon);
    }
  }
  tileList = shuffle(tileList);

  // 填入可玩区域
  let idx = 0;
  for (let r = 1; r <= rows; r++) {
    for (let c = 1; c <= cols; c++) {
      board[r][c] = tileList[idx++];
    }
  }

  state.board = board;

  // 确保有解
  if (!hasValidMoves(board)) {
    let attempts = 0;
    while (!hasValidMoves(board) && attempts < 200) {
      tileList = shuffle(tileList);
      idx = 0;
      for (let r = 1; r <= rows; r++) {
        for (let c = 1; c <= cols; c++) {
          board[r][c] = tileList[idx++];
        }
      }
      attempts++;
    }
    state.board = board;
  }
}

// ============================================================
// 渲染棋盘
// ============================================================
function renderBoard() {
  const { board, rows, cols, tileSize, tileGap } = state;
  DOM.boardGrid.innerHTML = '';

  // 设置 CSS 变量让样式表使用
  DOM.boardGrid.style.setProperty('--tile-size', tileSize + 'px');
  DOM.boardGrid.style.setProperty('--tile-gap', tileGap + 'px');
  DOM.boardGrid.style.gridTemplateColumns = `repeat(${cols}, ${tileSize}px)`;
  DOM.boardGrid.style.gap = tileGap + 'px';

  // 只渲染可玩区域（不含边界行/列）
  for (let r = 1; r <= rows; r++) {
    for (let c = 1; c <= cols; c++) {
      const tile = document.createElement('div');
      tile.className = 'tile';
      tile.dataset.r = r;
      tile.dataset.c = c;
      tile.style.width = tileSize + 'px';
      tile.style.height = tileSize + 'px';
      tile.style.fontSize = Math.floor(tileSize * 0.48) + 'px';

      if (board[r][c] !== EMPTY) {
        tile.textContent = board[r][c];
        tile.addEventListener('click', () => handleTileClick(r, c));
      } else {
        tile.classList.add('empty');
      }

      DOM.boardGrid.appendChild(tile);
    }
  }
}

/** 更新单个棋子的 DOM */
function updateTileDOM(r, c) {
  const tile = getTileElement(r, c);
  if (!tile) return;

  if (state.board[r][c] === EMPTY) {
    tile.textContent = '';
    tile.classList.add('empty');
    tile.classList.remove('selected', 'hint', 'removing', 'mismatch');
    // 移除事件：用新元素替换
    const newTile = tile.cloneNode(true);
    tile.parentNode.replaceChild(newTile, tile);
  } else {
    tile.textContent = state.board[r][c];
    tile.classList.remove('empty', 'selected', 'hint', 'removing', 'mismatch');
  }
}

/** 根据坐标获取 DOM 元素 */
function getTileElement(r, c) {
  return DOM.boardGrid.querySelector(`.tile[data-r="${r}"][data-c="${c}"]`);
}

// ============================================================
// 寻路系统
// ============================================================

/** 检查两点之间的直线是否为空（不含端点） */
function isLineEmpty(board, r1, c1, r2, c2) {
  if (r1 === r2 && c1 === c2) return true;

  if (r1 === r2) {
    // 水平线段
    const minC = Math.min(c1, c2);
    const maxC = Math.max(c1, c2);
    for (let c = minC + 1; c < maxC; c++) {
      if (board[r1][c] !== EMPTY) return false;
    }
    return true;
  }

  if (c1 === c2) {
    // 垂直线段
    const minR = Math.min(r1, r2);
    const maxR = Math.max(r1, r2);
    for (let r = minR + 1; r < maxR; r++) {
      if (board[r][c1] !== EMPTY) return false;
    }
    return true;
  }

  return false; // 不共线
}

/** 0 拐角：直线连接 */
function check0Turn(board, r1, c1, r2, c2) {
  if (r1 !== r2 && c1 !== c2) return null;
  if (!isLineEmpty(board, r1, c1, r2, c2)) return null;
  return [[r1, c1], [r2, c2]];
}

/** 1 拐角：L 形 */
function check1Turn(board, r1, c1, r2, c2) {
  // 拐角1：(r1, c2)
  if (board[r1][c2] === EMPTY &&
      isLineEmpty(board, r1, c1, r1, c2) &&
      isLineEmpty(board, r1, c2, r2, c2)) {
    return [[r1, c1], [r1, c2], [r2, c2]];
  }

  // 拐角2：(r2, c1)
  if (board[r2][c1] === EMPTY &&
      isLineEmpty(board, r1, c1, r2, c1) &&
      isLineEmpty(board, r2, c1, r2, c2)) {
    return [[r1, c1], [r2, c1], [r2, c2]];
  }

  return null;
}

/** 2 拐角：Z/U 形 */
function check2Turn(board, r1, c1, r2, c2) {
  const totalRows = board.length;
  const totalCols = board[0].length;

  // 逐行扫描：中间水平段在行 r
  for (let r = 0; r < totalRows; r++) {
    // 拐角 (r, c1) 必须是空或就是起点本身
    if (r !== r1 && board[r][c1] !== EMPTY) continue;
    // 拐角 (r, c2) 必须是空或就是终点本身
    if (r !== r2 && board[r][c2] !== EMPTY) continue;

    if (isLineEmpty(board, r1, c1, r, c1) &&
        isLineEmpty(board, r, c1, r, c2) &&
        isLineEmpty(board, r, c2, r2, c2)) {
      return [[r1, c1], [r, c1], [r, c2], [r2, c2]];
    }
  }

  // 逐列扫描：中间垂直段在列 c
  for (let c = 0; c < totalCols; c++) {
    if (c !== c1 && board[r1][c] !== EMPTY) continue;
    if (c !== c2 && board[r2][c] !== EMPTY) continue;

    if (isLineEmpty(board, r1, c1, r1, c) &&
        isLineEmpty(board, r1, c, r2, c) &&
        isLineEmpty(board, r2, c, r2, c2)) {
      return [[r1, c1], [r1, c], [r2, c], [r2, c2]];
    }
  }

  return null;
}

/** 主寻路函数 */
function findPath(board, r1, c1, r2, c2) {
  if (r1 === r2 && c1 === c2) return null;
  if (board[r1][c1] === EMPTY || board[r2][c2] === EMPTY) return null;
  if (board[r1][c1] !== board[r2][c2]) return null;

  let path = check0Turn(board, r1, c1, r2, c2);
  if (path) return path;

  path = check1Turn(board, r1, c1, r2, c2);
  if (path) return path;

  path = check2Turn(board, r1, c1, r2, c2);
  if (path) return path;

  return null;
}

/** 查找任意一对可连通的棋子 */
function findAnyMatch(board) {
  const totalRows = board.length;
  const totalCols = board[0].length;
  const tiles = [];

  for (let r = 0; r < totalRows; r++) {
    for (let c = 0; c < totalCols; c++) {
      if (board[r][c] !== EMPTY) {
        tiles.push({ r, c, type: board[r][c] });
      }
    }
  }

  for (let i = 0; i < tiles.length; i++) {
    for (let j = i + 1; j < tiles.length; j++) {
      if (tiles[i].type !== tiles[j].type) continue;
      const path = findPath(board, tiles[i].r, tiles[i].c, tiles[j].r, tiles[j].c);
      if (path) {
        return { a: tiles[i], b: tiles[j], path };
      }
    }
  }

  return null;
}

/** 棋盘是否有可连通的棋子对 */
function hasValidMoves(board) {
  return findAnyMatch(board) !== null;
}

// ============================================================
// 点击处理
// ============================================================
function handleTileClick(r, c) {
  // 状态守卫
  if (state.gameState !== 'IDLE' && state.gameState !== 'ONE_SELECTED') {
    return;
  }

  if (state.board[r][c] === EMPTY) return;

  // 清除提示
  clearHint();

  if (state.gameState === 'IDLE') {
    selectTile(r, c);
    state.gameState = 'ONE_SELECTED';
  } else if (state.gameState === 'ONE_SELECTED') {
    const sel = state.selectedTile;

    // 同一个棋子 → 取消选中
    if (sel.r === r && sel.c === c) {
      deselectTile();
      state.gameState = 'IDLE';
      return;
    }

    // 类型不同 → 抖动
    if (state.board[sel.r][sel.c] !== state.board[r][c]) {
      flashMismatch(sel.r, sel.c, r, c);
      deselectTile();
      state.gameState = 'IDLE';
      return;
    }

    // 同类型 → 寻路
    const path = findPath(state.board, sel.r, sel.c, r, c);

    if (!path) {
      // 无法连接 → 抖动，然后选中新棋子
      flashMismatch(sel.r, sel.c, r, c);
      deselectTile();
      selectTile(r, c);
      // 保持 ONE_SELECTED
      return;
    }

    // 可以连接！
    state.gameState = 'ANIMATING';
    deselectTile();
    processMatch(sel.r, sel.c, r, c, path);
  }
}

/** 选中棋子 */
function selectTile(r, c) {
  state.selectedTile = { r, c };
  const el = getTileElement(r, c);
  if (el) el.classList.add('selected');
}

/** 取消选中 */
function deselectTile() {
  if (state.selectedTile) {
    const el = getTileElement(state.selectedTile.r, state.selectedTile.c);
    if (el) el.classList.remove('selected');
    state.selectedTile = null;
  }
}

/** 抖动动画 */
function flashMismatch(r1, c1, r2, c2) {
  const el1 = getTileElement(r1, c1);
  const el2 = getTileElement(r2, c2);
  if (el1) {
    el1.classList.add('mismatch');
    el1.addEventListener('animationend', () => el1.classList.remove('mismatch'), { once: true });
  }
  if (el2) {
    el2.classList.add('mismatch');
    el2.addEventListener('animationend', () => el2.classList.remove('mismatch'), { once: true });
  }
}

// ============================================================
// 配对处理
// ============================================================
async function processMatch(r1, c1, r2, c2, path) {
  // 1. 画连线动画
  await drawPathAnimation(path);

  // 2. 从棋盘数据中移除
  state.board[r1][c1] = EMPTY;
  state.board[r2][c2] = EMPTY;
  state.remainingCount -= 2;
  state.matchCount++;

  // 3. 棋子消除动画
  const el1 = getTileElement(r1, c1);
  const el2 = getTileElement(r2, c2);
  if (el1) el1.classList.add('removing');
  if (el2) el2.classList.add('removing');
  await sleep(350);

  // 4. 更新 DOM
  updateTileDOM(r1, c1);
  updateTileDOM(r2, c2);

  // 5. 清除 Canvas
  clearCanvas();

  // 6. 计分
  const now = Date.now();
  if (state.lastMatchTime > 0 && (now - state.lastMatchTime) < 3000) {
    state.comboCount++;
  } else {
    state.comboCount = 1;
  }
  state.lastMatchTime = now;

  const basePoints = 100;
  const comboPoints = basePoints * state.comboCount;
  updateScore(comboPoints);

  // 飘字动画
  showScorePopup(comboPoints, r1, c1, r2, c2);

  // 7. 更新显示
  updateMovesDisplay();
  updateComboDisplay();

  // 8. 检查后续状态
  if (state.remainingCount === 0) {
    state.gameState = 'WON';
    stopTimer();
    updateButtonStates();
    saveRecord(true);
    // 时间奖励
    const timeBonus = state.timeRemaining * 5;
    updateScore(timeBonus);
    showWinScreen(timeBonus);
    return;
  }

  if (!hasValidMoves(state.board)) {
    state.gameState = 'STUCK';
    updateButtonStates();
    showStuckModal();
    return;
  }

  state.gameState = 'IDLE';
  updateButtonStates();
}

// ============================================================
// Canvas 连线动画
// ============================================================

function resizeCanvas() {
  const canvas = DOM.pathCanvas;
  const wrapper = DOM.boardWrapper;
  const dpr = window.devicePixelRatio || 1;

  canvas.width = wrapper.clientWidth * dpr;
  canvas.height = wrapper.clientHeight * dpr;
  canvas.style.width = wrapper.clientWidth + 'px';
  canvas.style.height = wrapper.clientHeight + 'px';

  const ctx = canvas.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0); // 重置变换
  ctx.scale(dpr, dpr);
}

function clearCanvas() {
  const ctx = DOM.pathCanvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  ctx.clearRect(0, 0, DOM.pathCanvas.width / dpr, DOM.pathCanvas.height / dpr);
}

/** 获取棋子中心在 boardWrapper 内的像素坐标 */
function getTileCenter(r, c) {
  const wrapperRect = DOM.boardWrapper.getBoundingClientRect();
  const gridRect = DOM.boardGrid.getBoundingClientRect();

  // 尝试获取真实 DOM 元素
  const tileEl = getTileElement(r, c);
  if (tileEl) {
    const rect = tileEl.getBoundingClientRect();
    return {
      x: rect.left + rect.width / 2 - wrapperRect.left,
      y: rect.top + rect.height / 2 - wrapperRect.top,
    };
  }

  // 虚拟边界格子：根据网格推算
  const firstTile = getTileElement(1, 1);
  if (!firstTile) return { x: 0, y: 0 };

  const tileWidth = firstTile.offsetWidth;
  const tileHeight = firstTile.offsetHeight;
  const gap = parseInt(getComputedStyle(DOM.boardGrid).gap) || 3;
  const gridLeft = gridRect.left - wrapperRect.left;
  const gridTop = gridRect.top - wrapperRect.top;

  // c=0 在网格左边外侧，c=state.cols+1 在右边外侧，以此类推
  return {
    x: gridLeft + (c - 1) * (tileWidth + gap) + tileWidth / 2,
    y: gridTop + (r - 1) * (tileHeight + gap) + tileHeight / 2,
  };
}

/** 绘制连线路径动画 */
function drawPathAnimation(path) {
  return new Promise(resolve => {
    const canvas = DOM.pathCanvas;
    const dpr = window.devicePixelRatio || 1;
    const ctx = canvas.getContext('2d');

    // 确保 Canvas 尺寸正确
    resizeCanvas();

    const points = path.map(([r, c]) => getTileCenter(r, c));

    // 计算总路径长度和各段信息
    let totalLength = 0;
    const segments = [];
    for (let i = 0; i < points.length - 1; i++) {
      const dx = points[i + 1].x - points[i].x;
      const dy = points[i + 1].y - points[i].y;
      const len = Math.sqrt(dx * dx + dy * dy);
      segments.push({
        from: points[i],
        to: points[i + 1],
        length: len,
        cumLength: totalLength,
      });
      totalLength += len;
    }

    // 在连线的起点和终点画小圆点
    const drawEndpoints = () => {
      for (const pt of [points[0], points[points.length - 1]]) {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 5, 0, Math.PI * 2);
        ctx.fillStyle = '#FFD700';
        ctx.shadowBlur = 15;
        ctx.shadowColor = 'rgba(255, 215, 0, 0.9)';
        ctx.fill();
      }
    };

    const duration = 380;
    const startTime = performance.now();

    function frame(now) {
      const elapsed = now - startTime;
      const progress = Math.min(elapsed / duration, 1);
      // ease-out 缓动
      const eased = 1 - Math.pow(1 - progress, 3);
      const drawLength = totalLength * eased;

      ctx.clearRect(0, 0, canvas.width / dpr, canvas.height / dpr);

      // 绘制已走过的路径
      ctx.strokeStyle = '#FFD700';
      ctx.lineWidth = 3.5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.shadowBlur = 14;
      ctx.shadowColor = 'rgba(255, 215, 0, 0.75)';

      ctx.beginPath();
      let accumulated = 0;
      let started = false;

      for (const seg of segments) {
        const segEnd = accumulated + seg.length;

        if (segEnd <= drawLength) {
          // 整段画完
          if (!started) {
            ctx.moveTo(seg.from.x, seg.from.y);
            started = true;
          }
          ctx.lineTo(seg.to.x, seg.to.y);
        } else if (accumulated < drawLength) {
          // 部分画
          const t = (drawLength - accumulated) / seg.length;
          const px = seg.from.x + (seg.to.x - seg.from.x) * t;
          const py = seg.from.y + (seg.to.y - seg.from.y) * t;
          if (!started) {
            ctx.moveTo(seg.from.x, seg.from.y);
            started = true;
          }
          ctx.lineTo(px, py);
          break;
        }
        accumulated = segEnd;
      }
      ctx.stroke();

      // 画端点
      if (progress > 0.1) {
        drawEndpoints();
      }

      if (progress < 1) {
        requestAnimationFrame(frame);
      } else {
        // 最后完整画一遍 + 端点
        ctx.clearRect(0, 0, canvas.width / dpr, canvas.height / dpr);
        ctx.strokeStyle = '#FFD700';
        ctx.lineWidth = 3.5;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.shadowBlur = 14;
        ctx.shadowColor = 'rgba(255, 215, 0, 0.75)';
        ctx.beginPath();
        ctx.moveTo(points[0].x, points[0].y);
        for (let i = 1; i < points.length; i++) {
          ctx.lineTo(points[i].x, points[i].y);
        }
        ctx.stroke();
        drawEndpoints();

        // 短暂停留后清除
        setTimeout(() => {
          clearCanvas();
          resolve();
        }, 180);
      }
    }

    requestAnimationFrame(frame);
  });
}

// ============================================================
// 计时器
// ============================================================
function startTimer() {
  stopTimer();
  state.timerStartReal = Date.now();
  state.timerStartGame = state.timeRemaining;

  state.timerInterval = setInterval(() => {
    const elapsed = Math.floor((Date.now() - state.timerStartReal) / 1000);
    state.timeRemaining = Math.max(0, state.timerStartGame - elapsed);
    updateTimerDisplay();

    // 少于30秒警告
    if (state.timeRemaining <= 30 && state.timeRemaining > 0) {
      DOM.timerValue.classList.add('warning');
    } else {
      DOM.timerValue.classList.remove('warning');
    }

    // 时间到
    if (state.timeRemaining <= 0) {
      stopTimer();
      if (state.gameState !== 'WON') {
        state.gameState = 'GAME_OVER';
        saveRecord(false);
        DOM.loseScore.textContent = state.score;
        showModal('overlay-gameover');
      }
    }
  }, 250);
}

function stopTimer() {
  if (state.timerInterval) {
    clearInterval(state.timerInterval);
    state.timerInterval = null;
  }
}

function updateTimerDisplay() {
  DOM.timerValue.textContent = formatTime(state.timeRemaining);
}

// ============================================================
// 开始 / 暂停 / 继续
// ============================================================

/** 开始游戏：隐藏准备层，启动计时 */
function startGame() {
  if (state.gameState !== 'READY') return;

  DOM.overlayReady.classList.add('hidden');
  state.gameState = 'IDLE';
  startTimer();
  updateButtonStates();
}

/** 暂停游戏：遮盖棋盘，暂停计时 */
function pauseGame() {
  if (state.gameState === 'READY' || state.gameState === 'PAUSED' ||
      state.gameState === 'WON' || state.gameState === 'GAME_OVER' ||
      state.gameState === 'ANIMATING') return;

  state.gameState = 'PAUSED';
  DOM.overlayPause.classList.remove('hidden');
  stopTimer();
  updateButtonStates();
}

/** 继续游戏：取消遮盖，恢复计时 */
function resumeGame() {
  if (state.gameState !== 'PAUSED') return;

  DOM.overlayPause.classList.add('hidden');
  state.gameState = 'IDLE';
  deselectTile();
  clearHint();
  // 以剩余时间为准重启计时
  state.timerStartReal = Date.now();
  state.timerStartGame = state.timeRemaining;
  state.timerInterval = setInterval(() => {
    const elapsed = Math.floor((Date.now() - state.timerStartReal) / 1000);
    state.timeRemaining = Math.max(0, state.timerStartGame - elapsed);
    updateTimerDisplay();

    if (state.timeRemaining <= 30 && state.timeRemaining > 0) {
      DOM.timerValue.classList.add('warning');
    } else {
      DOM.timerValue.classList.remove('warning');
    }

    if (state.timeRemaining <= 0) {
      stopTimer();
      if (state.gameState !== 'WON') {
        state.gameState = 'GAME_OVER';
        saveRecord(false);
        DOM.loseScore.textContent = state.score;
        showModal('overlay-gameover');
        updateButtonStates();
      }
    }
  }, 250);
  updateButtonStates();
}

/** 更新按钮可用状态 */
function updateButtonStates() {
  const playing = (state.gameState === 'IDLE' || state.gameState === 'ONE_SELECTED');
  DOM.btnStart.disabled = (state.gameState !== 'READY');
  DOM.btnPause.disabled = !playing;
}

// ============================================================
// 计分系统
// ============================================================
function updateScore(points) {
  state.score += points;
  updateScoreDisplay();
}

function updateScoreDisplay() {
  DOM.scoreValue.textContent = state.score;
}

function updateMovesDisplay() {
  DOM.movesValue.textContent = state.remainingCount;
}

function updateComboDisplay() {
  if (state.comboCount > 1) {
    DOM.comboValue.textContent = `×${state.comboCount}`;
    DOM.comboValue.style.color = 'var(--gold-light)';
  } else {
    DOM.comboValue.textContent = '-';
    DOM.comboValue.style.color = 'var(--text-primary)';
  }
}

/** 分数飘字 */
function showScorePopup(points, r1, c1, r2, c2) {
  // 在两颗棋子中间位置显示
  const p1 = getTileCenter(r1, c1);
  const p2 = getTileCenter(r2, c2);
  const wrapperRect = DOM.boardWrapper.getBoundingClientRect();

  const popup = document.createElement('div');
  popup.className = 'score-popup';
  popup.textContent = `+${points}`;
  popup.style.left = ((p1.x + p2.x) / 2) + 'px';
  popup.style.top = ((p1.y + p2.y) / 2 - 10) + 'px';

  DOM.boardWrapper.appendChild(popup);

  popup.addEventListener('animationend', () => popup.remove(), { once: true });
}

// ============================================================
// 提示系统
// ============================================================
function showHint() {
  if (state.gameState !== 'IDLE' && state.gameState !== 'ONE_SELECTED') return;
  if (state.remainingCount === 0) return;

  clearHint();
  deselectTile();
  state.gameState = 'IDLE';

  const match = findAnyMatch(state.board);
  if (!match) return;

  state.hintPair = [match.a, match.b];
  state.hintsUsed++;
  updateScore(-50); // 扣分
  showScorePopup(-50, match.a.r, match.a.c, match.b.r, match.b.c);

  const el1 = getTileElement(match.a.r, match.a.c);
  const el2 = getTileElement(match.b.r, match.b.c);
  if (el1) el1.classList.add('hint');
  if (el2) el2.classList.add('hint');

  // 3秒后自动清除
  state.hintTimeout = setTimeout(() => clearHint(), 3000);
}

function clearHint() {
  if (state.hintTimeout) {
    clearTimeout(state.hintTimeout);
    state.hintTimeout = null;
  }
  if (state.hintPair) {
    for (const { r, c } of state.hintPair) {
      const el = getTileElement(r, c);
      if (el) el.classList.remove('hint');
    }
    state.hintPair = null;
  }
}

// ============================================================
// 重排
// ============================================================
function shuffleBoard() {
  // 允许在游戏中或卡住状态下重排
  if (state.gameState !== 'IDLE' && state.gameState !== 'ONE_SELECTED' && state.gameState !== 'STUCK') return;
  if (state.remainingCount === 0) return;

  clearHint();
  deselectTile();

  const { board, rows, cols } = state;

  // 收集所有非空棋子
  const tiles = [];
  for (let r = 1; r <= rows; r++) {
    for (let c = 1; c <= cols; c++) {
      if (board[r][c] !== EMPTY) {
        tiles.push(board[r][c]);
      }
    }
  }

  // 洗牌并放回，确保有解
  let attempts = 0;
  let placed;
  do {
    placed = shuffle(tiles);
    let idx = 0;
    for (let r = 1; r <= rows; r++) {
      for (let c = 1; c <= cols; c++) {
        if (board[r][c] !== EMPTY) {
          board[r][c] = placed[idx++];
        }
      }
    }
    attempts++;
  } while (!hasValidMoves(board) && attempts < 200);

  state.shufflesUsed++;
  updateScore(-30);
  state.comboCount = 0;
  updateComboDisplay();

  // 重新渲染
  renderBoard();
  resizeCanvas();
  state.gameState = 'IDLE';
  hideModal('overlay-stuck');
}

// ============================================================
// 弹窗管理
// ============================================================
function showModal(id) {
  const el = document.getElementById(id);
  if (el) el.classList.remove('hidden');
}

function hideModal(id) {
  const el = document.getElementById(id);
  if (el) el.classList.add('hidden');
}

function hideAllModals() {
  DOM.overlayStuck.classList.add('hidden');
  DOM.overlayWin.classList.add('hidden');
  DOM.overlayGameOver.classList.add('hidden');
}

function showStuckModal() {
  showModal('overlay-stuck');
}

function showWinScreen(timeBonus) {
  DOM.winScore.textContent = state.score;
  DOM.winTimeBonus.textContent = `+${timeBonus}`;
  showModal('overlay-win');
  spawnConfetti();
}

// ============================================================
// 撒花
// ============================================================
function spawnConfetti() {
  const colors = [
    '#FFD700', '#FF6B6B', '#4CAF50', '#FF9800', '#E91E63',
    '#00BCD4', '#FFEB3B', '#9C27B0', '#FF5722', '#8BC34A',
    '#F0D060', '#C0392B', '#2196F3',
  ];

  const container = DOM.confettiContainer;
  const fragment = document.createDocumentFragment();

  for (let i = 0; i < 100; i++) {
    const piece = document.createElement('div');
    piece.className = 'confetti-piece';
    piece.style.left = Math.random() * 100 + '%';
    piece.style.backgroundColor = colors[Math.floor(Math.random() * colors.length)];
    piece.style.width = (Math.random() * 10 + 6) + 'px';
    piece.style.height = (Math.random() * 14 + 8) + 'px';
    piece.style.borderRadius = Math.random() > 0.5 ? '50%' : '2px';
    piece.style.animationDuration = (Math.random() * 2 + 2) + 's';
    piece.style.animationDelay = Math.random() * 1.5 + 's';
    piece.style.opacity = (Math.random() * 0.6 + 0.4);
    fragment.appendChild(piece);
  }

  container.appendChild(fragment);

  // 清理撒花元素
  setTimeout(() => {
    container.innerHTML = '';
  }, 4000);
}

// ============================================================
// 难度切换
// ============================================================
function updateDifficultyButtons() {
  document.querySelectorAll('.diff-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.size === state.currentSize);
  });
}

function switchDifficulty(sizeKey) {
  if (state.gameState === 'ANIMATING') return;
  initGame(sizeKey);
}

// ============================================================
// 历史记录
// ============================================================
const STORAGE_KEY = 'linkgame_records';

/** 保存一局记录 */
function saveRecord(won) {
  const cfg = CONFIG[state.currentSize];
  const totalTime = cfg.time;
  const timeUsed = totalTime - state.timeRemaining;

  const record = {
    difficulty: state.currentSize,
    difficultyLabel: cfg.label,
    score: state.score,
    timeUsed: timeUsed,
    remaining: state.remainingCount,
    won: won,
    date: new Date().toLocaleString('zh-CN'),
  };

  const records = loadRecords();
  records.unshift(record);

  // 最多保留 50 条
  if (records.length > 50) records.length = 50;

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
  } catch (e) {
    // localStorage 满了或不可用，静默失败
  }
}

/** 读取所有记录 */
function loadRecords() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    return [];
  }
}

/** 显示历史记录弹窗 */
function showHistory() {
  const records = loadRecords();
  const list = DOM.historyList;

  if (records.length === 0) {
    list.innerHTML = '<p class="history-empty">暂无记录，快去玩一局吧~</p>';
  } else {
    list.innerHTML = renderHistoryTable(records, 'all');
  }

  // 重置筛选按钮
  document.querySelectorAll('.hist-filter').forEach(b => {
    b.classList.toggle('active', b.dataset.filter === 'all');
  });

  showModal('overlay-history');
}

/** 渲染记录表格 */
function renderHistoryTable(records, filter) {
  const filtered = filter === 'all' ? records : records.filter(r => r.difficulty === filter);

  if (filtered.length === 0) {
    return '<p class="history-empty">该难度暂无记录</p>';
  }

  const rows = filtered.map((r, i) => {
    const resultClass = r.won ? 'result-win' : 'result-lose';
    const resultText = r.won ? '✅ 胜利' : '❌ 失败';
    const timeStr = formatTime(r.timeUsed);
    const remainingStr = r.won ? '-' : `${r.remaining} 个`;

    return `<tr>
      <td style="color:var(--text-secondary);font-size:11px">${i + 1}</td>
      <td>${r.difficultyLabel}</td>
      <td>${r.score}</td>
      <td>${timeStr}</td>
      <td class="${resultClass}">${resultText}</td>
      <td style="color:var(--text-secondary);font-size:11px">${r.date}</td>
    </tr>`;
  }).join('');

  return `<table class="history-table">
    <thead><tr>
      <th>#</th><th>难度</th><th>得分</th><th>用时</th><th>结果</th><th>日期</th>
    </tr></thead>
    <tbody>${rows}</tbody>
  </table>`;
}

/** 按难度筛选 */
function filterHistory(filter) {
  const records = loadRecords();
  DOM.historyList.innerHTML = records.length === 0
    ? '<p class="history-empty">暂无记录，快去玩一局吧~</p>'
    : renderHistoryTable(records, filter);

  document.querySelectorAll('.hist-filter').forEach(b => {
    b.classList.toggle('active', b.dataset.filter === filter);
  });
}

/** 清空所有记录 */
function clearHistory() {
  if (confirm('确定要清空所有历史记录吗？此操作不可撤销。')) {
    localStorage.removeItem(STORAGE_KEY);
    DOM.historyList.innerHTML = '<p class="history-empty">记录已清空</p>';
  }
}

// ============================================================
// 事件绑定
// ============================================================
function bindEvents() {
  // 开始/暂停/继续
  DOM.btnStart.addEventListener('click', startGame);
  DOM.btnPause.addEventListener('click', pauseGame);
  document.getElementById('btn-resume').addEventListener('click', resumeGame);
  document.getElementById('btn-ready-start').addEventListener('click', startGame);

  // 操作按钮
  document.getElementById('btn-hint').addEventListener('click', showHint);
  document.getElementById('btn-shuffle').addEventListener('click', shuffleBoard);
  document.getElementById('btn-restart').addEventListener('click', () => initGame(state.currentSize));
  document.getElementById('btn-history').addEventListener('click', showHistory);

  // 历史记录弹窗按钮
  document.getElementById('btn-close-history').addEventListener('click', () => hideModal('overlay-history'));
  document.getElementById('btn-clear-history').addEventListener('click', clearHistory);
  document.querySelectorAll('.hist-filter').forEach(btn => {
    btn.addEventListener('click', () => filterHistory(btn.dataset.filter));
  });

  // 难度按钮
  document.querySelectorAll('.diff-btn').forEach(btn => {
    btn.addEventListener('click', () => switchDifficulty(btn.dataset.size));
  });

  // 弹窗按钮
  document.getElementById('btn-stuck-shuffle').addEventListener('click', shuffleBoard);
  document.getElementById('btn-stuck-restart').addEventListener('click', () => {
    hideModal('overlay-stuck');
    initGame(state.currentSize);
  });
  document.getElementById('btn-win-restart').addEventListener('click', () => {
    hideAllModals();
    initGame(state.currentSize);
  });
  document.getElementById('btn-lose-restart').addEventListener('click', () => {
    hideAllModals();
    initGame(state.currentSize);
  });

  // 窗口缩放
  let resizeDebounce;
  window.addEventListener('resize', () => {
    clearTimeout(resizeDebounce);
    resizeDebounce = setTimeout(() => resizeCanvas(), 200);
  });

  // 键盘快捷键
  window.addEventListener('keydown', (e) => {
    // 在输入框中不触发快捷键
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;

    switch (e.key.toLowerCase()) {
      case 'h': showHint(); break;
      case 's': shuffleBoard(); break;
      case 'r': initGame(state.currentSize); break;
      case 'escape':
        if (state.gameState === 'PAUSED') { resumeGame(); break; }
        deselectTile();
        if (state.gameState === 'ONE_SELECTED') state.gameState = 'IDLE';
        clearHint();
        break;
      case ' ':
        e.preventDefault();
        if (state.gameState === 'READY') startGame();
        else if (state.gameState === 'PAUSED') resumeGame();
        else if (state.gameState === 'IDLE' || state.gameState === 'ONE_SELECTED') pauseGame();
        break;
    }
  });
}

// ============================================================
// 启动
// ============================================================
document.addEventListener('DOMContentLoaded', () => init());
