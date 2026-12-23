import { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';

const SIZE = 8;
const WHITE = 'white';
const BLACK = 'black';
const opponent = (color) => (color === WHITE ? BLACK : WHITE);
const keyOf = (row, col) => `${row}-${col}`;
const inside = (row, col) => row >= 0 && row < SIZE && col >= 0 && col < SIZE;
const directions = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const positionName = (row, col) => `${String.fromCharCode(65 + col)}${SIZE - row}`;
const emptyOpponentProfile = {
  version: 2, games: 0, losses: 0, draws: 0, moves: 0, captures: 0, promotions: 0,
  leftLane: 0, rightLane: 0, advances: 0, trainingLevel: 0,
};

function loadOpponentProfile() {
  try {
    const stored = window.localStorage.getItem('shashka-think-opponent-profile');
    const parsed = stored ? JSON.parse(stored) : null;
    // Old xotira g‘alabalarni ham yozgan bo‘lishi mumkin — yangi rejim noldan boshlanadi.
    return parsed?.version === emptyOpponentProfile.version ? { ...emptyOpponentProfile, ...parsed } : emptyOpponentProfile;
  } catch {
    return emptyOpponentProfile;
  }
}

function loadLastAnalysis() {
  try {
    return JSON.parse(window.localStorage.getItem('shashka-think-last-analysis') || 'null');
  } catch {
    return null;
  }
}

function loadAnalysisArchive() {
  try {
    const archive = JSON.parse(window.localStorage.getItem('shashka-think-analysis-archive') || '[]');
    return Array.isArray(archive) ? archive : [];
  } catch {
    return [];
  }
}

function makeBoard() {
  const board = Array.from({ length: SIZE }, () => Array(SIZE).fill(null));
  for (let row = 0; row < 3; row += 1) {
    for (let col = 0; col < SIZE; col += 1) if ((row + col) % 2) board[row][col] = { color: BLACK, king: false };
  }
  for (let row = 5; row < SIZE; row += 1) {
    for (let col = 0; col < SIZE; col += 1) if ((row + col) % 2) board[row][col] = { color: WHITE, king: false };
  }
  return board;
}

function cloneBoard(board) {
  return board.map((row) => row.map((piece) => (piece ? { ...piece } : null)));
}

function positionSignature(board, side) {
  let signature = side === WHITE ? 'w|' : 'b|';
  for (const row of board) {
    for (const piece of row) signature += !piece ? '.' : piece.color === WHITE ? (piece.king ? 'W' : 'w') : (piece.king ? 'B' : 'b');
  }
  return signature;
}

function movesForPiece(board, row, col, capturesOnly = false) {
  const piece = board[row][col];
  if (!piece) return [];
  const moves = [];

  if (piece.king) {
    for (const [dr, dc] of directions) {
      let r = row + dr;
      let c = col + dc;
      let jumped = null;
      while (inside(r, c)) {
        const square = board[r][c];
        if (!square) {
          if (jumped) moves.push({ to: [r, c], captures: [jumped] });
          else if (!capturesOnly) moves.push({ to: [r, c], captures: [] });
          r += dr;
          c += dc;
          continue;
        }
        if (square.color === piece.color || jumped) break;
        jumped = [r, c];
        r += dr;
        c += dc;
      }
    }
    return moves;
  }

  const forward = piece.color === WHITE ? -1 : 1;
  if (!capturesOnly) {
    for (const dc of [-1, 1]) {
      const r = row + forward;
      const c = col + dc;
      if (inside(r, c) && !board[r][c]) moves.push({ to: [r, c], captures: [] });
    }
  }
  // Oddiy dona yurishda faqat oldinga, ammo urishda ikki tomonga yuradi.
  for (const [dr, dc] of directions) {
    const middleRow = row + dr;
    const middleCol = col + dc;
    const landingRow = row + dr * 2;
    const landingCol = col + dc * 2;
    if (
      inside(landingRow, landingCol)
      && board[middleRow]?.[middleCol]
      && board[middleRow][middleCol].color !== piece.color
      && !board[landingRow][landingCol]
    ) moves.push({ to: [landingRow, landingCol], captures: [[middleRow, middleCol]] });
  }
  return moves;
}

function legalMoves(board, color, onlyFrom = null) {
  const pieces = [];
  for (let row = 0; row < SIZE; row += 1) {
    for (let col = 0; col < SIZE; col += 1) {
      if (board[row][col]?.color === color && (!onlyFrom || (row === onlyFrom[0] && col === onlyFrom[1]))) pieces.push([row, col]);
    }
  }
  // Urish majburiy, ammo 1 yoki 3 donalik turli yo‘llardan istalganini tanlash mumkin.
  const captures = pieces.flatMap(([row, col]) => movesForPiece(board, row, col, true).map((move) => ({ ...move, from: [row, col] })));
  if (captures.length) {
    // Damka uchun alohida qoida: 2+ donalik zanjir mavjud bo‘lsa, qisqa urish tanlanmaydi.
    const kingSequences = kingCaptureSequences(board, color, onlyFrom);
    const maximumKingCapture = kingSequences.length ? Math.max(...kingSequences.map((sequence) => sequence.steps.length)) : 0;
    if (maximumKingCapture >= 2) {
      const allowedFirstSteps = new Map();
      for (const sequence of kingSequences.filter((sequence) => sequence.steps.length === maximumKingCapture)) {
        const first = sequence.steps[0];
        allowedFirstSteps.set(`${first.from.join(',')}-${first.to.join(',')}`, first);
      }
      return [...allowedFirstSteps.values()];
    }
    return captures;
  }
  if (onlyFrom) return [];
  return pieces.flatMap(([row, col]) => movesForPiece(board, row, col).map((move) => ({ ...move, from: [row, col] })));
}

function kingCaptureSequences(board, color, onlyFrom = null) {
  const kings = [];
  for (let row = 0; row < SIZE; row += 1) {
    for (let col = 0; col < SIZE; col += 1) {
      if (board[row][col]?.color === color && board[row][col].king && (!onlyFrom || (row === onlyFrom[0] && col === onlyFrom[1]))) kings.push([row, col]);
    }
  }
  const explore = (position, row, col, steps) => {
    const captures = movesForPiece(position, row, col, true);
    if (!captures.length) return steps.length ? [{ steps }] : [];
    return captures.flatMap((move) => {
      const fullMove = { ...move, from: [row, col] };
      const result = applyRawMove(position, fullMove);
      return explore(result.board, move.to[0], move.to[1], [...steps, fullMove]);
    });
  };
  return kings.flatMap(([row, col]) => explore(board, row, col, []));
}

function countPieces(board, color) {
  return board.flat().filter((piece) => piece?.color === color).length;
}

function applyRawMove(board, move) {
  const next = cloneBoard(board);
  const [fromRow, fromCol] = move.from;
  const [toRow, toCol] = move.to;
  const piece = next[fromRow][fromCol];
  const wasKing = piece.king;
  next[fromRow][fromCol] = null;
  next[toRow][toCol] = piece;
  for (const [row, col] of move.captures) next[row][col] = null;
  if (
    !piece.king
    && ((piece.color === WHITE && toRow === 0) || (piece.color === BLACK && toRow === SIZE - 1))
  ) piece.king = true;
  return { board: next, promoted: !wasKing && piece.king };
}

// Bitta navbat ichidagi ketma-ket urishlar shu yerda bitta variantga yig‘iladi.
function turnOptions(board, color, onlyFrom = null) {
  const firstMoves = legalMoves(board, color, onlyFrom);
  if (!firstMoves.length) return [];
  if (!firstMoves[0].captures.length) {
    return firstMoves.map((move) => {
      const result = applyRawMove(board, move);
      return { steps: [move], board: result.board, captures: 0, promoted: result.promoted };
    });
  }

  // Urish zanjirini istalgan qadamda tugatish mumkin: 1 ta ham, 3 ta ham qonuniy.
  const expandCaptures = (currentBoard, currentSquare, steps, promoted) => {
    const nextCaptures = legalMoves(currentBoard, color, currentSquare);
    if (!nextCaptures.length) return [];
    return nextCaptures.flatMap((move) => {
      const result = applyRawMove(currentBoard, move);
      const nextSteps = [...steps, move];
      const stopHere = {
        steps: nextSteps,
        board: result.board,
        captures: nextSteps.reduce((total, step) => total + step.captures.length, 0),
        promoted: promoted || result.promoted,
      };
      return [stopHere, ...expandCaptures(result.board, move.to, nextSteps, promoted || result.promoted)];
    });
  };

  return firstMoves.flatMap((move) => {
    const result = applyRawMove(board, move);
    const firstOption = { steps: [move], board: result.board, captures: move.captures.length, promoted: result.promoted };
    return [firstOption, ...expandCaptures(result.board, move.to, [move], result.promoted)];
  });
}

function boardScore(board, color) {
  let score = 0;
  for (let row = 0; row < SIZE; row += 1) {
    for (let col = 0; col < SIZE; col += 1) {
      const piece = board[row][col];
      if (!piece) continue;
      const progress = piece.color === WHITE ? SIZE - 1 - row : row;
      const center = col >= 2 && col <= 5 && row >= 2 && row <= 5 ? 5 : 0;
      const edgeSafety = col === 0 || col === SIZE - 1 ? 3 : 0;
      // Damkaga yaqinlashgan dona va damka sezilarli ustunlikka ega.
      const promotionPressure = !piece.king && progress >= 5 ? (progress - 4) * 9 : 0;
      const value = piece.king ? 245 + center : 100 + progress * 11 + promotionPressure + center + edgeSafety;
      score += piece.color === color ? value : -value;
    }
  }
  // Ochiq zarbalar va yurish imkoniyati passiv, durangga moyil rejalarni ajratib tashlaydi.
  const ownMoves = legalMoves(board, color);
  const enemyMoves = legalMoves(board, opponent(color));
  const ownCaptures = ownMoves.reduce((total, move) => total + move.captures.length, 0);
  const enemyCaptures = enemyMoves.reduce((total, move) => total + move.captures.length, 0);
  // Raqibning 2–5 talik kombosiga yo‘l berish juda qimmat: MAX uni oldindan to‘sadi.
  const ownLongest = ownMoves.length ? Math.max(...ownMoves.map((move) => move.captures.length)) : 0;
  const enemyLongest = enemyMoves.length ? Math.max(...enemyMoves.map((move) => move.captures.length)) : 0;
  score += ownCaptures * 46 - enemyCaptures * 74;
  score += ownLongest * 38 - enemyLongest * 66;
  score += Math.min(ownMoves.length, 10) * 3 - Math.min(enemyMoves.length, 10) * 3;
  return score;
}

function quickBoardScore(board, color) {
  let score = 0;
  for (let row = 0; row < SIZE; row += 1) {
    for (let col = 0; col < SIZE; col += 1) {
      const piece = board[row][col];
      if (!piece) continue;
      const progress = piece.color === WHITE ? SIZE - 1 - row : row;
      const center = col >= 2 && col <= 5 && row >= 2 && row <= 5 ? 4 : 0;
      const promotionPressure = !piece.king && progress >= 5 ? (progress - 4) * 9 : 0;
      const value = piece.king ? 245 + center : 100 + progress * 11 + promotionPressure + center;
      score += piece.color === color ? value : -value;
    }
  }
  return score;
}

function positionKey(board, side, depth, tacticalDepth) {
  let key = `${side}|${depth}|${tacticalDepth}|`;
  for (const row of board) {
    for (const piece of row) key += !piece ? '.' : piece.color === WHITE ? (piece.king ? 'W' : 'w') : (piece.king ? 'B' : 'b');
  }
  return key;
}

function findThinkPlan(board, color, onlyFrom = null) {
  let checkedNodes = 0;
  const totalPieces = countPieces(board, WHITE) + countPieces(board, BLACK);
  // MAX rejim: dona kamaygan sari yanada chuqurroq hisoblaydi.
  const nodeLimit = totalPieces <= 10 ? 1400000 : totalPieces <= 16 ? 900000 : 600000;
  // 8 ta raqib javobigacha (16 yarim-yurish) qidirishga harakat qiladi.
  const maxDepth = totalPieces <= 10 ? 16 : totalPieces <= 16 ? 14 : 12;
  const startedAt = performance.now();
  const timeLimitMs = totalPieces <= 10 ? 6500 : totalPieces <= 16 ? 5200 : 4000;
  const root = color;
  const cache = new Map();
  let timedOut = false;
  const ordered = (options, side) => options
    .sort((a, b) => {
      const aValue = quickBoardScore(a.board, root) + a.captures * 48 + (a.promoted ? 100 : 0);
      const bValue = quickBoardScore(b.board, root) + b.captures * 48 + (b.promoted ? 100 : 0);
      return side === root ? bValue - aValue : aValue - bValue;
    })
    // Damkada ko‘p qo‘nish kataklari bo‘lsa ham kuchli variant kesilib qolmasin.
    .slice(0, 32);

  function search(position, side, depth, alpha, beta, lockedPiece = null, tacticalDepth = 2) {
    checkedNodes += 1;
    const outOfTime = checkedNodes > nodeLimit || performance.now() - startedAt > timeLimitMs;
    const cacheKey = lockedPiece ? null : positionKey(position, side, depth, tacticalDepth);
    if (cacheKey && cache.has(cacheKey)) return cache.get(cacheKey);
    if (outOfTime) {
      timedOut = true;
      return { score: boardScore(position, root), line: [] };
    }
    const options = turnOptions(position, side, lockedPiece);
    if (!options.length) return { score: side === root ? -100000 - depth : 100000 + depth, line: [] };
    const mustCapture = options[0].captures > 0;
    if (depth === 0 && (!mustCapture || tacticalDepth === 0)) {
      return { score: boardScore(position, root), line: [] };
    }
    const candidates = ordered(options, side);
    const maximizing = side === root;
    let best = { score: maximizing ? -Infinity : Infinity, line: [] };
    let cutOff = false;
    for (const option of candidates) {
      const child = search(
        option.board,
        opponent(side),
        Math.max(0, depth - 1),
        alpha,
        beta,
        null,
        depth === 0 && mustCapture ? tacticalDepth - 1 : tacticalDepth,
      );
      const candidate = { score: child.score, line: [option, ...child.line] };
      if ((maximizing && candidate.score > best.score) || (!maximizing && candidate.score < best.score)) best = candidate;
      if (maximizing) alpha = Math.max(alpha, best.score);
      else beta = Math.min(beta, best.score);
      if (beta <= alpha) {
        cutOff = true;
        break;
      }
    }
    if (cacheKey && !cutOff && !timedOut) cache.set(cacheKey, best);
    return best;
  }

  // Avval barqaror qisqa natija olinadi, keyin undan chuqurroq versiyalar topiladi.
  let result = null;
  for (let depth = 1; depth <= maxDepth; depth += 1) {
    const candidate = search(board, color, depth, -Infinity, Infinity, onlyFrom, 3);
    if (timedOut) break;
    if (candidate.line[0]) result = candidate;
  }
  return result?.line[0]
    ? { action: result.line[0], reply: result.line[1] ?? null, score: result.score }
    : null;
}

function App() {
  const [board, setBoard] = useState(makeBoard);
  const [turn, setTurn] = useState(WHITE);
  const [selected, setSelected] = useState(null);
  const [chainFrom, setChainFrom] = useState(null);
  const [chainMustContinue, setChainMustContinue] = useState(false);
  const [captured, setCaptured] = useState({ white: 0, black: 0 });
  const [winner, setWinner] = useState(null);
  const [history, setHistory] = useState([]);
  const [rotated, setRotated] = useState(false);
  const [thinkPlan, setThinkPlan] = useState(null);
  const [thinkBusy, setThinkBusy] = useState(false);
  const [autoThinkSide, setAutoThinkSide] = useState(null);
  const [thinkTrace, setThinkTrace] = useState(null);
  const [thinkQueue, setThinkQueue] = useState([]);
  const [thinkStats, setThinkStats] = useState(null);
  const [ponderBusy, setPonderBusy] = useState(false);
  const [opponentProfile, setOpponentProfile] = useState(loadOpponentProfile);
  const [matchWatch, setMatchWatch] = useState({
    moves: 0, captures: 0, promotions: 0, longestCapture: 0, leftLane: 0, rightLane: 0, advances: 0,
  });
  const [lastLesson, setLastLesson] = useState(null);
  const [gameMoves, setGameMoves] = useState([]);
  const [lastAnalysis, setLastAnalysis] = useState(loadLastAnalysis);
  const [showLastAnalysis, setShowLastAnalysis] = useState(false);
  const [reviewBusy, setReviewBusy] = useState(false);
  const [positionCounts, setPositionCounts] = useState(() => {
    const opening = makeBoard();
    return { [positionSignature(opening, WHITE)]: 1 };
  });
  const [quietKingPlies, setQuietKingPlies] = useState(0);
  const thinkRequest = useRef(0);
  const thinkWorker = useRef(null);
  const ponderWorker = useRef(null);
  const ponderPlan = useRef(null);
  const outcomeSaved = useRef(false);
  const reviewWorker = useRef(null);

  const allMoves = useMemo(() => legalMoves(board, turn, chainFrom), [board, turn, chainFrom]);
  const selectedMoves = useMemo(() => {
    if (!selected) return [];
    return allMoves.filter((move) => move.from[0] === selected[0] && move.from[1] === selected[1]);
  }, [allMoves, selected]);
  const forcedCapture = allMoves.some((move) => move.captures.length > 0);
  const thinkFirstStep = thinkPlan?.action.steps[0];
  const engineStyle = useMemo(() => ({
    antiCombo: Math.min(4, 1 + opponentProfile.trainingLevel + (opponentProfile.captures > opponentProfile.moves / 3 ? 1 : 0)),
    promotionDefense: Math.min(4, 2 + opponentProfile.trainingLevel + (opponentProfile.promotions ? 1 : 0)),
    kingDefense: Math.min(4, 1 + Math.floor(opponentProfile.losses / 2) + (opponentProfile.promotions > 1 ? 1 : 0)),
    leftLaneDefense: Math.min(4, Math.floor(opponentProfile.leftLane / 2)),
    rightLaneDefense: Math.min(4, Math.floor(opponentProfile.rightLane / 2)),
    advanceDefense: Math.min(4, Math.floor(opponentProfile.advances / 3)),
  }), [opponentProfile]);
  const observerLabel = matchWatch.promotions
    ? 'DAMKA OVCHISI'
    : matchWatch.longestCapture >= 3
      ? 'KOMBO OVCHISI'
      : matchWatch.captures > matchWatch.moves / 3
        ? 'AGRESSIV URUVCHI'
        : 'POZITSION O‘YINCHI';
  const laneName = matchWatch.leftLane > matchWatch.rightLane ? 'chap qanot' : matchWatch.rightLane > matchWatch.leftLane ? 'o‘ng qanot' : 'markaz';

  function timeForThink(side, moves) {
    const hasCapture = moves.some((move) => move.captures.length);
    if (hasCapture && moves.length === 1) return 0;
    // Oddiy yurishlar tez, kombinatsiya va endshpilda chuqurroq tahlil qilinadi.
    const base = hasCapture ? 5200 : countPieces(board, WHITE) + countPieces(board, BLACK) <= 12 ? 4400 : 2900;
    return Math.round(Math.max(900, Math.min(6000, base)));
  }

  const status = winner
    ? winner === 'draw'
      ? 'Durang — tahlil saqlandi.'
      : `${winner === WHITE ? 'Oq' : 'Qora'} g‘olib!`
    : chainFrom
      ? 'Urishni davom ettiring yoki xohlasangiz shu yerda tugating.'
      : forcedCapture
        ? 'Urish majburiy — istalgan qonuniy urish yo‘lini tanlang.'
        : `${turn === WHITE ? 'Oq' : 'Qora'} donalar yuradi.`;

  function restart() {
    if (winner && !outcomeSaved.current) recordOutcome(winner);
    outcomeSaved.current = false;
    thinkRequest.current += 1;
    thinkWorker.current?.terminate();
    thinkWorker.current = null;
    ponderWorker.current?.terminate();
    ponderWorker.current = null;
    ponderPlan.current = null;
    setBoard(makeBoard());
    setTurn(WHITE);
    setSelected(null);
    setChainFrom(null);
    setChainMustContinue(false);
    setCaptured({ white: 0, black: 0 });
    setWinner(null);
    setHistory([]);
    setThinkPlan(null);
    setThinkBusy(false);
    setAutoThinkSide(null);
    setThinkTrace(null);
    setThinkQueue([]);
    setThinkStats(null);
    setPonderBusy(false);
    setMatchWatch({ moves: 0, captures: 0, promotions: 0, longestCapture: 0, leftLane: 0, rightLane: 0, advances: 0 });
    setLastLesson(null);
    setGameMoves([]);
    setShowLastAnalysis(false);
    const opening = makeBoard();
    setPositionCounts({ [positionSignature(opening, WHITE)]: 1 });
    setQuietKingPlies(0);
  }

  function undoMove() {
    thinkRequest.current += 1;
    thinkWorker.current?.terminate();
    thinkWorker.current = null;
    ponderWorker.current?.terminate();
    ponderWorker.current = null;
    ponderPlan.current = null;
    const previous = history.at(-1);
    if (!previous) return;
    setBoard(previous.board);
    setTurn(previous.turn);
    setSelected(previous.selected);
    setChainFrom(previous.chainFrom);
    setChainMustContinue(previous.chainMustContinue || false);
    setCaptured(previous.captured);
    setWinner(previous.winner);
    setHistory((items) => items.slice(0, -1));
    setThinkPlan(null);
    setThinkBusy(false);
    setThinkTrace(null);
    setThinkQueue([]);
    setThinkStats(null);
    setPonderBusy(false);
    setPositionCounts(previous.positionCounts || { [positionSignature(previous.board, previous.turn)]: 1 });
    setQuietKingPlies(previous.quietKingPlies || 0);
    setGameMoves(previous.gameMoves || []);
  }

  function declareDraw() {
    if (winner) return;
    thinkRequest.current += 1;
    thinkWorker.current?.terminate();
    ponderWorker.current?.terminate();
    thinkWorker.current = null;
    ponderWorker.current = null;
    setThinkBusy(false);
    setPonderBusy(false);
    setThinkQueue([]);
    recordOutcome('draw');
    setWinner('draw');
  }

  function sameBoard(left, right) {
    return left.every((row, rowIndex) => row.every((piece, colIndex) => {
      const otherPiece = right[rowIndex][colIndex];
      return piece?.color === otherPiece?.color && piece?.king === otherPiece?.king;
    }));
  }

  function boardAfterSteps(source, steps) {
    return steps.reduce((position, step) => applyRawMove(position, step).board, cloneBoard(source));
  }

  function usePonderedReply() {
    const plan = ponderPlan.current;
    ponderPlan.current = null;
    if (!plan?.reply?.steps?.[0]) return false;
    const expected = boardAfterSteps(plan.base, plan.action.steps);
    if (!sameBoard(expected, board)) return false;
    setThinkStats({ depth: plan.depth, nodes: plan.nodes });
    setThinkQueue(plan.reply.steps.slice(1));
    makeMove(plan.reply.steps[0], true, plan.reply.steps.length === 1);
    return true;
  }

  function startPonder() {
    if (winner || thinkBusy || ponderBusy || ponderWorker.current || ponderPlan.current || autoThinkSide === turn) return;
    const base = cloneBoard(board);
    const worker = new Worker(new URL('./thinkWorker.js', import.meta.url), { type: 'module' });
    ponderWorker.current = worker;
    setPonderBusy(true);
    worker.onmessage = ({ data }) => {
      if (ponderWorker.current === worker) ponderWorker.current = null;
      worker.terminate();
      setPonderBusy(false);
      if (data.plan?.reply?.steps?.[0]) {
        ponderPlan.current = {
          base,
          action: data.plan.action,
          reply: data.plan.reply,
          depth: data.plan.depth,
          nodes: data.plan.nodes,
        };
      }
    };
    worker.onerror = () => {
      if (ponderWorker.current === worker) ponderWorker.current = null;
      worker.terminate();
      setPonderBusy(false);
    };
    worker.postMessage({ board: base, color: turn, onlyFrom: chainFrom, timeLimitMs: 6000, style: engineStyle });
  }

  function startThinkTurn() {
    if (winner || thinkBusy || turn !== autoThinkSide) return;
    ponderWorker.current?.terminate();
    ponderWorker.current = null;
    setPonderBusy(false);
    if (usePonderedReply()) return;
    const forcedMoves = legalMoves(board, turn, chainFrom);
    const soleCaptureResult = forcedMoves.length === 1 && forcedMoves[0].captures.length
      ? applyRawMove(board, forcedMoves[0]).board
      : null;
    const canContinueSoleCapture = soleCaptureResult
      && legalMoves(soleCaptureResult, turn, forcedMoves[0].to).some((move) => move.captures.length);
    // Faqat rostdan ham bitta yakuniy urish bo‘lsa darhol yuradi.
    if (forcedMoves.length === 1 && forcedMoves[0].captures.length && !canContinueSoleCapture) {
      setThinkStats({ depth: 0, nodes: 0 });
      makeMove(forcedMoves[0], true, true);
      return;
    }
    setSelected(null);
    setThinkBusy(true);
    const requestId = thinkRequest.current + 1;
    thinkRequest.current = requestId;
    thinkWorker.current?.terminate();
    const worker = new Worker(new URL('./thinkWorker.js', import.meta.url), { type: 'module' });
    thinkWorker.current = worker;
    worker.onmessage = ({ data }) => {
      if (thinkWorker.current === worker) thinkWorker.current = null;
      worker.terminate();
      if (thinkRequest.current !== requestId) return;
      setThinkBusy(false);
      setThinkStats(data.plan ? { depth: data.plan.depth, nodes: data.plan.nodes } : null);
      if (data.plan?.action.steps[0]) {
        // Bir urish zanjiri oldindan to‘liq topilgan: keyingi qadamlar navbat bilan o‘ynaladi.
        setThinkQueue(data.plan.action.steps.slice(1));
        makeMove(data.plan.action.steps[0], true, data.plan.action.steps.length === 1);
      }
    };
    worker.onerror = () => {
      if (thinkWorker.current === worker) thinkWorker.current = null;
      worker.terminate();
      if (thinkRequest.current === requestId) setThinkBusy(false);
    };
    worker.postMessage({
      requestId,
      board,
      color: turn,
      onlyFrom: chainFrom,
      timeLimitMs: timeForThink(turn, forcedMoves),
      style: engineStyle,
    });
  }

  function activateThink() {
    if (autoThinkSide) {
      thinkRequest.current += 1;
      thinkWorker.current?.terminate();
      thinkWorker.current = null;
      ponderWorker.current?.terminate();
      ponderWorker.current = null;
      ponderPlan.current = null;
      setAutoThinkSide(null);
      setThinkBusy(false);
      setThinkQueue([]);
      setThinkStats(null);
      setPonderBusy(false);
      return;
    }
    if (!thinkBusy) setAutoThinkSide(turn);
  }

  useEffect(() => {
    if (autoThinkSide !== turn || winner || thinkBusy) return undefined;
    if (thinkQueue.length) {
      const nextStep = thinkQueue[0];
      const isStillLegal = chainFrom
        && nextStep.from[0] === chainFrom[0]
        && nextStep.from[1] === chainFrom[1]
        && legalMoves(board, turn, chainFrom).some((move) => move.to[0] === nextStep.to[0] && move.to[1] === nextStep.to[1]);
      if (!isStillLegal) {
        setThinkQueue([]);
        return undefined;
      }
      const timer = window.setTimeout(() => {
        setThinkQueue((queue) => queue.slice(1));
        makeMove(nextStep, true);
      }, 160);
      return () => window.clearTimeout(timer);
    }
    startThinkTurn();
    return undefined;
  }, [autoThinkSide, board, chainFrom, thinkBusy, thinkQueue, turn, winner]);

  useEffect(() => {
    if (autoThinkSide && autoThinkSide !== turn && !winner && !thinkBusy && !thinkQueue.length) startPonder();
  }, [autoThinkSide, board, chainFrom, ponderBusy, thinkBusy, thinkQueue, turn, winner]);

  useEffect(() => () => {
    thinkWorker.current?.terminate();
    ponderWorker.current?.terminate();
    reviewWorker.current?.terminate();
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem('shashka-think-opponent-profile', JSON.stringify(opponentProfile));
    } catch { /* local xotira ishlamasa o‘yin davom etadi */ }
  }, [opponentProfile]);

  function recordOutcome(result, moves = gameMoves, watch = matchWatch) {
    if (outcomeSaved.current || result === autoThinkSide) return;
    outcomeSaved.current = true;
    // Faqat yutqazish yoki durangdagi ma’lumot yodda qoladi. G‘alaba — unutildi.
    const wasDraw = result === 'draw';
    const learnedLane = watch.leftLane > watch.rightLane ? 'chap qanot' : watch.rightLane > watch.leftLane ? 'o‘ng qanot' : 'markaz';
    const lesson = wasDraw
      ? `Durang sababi tahlil qilindi: raqib ${learnedLane} orqali xavf tug‘dirdi. Keyingi o‘yinda shu yo‘l oldindan yopiladi.`
      : watch.promotions
        ? `Asosiy xato: raqib damkaga chiqdi. Keyingi o‘yinda ${learnedLane}dagi damka yo‘li keskin to‘siladi.`
        : watch.longestCapture >= 2
          ? `Asosiy xato: ${watch.longestCapture} donalik raqib kombosi o‘tkazib yuborildi. Think anti-kombinatsiya himoyasini oshirdi.`
          : `Raqib ${learnedLane}dan pozitsion bosim qildi. Think shu bosimga qarshi himoya rejasini saqladi.`;
    setLastLesson(lesson);
    const analysis = {
      result,
      thinkSide: autoThinkSide,
      lesson,
      watch,
      moves,
      savedAt: new Date().toLocaleString('uz-UZ'),
      review: [],
    };
    setLastAnalysis(analysis);
    try {
      window.localStorage.setItem('shashka-think-last-analysis', JSON.stringify(analysis));
      window.localStorage.setItem('shashka-think-analysis-archive', JSON.stringify([analysis, ...loadAnalysisArchive()].slice(0, 8)));
    } catch { /* xotira ishlamasa tahlil faqat shu sahifada qoladi */ }
    if (autoThinkSide) setOpponentProfile((profile) => ({
      ...profile,
      games: profile.games + 1,
      losses: profile.losses + (wasDraw ? 0 : 1),
      draws: profile.draws + (wasDraw ? 1 : 0),
      moves: profile.moves + watch.moves,
      captures: profile.captures + watch.captures,
      promotions: profile.promotions + watch.promotions,
      leftLane: profile.leftLane + watch.leftLane,
      rightLane: profile.rightLane + watch.rightLane,
      advances: profile.advances + watch.advances,
      // Har noxush natija keyingi o‘yin anti-kombinatsiya darajasini oshiradi.
      trainingLevel: Math.min(4, profile.trainingLevel + 1),
    }));
    if (autoThinkSide) startPostGameReview(analysis);
  }

  function startPostGameReview(analysis) {
    reviewWorker.current?.terminate();
    const worker = new Worker(new URL('./thinkWorker.js', import.meta.url), { type: 'module' });
    reviewWorker.current = worker;
    setReviewBusy(true);
    worker.onmessage = ({ data }) => {
      if (reviewWorker.current === worker) reviewWorker.current = null;
      worker.terminate();
      setReviewBusy(false);
      const reviewed = { ...analysis, review: data.review || [] };
      setLastAnalysis(reviewed);
      try {
        window.localStorage.setItem('shashka-think-last-analysis', JSON.stringify(reviewed));
        const archive = loadAnalysisArchive();
        window.localStorage.setItem('shashka-think-analysis-archive', JSON.stringify([reviewed, ...archive.filter((item) => item.savedAt !== analysis.savedAt)].slice(0, 8)));
      } catch { /* xotira ishlamasa ekrandagi tahlil qoladi */ }
    };
    worker.onerror = () => {
      if (reviewWorker.current === worker) reviewWorker.current = null;
      worker.terminate();
      setReviewBusy(false);
    };
    worker.postMessage({ type: 'review', records: analysis.moves, thinkSide: analysis.thinkSide, style: engineStyle });
  }

  function chooseSquare(row, col) {
    if (winner || thinkBusy || autoThinkSide === turn) return;
    if (thinkFirstStep) {
      const isRecommendedStart = thinkFirstStep.from[0] === row && thinkFirstStep.from[1] === col;
      const isRecommendedTarget = thinkFirstStep.to[0] === row && thinkFirstStep.to[1] === col;
      setThinkPlan(null);
      if (isRecommendedTarget) {
        makeMove(thinkFirstStep);
        return;
      }
      if (isRecommendedStart) {
        setSelected(thinkFirstStep.from);
        return;
      }
    }
    const clickedPiece = board[row][col];
    const targetMove = selectedMoves.find((move) => move.to[0] === row && move.to[1] === col);

    if (targetMove) {
      makeMove(targetMove);
      return;
    }
    if (clickedPiece?.color === turn && !chainFrom) {
      const canChoose = allMoves.some((move) => move.from[0] === row && move.from[1] === col);
      setSelected(canChoose ? [row, col] : null);
      return;
    }
    if (!chainFrom) setSelected(null);
  }

  function finishCapture() {
    if (!chainFrom || winner || chainMustContinue) return;
    const nextTurn = opponent(turn);
    if (!legalMoves(board, nextTurn).length) {
      recordOutcome(turn);
      setWinner(turn);
    }
    else setTurn(nextTurn);
    setSelected(null);
    setChainFrom(null);
    setChainMustContinue(false);
    setThinkQueue([]);
  }

  function makeMove(move, fromThink = false, finishAfterCapture = false) {
    thinkRequest.current += 1;
    setThinkPlan(null);
    setThinkBusy(false);
    if (!fromThink) setThinkQueue([]);
    if (fromThink) setThinkTrace({ from: move.from, to: move.to, color: turn });
    setHistory((items) => [...items, {
      board: cloneBoard(board),
      turn,
      selected,
      chainFrom,
      chainMustContinue,
      captured: { ...captured },
      winner,
      positionCounts: { ...positionCounts },
      quietKingPlies,
      gameMoves: [...gameMoves],
    }]);
    const next = cloneBoard(board);
    const [fromRow, fromCol] = move.from;
    const [toRow, toCol] = move.to;
    const piece = next[fromRow][fromCol];
    next[fromRow][fromCol] = null;
    next[toRow][toCol] = piece;
    for (const [r, c] of move.captures) next[r][c] = null;

    // Damkaga aylangan dona shu zahoti uzoqdan urishni davom ettira oladi.
    if (
      !piece.king
      && ((piece.color === WHITE && toRow === 0) || (piece.color === BLACK && toRow === SIZE - 1))
    ) piece.king = true;
    const nextGameMoves = [...gameMoves, {
      ply: gameMoves.length + 1,
      side: turn,
      from: [fromRow, fromCol],
      to: [toRow, toCol],
      captures: move.captures.length,
      king: piece.king,
      continuation: Boolean(chainFrom),
      before: cloneBoard(board),
      after: cloneBoard(next),
    }];
    setGameMoves(nextGameMoves);
    const promoted = !board[fromRow][fromCol].king && piece.king;
    let nextWatch = matchWatch;
    if (autoThinkSide && turn !== autoThinkSide) {
      const previousRow = fromRow;
      const forwardProgress = board[fromRow][fromCol].color === WHITE ? previousRow - toRow : toRow - previousRow;
      nextWatch = {
        moves: matchWatch.moves + 1,
        captures: matchWatch.captures + move.captures.length,
        promotions: matchWatch.promotions + (promoted ? 1 : 0),
        longestCapture: Math.max(matchWatch.longestCapture, move.captures.length),
        leftLane: matchWatch.leftLane + (toCol <= 2 ? 1 : 0),
        rightLane: matchWatch.rightLane + (toCol >= 5 ? 1 : 0),
        advances: matchWatch.advances + (forwardProgress > 0 ? 1 : 0),
      };
      setMatchWatch(nextWatch);
    }
    const took = move.captures.length > 0;
    const nextCaptured = took
      ? { ...captured, [turn]: captured[turn] + move.captures.length }
      : captured;
    setBoard(next);
    setCaptured(nextCaptured);

    if (countPieces(next, opponent(turn)) === 0) {
      recordOutcome(turn, nextGameMoves, nextWatch);
      setWinner(turn);
      setSelected(null);
      setChainFrom(null);
      return;
    }

    if (took) {
      const followUps = legalMoves(next, turn, [toRow, toCol]);
      const kingMustContinue = piece.king && followUps.length > 0;
      if (followUps.length && (kingMustContinue || !finishAfterCapture)) {
        setSelected([toRow, toCol]);
        setChainFrom([toRow, toCol]);
        setChainMustContinue(kingMustContinue);
        return;
      }
    }

    const nextTurn = opponent(turn);
    const nextQuietKingPlies = !took && board[fromRow][fromCol].king ? quietKingPlies + 1 : 0;
    const nextSignature = positionSignature(next, nextTurn);
    const nextPositionCount = (positionCounts[nextSignature] || 0) + 1;
    setQuietKingPlies(nextQuietKingPlies);
    setPositionCounts((counts) => ({ ...counts, [nextSignature]: nextPositionCount }));
    // 3 marta takrorlangan holat yoki 30 ta faqat damka yurishi — durang holati.
    if (nextPositionCount >= 3 || nextQuietKingPlies >= 30) {
      recordOutcome('draw', nextGameMoves, nextWatch);
      setWinner('draw');
    } else if (!legalMoves(next, nextTurn).length) {
      recordOutcome(turn, nextGameMoves, nextWatch);
      setWinner(turn);
    }
    else setTurn(nextTurn);
    setSelected(null);
    setChainFrom(null);
    setChainMustContinue(false);
  }

  return (
    <main className="app-shell">
      <section className="game-card" aria-label="Shashka o‘yini">
        <header className="hero">
          <div>
            <p className="eyebrow">CLASSIC • INTELLEKTUAL O‘YIN</p>
            <h1>Shashka <i>Ustasi</i></h1>
          </div>
          <div className="action-group">
            <button className="tool-button" onClick={undoMove} disabled={!history.length} title="Oxirgi yurishni qaytarish"><span>↶</span> Ortga</button>
            <button className="tool-button" onClick={() => setRotated((value) => !value)} title="Taxtani 180° aylantirish"><span>⟳</span> Aylantirish</button>
            <button className="tool-button" onClick={() => setShowLastAnalysis((value) => !value)} disabled={!lastAnalysis} title="Oxirgi mag‘lubiyat yoki durang tahlili"><span>◉</span> Tahlil</button>
            <button className="tool-button draw-button" onClick={declareDraw} disabled={Boolean(winner)} title="Partiyani durang deb yakunlash"><span>½</span> Durang</button>
            <button className="restart" onClick={restart}><span>↻</span> Qayta boshlash</button>
          </div>
        </header>

        <div className="scoreboard">
          <div className={`player-card white-card ${turn === WHITE && !winner ? 'active' : ''}`}>
            <span className="mini-piece white-piece" />
            <div><b>OQ DONALAR</b><small>{turn === WHITE ? 'Hozir yuradi' : 'Navbat kutmoqda'}</small></div>
            <strong>{countPieces(board, WHITE)}</strong>
          </div>
          <div className="capture-score"><span>OLINGAN</span><b>{captured.white} : {captured.black}</b></div>
          <div className={`player-card black-card ${turn === BLACK && !winner ? 'active' : ''}`}>
            <strong>{countPieces(board, BLACK)}</strong>
            <div><b>QORA DONALAR</b><small>{turn === BLACK ? 'Hozir yuradi' : 'Navbat kutmoqda'}</small></div>
            <span className="mini-piece black-piece" />
          </div>
        </div>

        <button className={`think-button ${thinkPlan ? 'is-thinking' : ''} ${autoThinkSide ? 'is-thinking' : ''} ${thinkBusy ? 'is-calculating' : ''}`} onClick={activateThink} disabled={Boolean(winner) || thinkBusy}>
          <span className="think-mark">✦</span>
          <b>THINK MAX</b>
          <span className="think-state">{thinkBusy ? 'DEEP QIDIRUV' : ponderBusy ? 'RAQIBNING YURISHINI OLDINDAN O‘QIYAPTI' : autoThinkSide ? `AUTO ${autoThinkSide === WHITE ? 'OQ' : 'QORA'}${thinkStats?.depth ? ` • D${thinkStats.depth}` : ''} • TO‘XTATISH` : 'YOQISH: AVTO ENG KUCHLI YURISH'}</span>
          <i>{thinkBusy ? '…' : autoThinkSide ? '×' : '›'}</i>
        </button>

        <div className="board-wrap">
          <div className="board" role="grid" aria-label="Shashka taxtasi">
            {Array.from({ length: SIZE * SIZE }, (_, squareIndex) => {
              const displayRow = Math.floor(squareIndex / SIZE);
              const displayCol = squareIndex % SIZE;
              const row = rotated ? SIZE - 1 - displayRow : displayRow;
              const col = rotated ? SIZE - 1 - displayCol : displayCol;
              const piece = board[row][col];
              const isSelected = selected?.[0] === row && selected?.[1] === col;
              const move = selectedMoves.find((item) => item.to[0] === row && item.to[1] === col);
              const thinkStart = thinkFirstStep?.from[0] === row && thinkFirstStep?.from[1] === col;
              const thinkStep = thinkPlan?.action.steps.findIndex((step) => step.to[0] === row && step.to[1] === col);
              const traceFrom = thinkTrace?.from[0] === row && thinkTrace?.from[1] === col;
              const traceTo = thinkTrace?.to[0] === row && thinkTrace?.to[1] === col;
              const playable = (row + col) % 2 === 1;
              return (
                <button
                  key={keyOf(row, col)}
                  className={`square ${playable ? 'dark' : 'light'} ${isSelected ? 'selected' : ''} ${move ? 'legal' : ''} ${thinkStart ? 'think-source' : ''} ${traceFrom ? 'think-trace-from' : ''} ${traceTo ? 'think-trace-to' : ''}`}
                  onClick={() => chooseSquare(row, col)}
                  role="gridcell"
                  aria-label={`${positionName(row, col)} ${piece ? `${piece.color === WHITE ? 'oq' : 'qora'} ${piece.king ? 'damka' : 'dona'}` : 'bo‘sh'}`}
                >
                  {piece && <span className={`piece ${piece.color} ${piece.king ? 'king' : ''}`}><span className="piece-shine" />{piece.king && <span className="crown">♛</span>}</span>}
                  {move && <span className={`move-hint ${move.captures.length ? 'capture' : ''}`} />}
                  {thinkStep !== undefined && thinkStep >= 0 && <span className={`think-hint ${thinkStep ? 'later-step' : ''}`}>{thinkPlan.action.steps.length > 1 && <em>{thinkStep + 1}</em>}</span>}
                </button>
              );
            })}
          </div>
        </div>

        <div className={`status ${winner ? 'winner' : ''}`}>
          <span className="status-dot" />
          <p>{status}</p>
        </div>

        {chainFrom && !winner && (
          <div className="capture-choice">
            <span>⤢</span>
            <p><b>{chainMustContinue ? 'Damka zanjiri majburiy' : 'Urish zanjiri'}</b> {chainMustContinue ? 'Damka 2+ dona uradigan yo‘lga kirgan — zanjir tugaguncha davom etadi.' : 'Davom ettirish shart emas — 1 dona urib ham yurishni yakunlashingiz mumkin.'}</p>
            {!chainMustContinue && <button onClick={finishCapture}>Urishni tugatish</button>}
          </div>
        )}

        <section className={`observer ${winner ? 'complete' : ''}`} aria-label="Think kuzatuvchisi">
          <div className="observer-mark">◉</div>
          <div className="observer-copy">
            <div className="observer-head"><b>KUZATUVCHI</b><span>{observerLabel}</span></div>
            {winner && autoThinkSide ? (
              <p>{winner === autoThinkSide
                ? 'G‘alaba xotiraga yozilmadi — Think keyingi safar yangi raqibdek o‘ynaydi.'
                : lastLesson || 'Tahlil tayyorlanmoqda...'}</p>
            ) : autoThinkSide ? (
              <p>Raqib: {matchWatch.moves} yurish • {matchWatch.captures} urish • {matchWatch.promotions} damka • hujum: {laneName}. Think zaif tomonlarni qidirib, navbatdagi javobini oldindan tayyorlayapti.</p>
            ) : (
              <p>THINK MAX’ni yoqing — Kuzatuvchi raqibning kombolari, damkaga yo‘li va hujum uslubini yozib boradi.</p>
            )}
          </div>
          <div className="observer-level"><small>O‘RGANISH</small><b>{opponentProfile.trainingLevel}/4</b></div>
        </section>

        {showLastAnalysis && lastAnalysis && (
          <section className="last-analysis">
            <div><b>OXIRGI TAHLIL</b><small>{lastAnalysis.savedAt} • {lastAnalysis.result === 'draw' ? 'Durang' : 'Mag‘lubiyat'}</small></div>
            <p>{lastAnalysis.lesson}</p>
            {reviewBusy && <p className="review-wait">Think o‘yin tugagan holatlarni tahlil qilyapti…</p>}
            {!!lastAnalysis.review?.length && (
              <div className="critical-errors">
                <b>TOPILGAN XATOLAR</b>
                {lastAnalysis.review.map((issue, index) => (
                  <p key={`${issue.ply}-${index}`}>#{issue.ply}: {issue.message}. {issue.best && <>Think: {positionName(issue.best.from[0], issue.best.from[1])} → {positionName(issue.best.to[0], issue.best.to[1])}.</>}</p>
                ))}
              </div>
            )}
            <b className="full-game-label">TO‘LIQ O‘YIN — {lastAnalysis.moves.length} YURISH</b>
            <ol>{lastAnalysis.moves.map((move, index) => (
              <li key={`${move.side}-${index}`}>{move.side === WHITE ? 'Oq' : 'Qora'}: {positionName(move.from[0], move.from[1])} → {positionName(move.to[0], move.to[1])}{move.captures ? ` ×${move.captures}` : ''}{move.king ? ' ♛' : ''}</li>
            ))}</ol>
          </section>
        )}

        <aside className="rules">
          <div><span>↗</span><p><b>Oddiy yurish</b> dona oldinga bir katak yuradi.</p></div>
          <div><span>⤢</span><p><b>Orqaga urish</b> dona ikki tomonga uradi; urish yo‘lini siz tanlaysiz.</p></div>
          <div><span>♛</span><p><b>Uzoq damka</b> damka istalgan masofaga yuradi va ketma-ket uradi.</p></div>
        </aside>
      </section>
      <p className="footer-note">Damkaga chiqqan dona shu yurishning o‘zida uzoqdan urishni davom ettiradi.</p>
    </main>
  );
}

createRoot(document.getElementById('root')).render(<App />);
