const BOARD_SIZE = 10;
const BLOCK_GRID_SIZE = 3;
const BLOCK_POOL_SIZE = 8;
const TRAY_SIZE = 3;

const boardEl = document.getElementById("board");
const traySlotEls = Array.from(document.querySelectorAll(".tray-slot"));
const scoreEl = document.getElementById("score");
const gameOverModalEl = document.getElementById("game-over-modal");
const finalScoreEl = document.getElementById("final-score");
const restartBtnEl = document.getElementById("restart-btn");

const board = Array.from({ length: BOARD_SIZE }, () => Array(BOARD_SIZE).fill(0));

let blockPool = [];
let trayBlocks = [];
let selectedTrayIndex = null;
let isDraggingBlock = false;
let dragStartInfo = null;
let dragBlockIndex = null;
let dragPreviewEl = null;
let previewCells = [];
let ignoreClickOnce = false;
let isLineClearAnimating = false;
let score = 0;
let comboCount = 0;
let isGameOver = false;

console.log("Initial board state:", board);

// 3x3 블록 원본 배열을 무작위로 생성한다.
function generateRandomBlockGrid() {
  const grid = Array.from({ length: BLOCK_GRID_SIZE }, () =>
    Array.from({ length: BLOCK_GRID_SIZE }, () => (Math.random() < 0.45 ? 1 : 0)),
  );

  const filledCount = grid.flat().reduce((sum, value) => sum + value, 0);

  // 전부 0이면 유효한 도형 판단이 불가능하므로 임의의 한 칸을 채운다.
  if (filledCount === 0) {
    const randomRow = Math.floor(Math.random() * BLOCK_GRID_SIZE);
    const randomCol = Math.floor(Math.random() * BLOCK_GRID_SIZE);
    grid[randomRow][randomCol] = 1;
  }

  return grid;
}

// 도형을 최소 경계 박스로 잘라 동일 모양 비교를 쉽게 만든다.
function normalizeBlockGrid(grid) {
  const filledCells = [];

  for (let row = 0; row < grid.length; row += 1) {
    for (let col = 0; col < grid[row].length; col += 1) {
      if (grid[row][col] === 1) {
        filledCells.push([row, col]);
      }
    }
  }

  if (filledCells.length === 0) {
    return [[0]];
  }

  const rowValues = filledCells.map(([row]) => row);
  const colValues = filledCells.map(([, col]) => col);
  const minRow = Math.min(...rowValues);
  const maxRow = Math.max(...rowValues);
  const minCol = Math.min(...colValues);
  const maxCol = Math.max(...colValues);

  const normalized = [];
  for (let row = minRow; row <= maxRow; row += 1) {
    const currentRow = [];
    for (let col = minCol; col <= maxCol; col += 1) {
      currentRow.push(grid[row][col]);
    }
    normalized.push(currentRow);
  }

  return normalized;
}

// 상하좌우 인접 기준으로 도형이 한 덩어리인지 검사한다.
function isConnectedBlock(grid) {
  const filledCells = [];

  for (let row = 0; row < grid.length; row += 1) {
    for (let col = 0; col < grid[row].length; col += 1) {
      if (grid[row][col] === 1) {
        filledCells.push([row, col]);
      }
    }
  }

  if (filledCells.length === 0) {
    return false;
  }

  const visited = new Set();
  const queue = [filledCells[0]];
  const directions = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  while (queue.length > 0) {
    const [row, col] = queue.shift();
    const key = `${row},${col}`;

    if (visited.has(key)) {
      continue;
    }

    visited.add(key);

    directions.forEach(([dr, dc]) => {
      const nextRow = row + dr;
      const nextCol = col + dc;

      if (
        nextRow >= 0 &&
        nextRow < grid.length &&
        nextCol >= 0 &&
        nextCol < grid[nextRow].length &&
        grid[nextRow][nextCol] === 1
      ) {
        const nextKey = `${nextRow},${nextCol}`;
        if (!visited.has(nextKey)) {
          queue.push([nextRow, nextCol]);
        }
      }
    });
  }

  return visited.size === filledCells.length;
}

