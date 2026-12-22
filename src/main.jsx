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

// Xalqaro shashka qoidasi: urish imkoni bo‘lsa, eng ko‘p dona olinadigan yo‘l majburiy.
// Bu funksiya bitta dona shu yerdan boshlab nechta donani ketma-ket ola olishini topadi.
function maxCapturesFrom(board, color, row, col) {
  const captures = movesForPiece(board, row, col, true);
  if (!captures.length) return 0;
  return Math.max(...captures.map((move) => {
    const result = applyRawMove(board, { ...move, from: [row, col] });
    return move.captures.length + maxCapturesFrom(result.board, color, move.to[0], move.to[1]);
  }));
}

function longestCaptureMoves(board, color, captures) {
  const scored = captures.map((move) => {
    const result = applyRawMove(board, move);
    return {
      move,
      total: move.captures.length + maxCapturesFrom(result.board, color, move.to[0], move.to[1]),
    };
  });
  const maximum = Math.max(...scored.map((item) => item.total));
  return scored.filter((item) => item.total === maximum).map((item) => item.move);
}

function legalMoves(board, color, onlyFrom = null) {
  const pieces = [];
  for (let row = 0; row < SIZE; row += 1) {
    for (let col = 0; col < SIZE; col += 1) {
      if (board[row][col]?.color === color && (!onlyFrom || (row === onlyFrom[0] && col === onlyFrom[1]))) pieces.push([row, col]);
    }
  }
  const captures = pieces.flatMap(([row, col]) => movesForPiece(board, row, col, true).map((move) => ({ ...move, from: [row, col] })));
  if (captures.length) return longestCaptureMoves(board, color, captures);
  if (onlyFrom) return [];
  return pieces.flatMap(([row, col]) => movesForPiece(board, row, col).map((move) => ({ ...move, from: [row, col] })));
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

  const expandCaptures = (currentBoard, currentSquare, steps, promoted) => {
    const nextCaptures = legalMoves(currentBoard, color, currentSquare);
    if (!nextCaptures.length) return [{
      steps,
      board: currentBoard,
      captures: steps.reduce((total, step) => total + step.captures.length, 0),
      promoted,
    }];
    return nextCaptures.flatMap((move) => {
      const result = applyRawMove(currentBoard, move);
      return expandCaptures(result.board, move.to, [...steps, move], promoted || result.promoted);
    });
  };

  return firstMoves.flatMap((move) => {
    const result = applyRawMove(board, move);
    return expandCaptures(result.board, move.to, [move], result.promoted);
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
  const [captured, setCaptured] = useState({ white: 0, black: 0 });
  const [winner, setWinner] = useState(null);
  const [history, setHistory] = useState([]);
  const [rotated, setRotated] = useState(false);
  const [thinkPlan, setThinkPlan] = useState(null);
  const [thinkBusy, setThinkBusy] = useState(false);
  const [autoThinkSide, setAutoThinkSide] = useState(null);
  const [thinkTrace, setThinkTrace] = useState(null);
  const [thinkQueue, setThinkQueue] = useState([]);
  const thinkRequest = useRef(0);

  const allMoves = useMemo(() => legalMoves(board, turn, chainFrom), [board, turn, chainFrom]);
  const selectedMoves = useMemo(() => {
    if (!selected) return [];
    return allMoves.filter((move) => move.from[0] === selected[0] && move.from[1] === selected[1]);
  }, [allMoves, selected]);
  const forcedCapture = allMoves.some((move) => move.captures.length > 0);
  const thinkFirstStep = thinkPlan?.action.steps[0];

  const status = winner
    ? `${winner === WHITE ? 'Oq' : 'Qora'} g‘olib!`
    : chainFrom
      ? 'Urishni davom ettiring — shu dona yana ura oladi.'
      : forcedCapture
        ? 'Eng ko‘p donani urish majburiy.'
        : `${turn === WHITE ? 'Oq' : 'Qora'} donalar yuradi.`;

  function restart() {
    thinkRequest.current += 1;
    setBoard(makeBoard());
    setTurn(WHITE);
    setSelected(null);
    setChainFrom(null);
    setCaptured({ white: 0, black: 0 });
    setWinner(null);
    setHistory([]);
    setThinkPlan(null);
    setThinkBusy(false);
    setAutoThinkSide(null);
    setThinkTrace(null);
    setThinkQueue([]);
  }

  function undoMove() {
    thinkRequest.current += 1;
    const previous = history.at(-1);
    if (!previous) return;
    setBoard(previous.board);
    setTurn(previous.turn);
    setSelected(previous.selected);
    setChainFrom(previous.chainFrom);
    setCaptured(previous.captured);
    setWinner(previous.winner);
    setHistory((items) => items.slice(0, -1));
    setThinkPlan(null);
    setThinkBusy(false);
    setThinkTrace(null);
    setThinkQueue([]);
  }

  function startThinkTurn() {
    if (winner || thinkBusy || turn !== autoThinkSide) return;
    setSelected(null);
    setThinkBusy(true);
    const requestId = thinkRequest.current + 1;
    thinkRequest.current = requestId;
    window.setTimeout(() => {
      const plan = findThinkPlan(board, turn, chainFrom);
      if (thinkRequest.current === requestId) {
        setThinkBusy(false);
        if (plan?.action.steps[0]) {
          // Bir urish zanjiri oldindan to‘liq topilgan: keyingi qadamlar navbat bilan o‘ynaladi.
          setThinkQueue(plan.action.steps.slice(1));
          makeMove(plan.action.steps[0], true);
        }
      }
    }, 20);
  }

  function activateThink() {
    if (autoThinkSide) {
      thinkRequest.current += 1;
      setAutoThinkSide(null);
      setThinkBusy(false);
      setThinkQueue([]);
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
      }, 430);
      return () => window.clearTimeout(timer);
    }
    startThinkTurn();
    return undefined;
  }, [autoThinkSide, board, chainFrom, thinkBusy, thinkQueue, turn, winner]);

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

  function makeMove(move, fromThink = false) {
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
      captured: { ...captured },
      winner,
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
    const took = move.captures.length > 0;
    const nextCaptured = took
      ? { ...captured, [turn]: captured[turn] + move.captures.length }
      : captured;
    setBoard(next);
    setCaptured(nextCaptured);

    if (countPieces(next, opponent(turn)) === 0) {
      setWinner(turn);
      setSelected(null);
      setChainFrom(null);
      return;
    }

    if (took) {
      const followUps = legalMoves(next, turn, [toRow, toCol]);
      if (followUps.length) {
        setSelected([toRow, toCol]);
        setChainFrom([toRow, toCol]);
        return;
      }
    }

    const nextTurn = opponent(turn);
    if (!legalMoves(next, nextTurn).length) setWinner(turn);
    else setTurn(nextTurn);
    setSelected(null);
    setChainFrom(null);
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
          <span className="think-state">{thinkBusy ? 'RAQIBNING JAVOBINI HISOBLAYAPTI' : autoThinkSide ? `AUTO ${autoThinkSide === WHITE ? 'OQ' : 'QORA'} • TO‘XTATISH` : 'YOQISH: AVTO ENG KUCHLI YURISH'}</span>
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

        <aside className="rules">
          <div><span>↗</span><p><b>Oddiy yurish</b> dona oldinga bir katak yuradi.</p></div>
          <div><span>⤢</span><p><b>Orqaga + maksimal</b> dona ikki tomonga uradi; eng uzun yo‘l majburiy.</p></div>
          <div><span>♛</span><p><b>Uzoq damka</b> damka istalgan masofaga yuradi va ketma-ket uradi.</p></div>
        </aside>
      </section>
      <p className="footer-note">Damkaga chiqqan dona shu yurishning o‘zida uzoqdan urishni davom ettiradi.</p>
    </main>
  );
}

createRoot(document.getElementById('root')).render(<App />);
