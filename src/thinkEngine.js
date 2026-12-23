// THINK MAX worker engine. Numeric 64-square board keeps deep searches fast.
const SIZE = 8;
const WHITE = 'white';
const BLACK = 'black';
const dirs = [-9, -7, 7, 9];
const other = (side) => (side === WHITE ? BLACK : WHITE);
const rowOf = (square) => Math.floor(square / SIZE);
const colOf = (square) => square % SIZE;
const inside = (row, col) => row >= 0 && row < SIZE && col >= 0 && col < SIZE;
const isWhite = (piece) => piece > 0;
const isKing = (piece) => Math.abs(piece) === 2;
const sameSide = (piece, side) => piece && (side === WHITE ? isWhite(piece) : !isWhite(piece));

function pack(board) {
  const packed = new Int8Array(64);
  for (let row = 0; row < SIZE; row += 1) {
    for (let col = 0; col < SIZE; col += 1) {
      const piece = board[row][col];
      packed[row * SIZE + col] = !piece ? 0 : piece.color === WHITE ? (piece.king ? 2 : 1) : (piece.king ? -2 : -1);
    }
  }
  return packed;
}

function visualStep(step) {
  return {
    from: [rowOf(step.from), colOf(step.from)],
    to: [rowOf(step.to), colOf(step.to)],
    captures: step.captures.map((square) => [rowOf(square), colOf(square)]),
  };
}

function pushKingMoves(board, from, side, capturesOnly, moves) {
  const row = rowOf(from);
  const col = colOf(from);
  for (const delta of dirs) {
    const dr = delta > 0 ? 1 : -1;
    const dc = Math.abs(delta) === 9 ? (delta > 0 ? 1 : -1) : (delta > 0 ? -1 : 1);
    let r = row + dr;
    let c = col + dc;
    let jumped = -1;
    while (inside(r, c)) {
      const square = r * SIZE + c;
      const piece = board[square];
      if (!piece) {
        if (jumped >= 0) moves.push({ from, to: square, captures: [jumped] });
        else if (!capturesOnly) moves.push({ from, to: square, captures: [] });
        r += dr;
        c += dc;
        continue;
      }
      if (sameSide(piece, side) || jumped >= 0) break;
      jumped = square;
      r += dr;
      c += dc;
    }
  }
}

function movesFor(board, from, side, capturesOnly = false) {
  const piece = board[from];
  if (!piece) return [];
  const moves = [];
  if (isKing(piece)) {
    pushKingMoves(board, from, side, capturesOnly, moves);
    return moves;
  }
  const row = rowOf(from);
  const col = colOf(from);
  const forward = side === WHITE ? -1 : 1;
  if (!capturesOnly) {
    for (const dc of [-1, 1]) {
      const r = row + forward;
      const c = col + dc;
      if (inside(r, c) && !board[r * SIZE + c]) moves.push({ from, to: r * SIZE + c, captures: [] });
    }
  }
  for (const delta of dirs) {
    const dr = delta > 0 ? 1 : -1;
    const dc = Math.abs(delta) === 9 ? (delta > 0 ? 1 : -1) : (delta > 0 ? -1 : 1);
    const midRow = row + dr;
    const midCol = col + dc;
    const targetRow = row + dr * 2;
    const targetCol = col + dc * 2;
    if (!inside(targetRow, targetCol)) continue;
    const middle = midRow * SIZE + midCol;
    const target = targetRow * SIZE + targetCol;
    if (board[middle] && !sameSide(board[middle], side) && !board[target]) moves.push({ from, to: target, captures: [middle] });
  }
  return moves;
}

function apply(board, move) {
  const next = board.slice();
  let piece = next[move.from];
  const wasKing = isKing(piece);
  next[move.from] = 0;
  next[move.to] = piece;
  for (const captured of move.captures) next[captured] = 0;
  const row = rowOf(move.to);
  if (!wasKing && ((piece === 1 && row === 0) || (piece === -1 && row === 7))) {
    piece = piece === 1 ? 2 : -2;
    next[move.to] = piece;
  }
  return { board: next, promoted: !wasKing && isKing(piece) };
}

function capturePaths(position, side, from, steps, promoted) {
  const captures = movesFor(position, from, side, true);
  if (!captures.length) return [];
  return captures.flatMap((move) => {
    const result = apply(position, move);
    const nextSteps = [...steps, move];
    // 1 ta urishdan so‘ng ham yurishni tugatish mumkin; davom ettirish — tanlov.
    const stopHere = {
      steps: nextSteps,
      board: result.board,
      captures: nextSteps.length,
      promoted: promoted || result.promoted,
    };
    return [stopHere, ...capturePaths(result.board, side, move.to, nextSteps, promoted || result.promoted)];
  });
}