function getFilledCellCount(grid) {
  return grid.flat().reduce((sum, value) => sum + value, 0);
}

// 도형이 차지하는 실제 가로/세로 길이를 계산한다.
function getBlockDimensions(grid) {
  const normalized = normalizeBlockGrid(grid);
  return {
    width: normalized[0].length,
    height: normalized.length,
  };
}

function isSingleCellBlock(grid) {
  return getFilledCellCount(grid) === 1;
}

function getBlockSignature(grid) {
  const normalized = normalizeBlockGrid(grid);
  return normalized.map((row) => row.join("")).join("|");
}

function hasRequiredDimensions(pool) {
  const widthSet = new Set();
  const heightSet = new Set();

  pool.forEach((block) => {
    const { width, height } = getBlockDimensions(block);
    widthSet.add(width);
    heightSet.add(height);
  });

  return [1, 2, 3].every((size) => widthSet.has(size) && heightSet.has(size));
}

// 8종 고유 블록 풀을 제약 조건에 맞춰 생성한다.
function generateBlockPool() {
  let restartCount = 0;

  while (restartCount < 400) {
    const pool = [];
    const signatureSet = new Set();
    let attemptCount = 0;

    while (pool.length < BLOCK_POOL_SIZE && attemptCount < 5000) {
      attemptCount += 1;

      const candidate = generateRandomBlockGrid();

      if (!isConnectedBlock(candidate)) {
        continue;
      }

      if (isSingleCellBlock(candidate)) {
        continue;
      }

      const signature = getBlockSignature(candidate);
      if (signatureSet.has(signature)) {
        continue;
      }

      signatureSet.add(signature);
      pool.push(normalizeBlockGrid(candidate));
    }

    if (pool.length === BLOCK_POOL_SIZE && hasRequiredDimensions(pool)) {
      return pool;
    }

    restartCount += 1;
  }

  throw new Error("블록 풀 생성에 실패했습니다. 제약 조건을 확인하세요.");
}

function cloneBlockGrid(grid) {
  return grid.map((row) => [...row]);
}

// 2차원 배열을 시계 방향으로 90도 회전한다.
function rotateGrid90Clockwise(grid) {
  const height = grid.length;
  const width = grid[0].length;
  const rotated = Array.from({ length: width }, () => Array(height).fill(0));

  for (let row = 0; row < height; row += 1) {
    for (let col = 0; col < width; col += 1) {
      rotated[col][height - 1 - row] = grid[row][col];
    }
  }

  return rotated;
}

// 2차원 배열을 반시계 방향으로 90도 회전한다.
function rotateGrid90CounterClockwise(grid) {
  const height = grid.length;
  const width = grid[0].length;
  const rotated = Array.from({ length: width }, () => Array(height).fill(0));

  for (let row = 0; row < height; row += 1) {
    for (let col = 0; col < width; col += 1) {
      rotated[width - 1 - col][row] = grid[row][col];
    }
  }

  return rotated;
}

function getRandomItem(array) {
  return array[Math.floor(Math.random() * array.length)];
}

// 8종 블록 풀에서 무작위 3개를 뽑아 트레이 데이터로 만든다.
function createTrayBlocksFromPool(pool) {
  return Array.from({ length: TRAY_SIZE }, (_, index) => ({
    id: `${Date.now()}-${index}-${Math.random().toString(16).slice(2)}`,
    grid: cloneBlockGrid(getRandomItem(pool)),
    hasRotated: false,
  }));
}

function createMiniBlockElement(block) {
  const container = document.createElement("div");
  container.className = "mini-block";
  container.style.gridTemplateColumns = `repeat(${block.grid[0].length}, 1fr)`;

  block.grid.forEach((row) => {
    row.forEach((cellValue) => {
      const cell = document.createElement("div");
      cell.className = `mini-cell ${cellValue === 1 ? "filled" : "empty"}`;
      container.appendChild(cell);
    });
  });

  return container;
}

function createDragPreviewElement(block) {
  const preview = document.createElement("div");
  preview.className = "drag-preview";
  preview.style.gridTemplateColumns = `repeat(${block.grid[0].length}, 1fr)`;

  block.grid.forEach((row) => {
    row.forEach((cellValue) => {
      const cell = document.createElement("div");
      cell.className = `drag-preview-cell ${cellValue === 1 ? "filled" : "empty"}`;
      preview.appendChild(cell);
    });
  });

  return preview;
}

// 트레이를 화면에 다시 그리면서 선택 상태를 반영한다.
function renderTray() {
  traySlotEls.forEach((slotEl, index) => {
    const block = trayBlocks[index];
    slotEl.innerHTML = "";
    slotEl.classList.remove("active");
    slotEl.classList.remove("rotated");

    if (!block) {
      return;
    }

    if (selectedTrayIndex === index) {
      slotEl.classList.add("active");
    }

    if (block.hasRotated) {
      slotEl.classList.add("rotated");
    }

    slotEl.appendChild(createMiniBlockElement(block));
  });
}

function updateScore(points) {
  score += points;
  scoreEl.textContent = String(score);
}

function resetScore() {
  score = 0;
  comboCount = 0;
  scoreEl.textContent = "0";
}

function showGameOverModal() {
  isGameOver = true;
  finalScoreEl.textContent = String(score);
  gameOverModalEl.classList.remove("hidden");
}

function hideGameOverModal() {
  gameOverModalEl.classList.add("hidden");
}

function rotateSelectedBlockIfAllowed(index, direction = "cw") {
  const block = trayBlocks[index];
  if (!block || block.hasRotated) {
    return;
  }

  block.grid = direction === "ccw" ? rotateGrid90CounterClockwise(block.grid) : rotateGrid90Clockwise(block.grid);
  block.hasRotated = true;
}

function rotateSelectedBlockByKey(direction) {
  if (selectedTrayIndex === null) {
    return;
  }

  rotateSelectedBlockIfAllowed(selectedTrayIndex, direction);
  renderTray();
}

function clearBoardPreview() {
  previewCells.forEach(({ row, col }) => {
    const selector = `.cell[data-row="${row}"][data-col="${col}"]`;
    const cellEl = boardEl.querySelector(selector);
    if (cellEl) {
      cellEl.classList.remove("shadow");
    }
  });

  previewCells = [];
}

// 마우스 화면 좌표를 보드 좌표(row, col)로 변환한다.
function getBoardPositionFromMouse(clientX, clientY) {
  const hoveredEl = document.elementFromPoint(clientX, clientY);
  const cellEl = hoveredEl?.closest(".cell");

  if (!cellEl || !boardEl.contains(cellEl)) {
    return null;
  }

  return {
    row: Number(cellEl.dataset.row),
    col: Number(cellEl.dataset.col),
  };
}

// 보드 경계/충돌을 검사해 배치 가능 여부를 판단한다.
function checkCollision(targetBoard, blockGrid, startRow, startCol) {
  for (let row = 0; row < blockGrid.length; row += 1) {
    for (let col = 0; col < blockGrid[row].length; col += 1) {
      if (blockGrid[row][col] !== 1) {
        continue;
      }

      const boardRow = startRow + row;
      const boardCol = startCol + col;

      if (
        boardRow < 0 ||
        boardRow >= BOARD_SIZE ||
        boardCol < 0 ||
        boardCol >= BOARD_SIZE ||
        targetBoard[boardRow][boardCol] === 1
      ) {
        return true;
      }
    }
  }

  return false;
}