function turnOptions(board, side, onlyFrom = null) {
  const pieces = [];
  for (let square = 0; square < 64; square += 1) {
    if (sameSide(board[square], side) && (onlyFrom == null || square === onlyFrom)) pieces.push(square);
  }
  const captures = pieces.flatMap((square) => capturePaths(board, side, square, [], false));
  if (captures.length) {
    // Oddiy donada qisqa yoki uzun urish tanlanadi. Damkada esa 2+ zanjir
    // topilsa, Think faqat eng uzun damka zanjirini qonuniy deb oladi.
    const kingChains = captures.filter((option) => isKing(board[option.steps[0].from]));
    const maximumKingCapture = kingChains.length ? Math.max(...kingChains.map((option) => option.captures)) : 0;
    if (maximumKingCapture >= 2) return kingChains.filter((option) => option.captures === maximumKingCapture);
    return captures;
  }
  if (onlyFrom != null) return [];
  return pieces.flatMap((from) => movesFor(board, from, side).map((move) => {
    const result = apply(board, move);
    return { steps: [move], board: result.board, captures: 0, promoted: result.promoted };
  }));
}

function count(board) {
  let pieces = 0;
  for (const square of board) if (square) pieces += 1;
  return pieces;
}

function evaluate(board, root, style = {}) {
  let score = 0;
  const antiCombo = Math.min(4, style.antiCombo || 0);
  const promotionDefense = Math.min(4, style.promotionDefense || 0);
  const kingDefense = Math.min(4, style.kingDefense || 0);
  const leftLaneDefense = Math.min(4, style.leftLaneDefense || 0);
  const rightLaneDefense = Math.min(4, style.rightLaneDefense || 0);
  const advanceDefense = Math.min(4, style.advanceDefense || 0);
  for (let square = 0; square < 64; square += 1) {
    const piece = board[square];
    if (!piece) continue;
    const row = rowOf(square);
    const col = colOf(square);
    const progress = piece > 0 ? 7 - row : row;
    const center = row >= 2 && row <= 5 && col >= 2 && col <= 5 ? 7 : 0;
    const edge = col === 0 || col === 7 ? 4 : 0;
    const crownPressure = !isKing(piece) && progress >= 4 ? (progress - 3) * 15 : 0;
    const value = isKing(piece) ? 285 + center : 100 + progress * 14 + crownPressure + center + edge;
    const ours = sameSide(piece, root);
    score += ours ? value : -value;
    // Kuzatuvchi oldingi partiyalardan raqib damka/komboga intilishini ko‘rsa,
    // uning oldinga chiqqan donalari va damkalarini yanada xavfli deb baholaydi.
    if (!ours && !isKing(piece) && progress >= 4) score -= promotionDefense * (progress - 3) * 8;
    if (!ours && isKing(piece)) score -= kingDefense * 12;
    if (!ours && !isKing(piece) && progress >= 3) score -= antiCombo * 4;
    // Oldingi durang/mag‘lubiyatdan aniqlangan hujum yo‘lagiga aniq himoya.
    if (!ours && col <= 2 && progress >= 2) score -= leftLaneDefense * (progress + 1) * 3;
    if (!ours && col >= 5 && progress >= 2) score -= rightLaneDefense * (progress + 1) * 3;
    if (!ours && !isKing(piece) && progress >= 3) score -= advanceDefense * (progress - 2) * 4;
  }
  return score;
}

function boardKey(board, side, depth, qDepth) {
  let key = `${side === WHITE ? 'w' : 'b'}${depth}${qDepth}`;
  for (let square = 0; square < 64; square += 1) key += String.fromCharCode(board[square] + 50);
  return key;
}

function moveKey(option) {
  return option.steps.map((move) => `${move.from}.${move.to}`).join('/');
}

function sameFirstStep(step, record) {
  return step
    && step.from[0] === record.from[0]
    && step.from[1] === record.from[1]
    && step.to[0] === record.to[0]
    && step.to[1] === record.to[1];
}

/** Post-game review. Runs only after a draw/loss and never changes live play. */
export function reviewRecordedGame(records, thinkSide, style = {}) {
  const ownMoves = records
    .filter((record) => record.side === thinkSide && !record.continuation && record.before && record.after)
    .slice(-8)
    .reverse();
  const issues = [];

  for (const record of ownMoves) {
    const opponentOptions = turnOptions(pack(record.after), other(thinkSide));
    const biggestReply = opponentOptions.length ? Math.max(...opponentOptions.map((option) => option.captures)) : 0;
    if (biggestReply >= 2) {
      issues.push({
        ply: record.ply,
        kind: 'combo',
        severity: biggestReply * 100,
        message: `${biggestReply} donalik raqib kombosiga yo‘l ochildi`,
        actual: record,
      });
    }

    const recommendation = findThinkPlan(record.before, thinkSide, null, 320, style);
    if (recommendation?.action?.steps[0] && !sameFirstStep(recommendation.action.steps[0], record)) {
      issues.push({
        ply: record.ply,
        kind: 'engine',
        severity: 20 + Math.min(80, Math.abs(recommendation.score || 0)),
        message: 'Think kuchliroq alternativ yurishni topdi',
        actual: record,
        best: recommendation.action.steps[0],
        depth: recommendation.depth,
      });
    }
  }
  return issues
    .sort((left, right) => right.severity - left.severity)
    .slice(0, 3)
    .map((issue) => ({
      ply: issue.ply,
      kind: issue.kind,
      message: issue.message,
      actual: { from: issue.actual.from, to: issue.actual.to },
      best: issue.best || null,
      depth: issue.depth || null,
    }));
}

export function findThinkPlan(inputBoard, color, onlyFrom = null, requestedTimeMs = 6000, style = {}) {
  const board = pack(inputBoard);
  const totalPieces = count(board);
  const nodeLimit = totalPieces <= 10 ? 18000000 : totalPieces <= 16 ? 12000000 : 8000000;
  const maxDepth = totalPieces <= 10 ? 24 : totalPieces <= 16 ? 21 : 19;
  // Oddiy vaziyatda foydalanuvchi 6 soniyadan ortiq kutmaydi.
  const timeLimitMs = Math.max(250, Math.min(7000, requestedTimeMs));
  const root = color;
  const started = performance.now();
  const transposition = new Map();
  const killers = Array.from({ length: maxDepth + 16 }, () => []);
  const history = new Map();
  let nodes = 0;
  let timedOut = false;

  const restricted = onlyFrom ? onlyFrom[0] * SIZE + onlyFrom[1] : null;
  const order = (options, side, ply) => options.sort((a, b) => {
    const rank = (option) => {
      const id = moveKey(option);
      const positional = evaluate(option.board, root, style) + option.captures * 105 + (option.promoted ? 190 : 0);
      return (side === root ? positional : -positional)
        + (killers[ply].includes(id) ? 10000000 : 0)
        + (history.get(`${side}|${id}`) || 0);
    };
    return rank(b) - rank(a);
  });

  function search(position, side, depth, alpha, beta, qDepth, ply, lockedPiece = null) {
    nodes += 1;
    if (nodes > nodeLimit || performance.now() - started > timeLimitMs) {
      timedOut = true;
      return { score: evaluate(position, root, style), action: null };
    }
    const key = lockedPiece == null ? boardKey(position, side, depth, qDepth) : null;
    const cached = key && ply > 1 ? transposition.get(key) : null;
    if (cached !== undefined && cached !== null) return { score: cached, action: null };
    const options = turnOptions(position, side, lockedPiece);
    if (!options.length) return { score: side === root ? -1000000 - depth : 1000000 + depth, action: null };
    const isCapture = options[0].captures > 0;
    if (depth === 0 && (!isCapture || qDepth === 0)) return { score: evaluate(position, root, style), action: null };

    const maximizing = side === root;
    let bestScore = maximizing ? -Infinity : Infinity;
    let bestAction = null;
    let bestReply = null;
    let cutOff = false;
    for (const option of order(options, side, ply)) {
      const child = search(option.board, other(side), Math.max(0, depth - 1), alpha, beta, depth === 0 && isCapture ? qDepth - 1 : qDepth, ply + 1);
      if ((maximizing && child.score > bestScore) || (!maximizing && child.score < bestScore)) {
        bestScore = child.score;
        if (ply <= 1) bestAction = option;
        if (ply === 0) bestReply = child.action;
      }
      if (maximizing) alpha = Math.max(alpha, bestScore);
      else beta = Math.min(beta, bestScore);
      if (beta <= alpha) {
        cutOff = true;
        if (option.captures === 0) {
          const id = moveKey(option);
          if (!killers[ply].includes(id)) killers[ply].unshift(id);
          if (killers[ply].length > 2) killers[ply].pop();
          const historyKey = `${side}|${id}`;
          history.set(historyKey, (history.get(historyKey) || 0) + depth * depth);
        }
        break;
      }
    }
    if (key && ply > 1 && !cutOff && !timedOut && transposition.size < 500000) transposition.set(key, bestScore);
    return { score: bestScore, action: bestAction, reply: bestReply };
  }

  let result = null;
  let completedDepth = 0;
  for (let depth = 1; depth <= maxDepth; depth += 1) {
    const candidate = search(board, color, depth, -Infinity, Infinity, 8, 0, restricted);
    if (timedOut) break;
    if (candidate.action) {
      result = candidate;
      completedDepth = depth;
    }
  }
  if (!result?.action) return null;
  const action = {
    ...result.action,
    steps: result.action.steps.map(visualStep),
  };
  const reply = result.reply?.steps
    ? { ...result.reply, steps: result.reply.steps.map(visualStep) }
    : null;
  return { action, reply, score: result.score, depth: completedDepth, nodes };
}