function placeBlockOnBoard(targetBoard, blockGrid, startRow, startCol) {
  for (let row = 0; row < blockGrid.length; row += 1) {
    for (let col = 0; col < blockGrid[row].length; col += 1) {
      if (blockGrid[row][col] !== 1) {
        continue;
      }

      const boardRow = startRow + row;
      const boardCol = startCol + col;
      targetBoard[boardRow][boardCol] = 1;
    }
  }
}

function getCompletedLines(targetBoard) {
  const completedRows = [];
  const completedCols = [];

  for (let row = 0; row < BOARD_SIZE; row += 1) {
    if (targetBoard[row].every((cellValue) => cellValue === 1)) {
      completedRows.push(row);
    }
  }

  for (let col = 0; col < BOARD_SIZE; col += 1) {
    let isComplete = true;

    for (let row = 0; row < BOARD_SIZE; row += 1) {
      if (targetBoard[row][col] !== 1) {
        isComplete = false;
        break;
      }
    }

    if (isComplete) {
      completedCols.push(col);
    }
  }

  return { completedRows, completedCols };
}

function animateAndClearLines(completedRows, completedCols, onComplete) {
  if (completedRows.length === 0 && completedCols.length === 0) {
    if (onComplete) {
      onComplete();
    }
    return;
  }

  isLineClearAnimating = true;

  completedRows.forEach((row) => {
    for (let col = 0; col < BOARD_SIZE; col += 1) {
      const selector = `.cell[data-row="${row}"][data-col="${col}"]`;
      const cellEl = boardEl.querySelector(selector);
      if (cellEl) {
        cellEl.classList.add("line-clear");
      }
    }
  });

  completedCols.forEach((col) => {
    for (let row = 0; row < BOARD_SIZE; row += 1) {
      const selector = `.cell[data-row="${row}"][data-col="${col}"]`;
      const cellEl = boardEl.querySelector(selector);
      if (cellEl) {
        cellEl.classList.add("line-clear");
      }
    }
  });

  window.setTimeout(() => {
    completedRows.forEach((row) => {
      for (let col = 0; col < BOARD_SIZE; col += 1) {
        board[row][col] = 0;
      }
    });

    completedCols.forEach((col) => {
      for (let row = 0; row < BOARD_SIZE; row += 1) {
        board[row][col] = 0;
      }
    });

    renderBoard();
    isLineClearAnimating = false;

    if (onComplete) {
      onComplete();
    }
  }, 220);
}

function refillTrayIfNeeded() {
  const hasAnyBlock = trayBlocks.some((block) => Boolean(block));
  if (hasAnyBlock) {
    return;
  }

  trayBlocks = createTrayBlocksFromPool(blockPool);
}

function canPlaceBlockAnywhere(targetBoard, blockGrid) {
  for (let row = 0; row < BOARD_SIZE; row += 1) {
    for (let col = 0; col < BOARD_SIZE; col += 1) {
      if (!checkCollision(targetBoard, blockGrid, row, col)) {
        return true;
      }
    }
  }

  return false;
}

function hasAnyPlaceableTrayBlock() {
  const activeBlocks = trayBlocks.filter((block) => Boolean(block));
  if (activeBlocks.length === 0) {
    return false;
  }

  return activeBlocks.some((block) => canPlaceBlockAnywhere(board, block.grid));
}

function evaluateGameOver() {
  if (isGameOver) {
    return;
  }

  if (!hasAnyPlaceableTrayBlock()) {
    showGameOverModal();
  }
}

function resetBoardState() {
  for (let row = 0; row < BOARD_SIZE; row += 1) {
    for (let col = 0; col < BOARD_SIZE; col += 1) {
      board[row][col] = 0;
    }
  }
}

function restartGame() {
  hideGameOverModal();

  isGameOver = false;
  isDraggingBlock = false;
  dragStartInfo = null;
  dragBlockIndex = null;
  ignoreClickOnce = false;
  isLineClearAnimating = false;
  selectedTrayIndex = null;

  if (dragPreviewEl) {
    dragPreviewEl.remove();
    dragPreviewEl = null;
  }

  clearBoardPreview();
  resetBoardState();
  resetScore();

  blockPool = generateBlockPool();
  trayBlocks = createTrayBlocksFromPool(blockPool);

  renderBoard();
  renderTray();
}

function tryPlaceDraggedBlock(clientX, clientY) {
  if (isGameOver) {
    return false;
  }

  if (dragBlockIndex === null || !trayBlocks[dragBlockIndex]) {
    return false;
  }

  const hoveredPos = getBoardPositionFromMouse(clientX, clientY);
  if (!hoveredPos) {
    return false;
  }

  const block = trayBlocks[dragBlockIndex];
  const hasCollision = checkCollision(board, block.grid, hoveredPos.row, hoveredPos.col);
  if (hasCollision) {
    return false;
  }

  placeBlockOnBoard(board, block.grid, hoveredPos.row, hoveredPos.col);
  updateScore(getFilledCellCount(block.grid) * 10);
  trayBlocks[dragBlockIndex] = null;

  if (selectedTrayIndex === dragBlockIndex) {
    selectedTrayIndex = null;
  }

  renderBoard();

  const { completedRows, completedCols } = getCompletedLines(board);
  const clearedLineCount = completedRows.length + completedCols.length;

  if (clearedLineCount > 0) {
    comboCount += 1;
    updateScore(clearedLineCount * 100 * comboCount);
  } else {
    comboCount = 0;
  }

  animateAndClearLines(completedRows, completedCols, () => {
    refillTrayIfNeeded();
    renderTray();
    evaluateGameOver();
  });

  return true;
}

function applyBoardPreview(blockGrid, startRow, startCol) {
  clearBoardPreview();

  for (let row = 0; row < blockGrid.length; row += 1) {
    for (let col = 0; col < blockGrid[row].length; col += 1) {
      if (blockGrid[row][col] !== 1) {
        continue;
      }

      const boardRow = startRow + row;
      const boardCol = startCol + col;
      const selector = `.cell[data-row="${boardRow}"][data-col="${boardCol}"]`;
      const cellEl = boardEl.querySelector(selector);

      if (cellEl) {
        cellEl.classList.add("shadow");
        previewCells.push({ row: boardRow, col: boardCol });
      }
    }
  }
}

function beginDrag(blockIndex, event) {
  const block = trayBlocks[blockIndex];
  if (!block) {
    return;
  }

  isDraggingBlock = true;
  dragBlockIndex = blockIndex;
  dragPreviewEl = createDragPreviewElement(block);
  document.body.appendChild(dragPreviewEl);
  updateDragPreviewPosition(event.clientX, event.clientY);
}

function updateDragPreviewPosition(clientX, clientY) {
  if (!dragPreviewEl) {
    return;
  }

  dragPreviewEl.style.left = `${clientX + 12}px`;
  dragPreviewEl.style.top = `${clientY + 12}px`;
}

function endDrag() {
  if (dragPreviewEl) {
    dragPreviewEl.remove();
    dragPreviewEl = null;
  }

  clearBoardPreview();
  isDraggingBlock = false;
  dragBlockIndex = null;
  dragStartInfo = null;
}

function updateBoardPreviewByMouse(clientX, clientY) {
  if (dragBlockIndex === null || !trayBlocks[dragBlockIndex]) {
    clearBoardPreview();
    return;
  }

  const hoveredPos = getBoardPositionFromMouse(clientX, clientY);
  if (!hoveredPos) {
    clearBoardPreview();
    return;
  }

  const blockGrid = trayBlocks[dragBlockIndex].grid;
  const hasCollision = checkCollision(board, blockGrid, hoveredPos.row, hoveredPos.col);

  // 배치 가능한 경우에만 그림자 미리보기를 보여준다.
  if (!hasCollision) {
    applyBoardPreview(blockGrid, hoveredPos.row, hoveredPos.col);
    return;
  }

  clearBoardPreview();
}

function setupGlobalDragEvents() {
  window.addEventListener("mousemove", (event) => {
    if (isGameOver) {
      return;
    }

    if (isLineClearAnimating) {
      return;
    }

    if (dragStartInfo && !isDraggingBlock) {
      const deltaX = Math.abs(event.clientX - dragStartInfo.startX);
      const deltaY = Math.abs(event.clientY - dragStartInfo.startY);

      if (deltaX > 4 || deltaY > 4) {
        beginDrag(dragStartInfo.blockIndex, event);
      }
    }

    if (!isDraggingBlock) {
      return;
    }

    updateDragPreviewPosition(event.clientX, event.clientY);
    updateBoardPreviewByMouse(event.clientX, event.clientY);
  });

  window.addEventListener("mouseup", (event) => {
    if (isDraggingBlock) {
      ignoreClickOnce = true;
      tryPlaceDraggedBlock(event.clientX, event.clientY);
      endDrag();
      return;
    }

    dragStartInfo = null;
  });
}

function setupTrayEvents() {
  traySlotEls.forEach((slotEl) => {
    slotEl.addEventListener("mousedown", (event) => {
      if (isGameOver) {
        return;
      }

      if (isLineClearAnimating) {
        return;
      }

      const clickedIndex = Number(slotEl.dataset.slot);
      if (!trayBlocks[clickedIndex]) {
        return;
      }

      // 한 번 누르면 즉시 선택되고 바로 드래그를 시작할 수 있게 한다.
      selectedTrayIndex = clickedIndex;
      renderTray();

      dragStartInfo = {
        blockIndex: clickedIndex,
        startX: event.clientX,
        startY: event.clientY,
      };
    });

    slotEl.addEventListener("click", () => {
      if (isGameOver) {
        return;
      }

      if (isLineClearAnimating) {
        return;
      }

      if (ignoreClickOnce) {
        ignoreClickOnce = false;
        return;
      }

      const clickedIndex = Number(slotEl.dataset.slot);

      if (!trayBlocks[clickedIndex]) {
        return;
      }

      selectedTrayIndex = clickedIndex;

      renderTray();
    });
  });
}

function setupKeyboardEvents() {
  window.addEventListener("keydown", (event) => {
    if (isGameOver || isLineClearAnimating || isDraggingBlock) {
      return;
    }

    const code = event.code;
    const key = event.key.toLowerCase();

    // 한글 입력 상태에서도 동작하도록 물리 키 코드 기준으로 처리한다.
    if (code === "KeyE" || key === "e") {
      event.preventDefault();
      rotateSelectedBlockByKey("cw");
      return;
    }

    if (code === "KeyQ" || key === "q") {
      event.preventDefault();
      rotateSelectedBlockByKey("ccw");
    }
  });
}

function renderBoard() {
  boardEl.innerHTML = "";

  for (let row = 0; row < BOARD_SIZE; row += 1) {
    for (let col = 0; col < BOARD_SIZE; col += 1) {
      const cell = document.createElement("div");
      cell.className = "cell";

      if (board[row][col] === 1) {
        cell.classList.add("filled");
      }

      cell.dataset.row = String(row);
      cell.dataset.col = String(col);
      boardEl.appendChild(cell);
    }
  }
}

function setupGameEvents() {
  setupTrayEvents();
  setupGlobalDragEvents();
  setupKeyboardEvents();
  restartBtnEl.addEventListener("click", restartGame);
}

function initializeGame() {
  blockPool = generateBlockPool();
  trayBlocks = createTrayBlocksFromPool(blockPool);

  renderBoard();
  renderTray();
  evaluateGameOver();
}

setupGameEvents();
initializeGame();

console.log("Generated block pool (8 types):", blockPool);
console.log("Initial tray blocks:", trayBlocks);
