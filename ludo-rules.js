const clone = value => JSON.parse(JSON.stringify(value));

export const ludoConfig = {
  game: "Ludo",
  board: {
    size: 15,
    safeSpots: [0, 8, 13, 21, 26, 34, 39, 47]
  },
  dice: {
    faces: 6,
    extraTurnOnSix: true,
    maxConsecutiveSixes: 3
  },
  rules: {
    turnOrder: [0, 1, 2, 3]
  },
  players: [
    { id: 0, color: "red", name: "Red", startIndex: 0, homeBase: [[1, 1], [1, 2], [2, 1], [2, 2]], homeStretch: [[5, 5], [6, 5], [7, 5], [8, 5], [9, 5], [10, 5]], finishSpot: [11, 5] },
    { id: 1, color: "green", name: "Green", startIndex: 13, homeBase: [[11, 1], [11, 2], [12, 1], [12, 2]], homeStretch: [[9, 5], [9, 6], [9, 7], [9, 8], [9, 9], [9, 10]], finishSpot: [9, 11] },
    { id: 2, color: "yellow", name: "Yellow", startIndex: 26, homeBase: [[11, 11], [11, 12], [12, 11], [12, 12]], homeStretch: [[9, 9], [8, 9], [7, 9], [6, 9], [5, 9], [4, 9]], finishSpot: [3, 9] },
    { id: 3, color: "blue", name: "Blue", startIndex: 39, homeBase: [[1, 11], [1, 12], [2, 11], [2, 12]], homeStretch: [[5, 9], [5, 8], [5, 7], [5, 6], [5, 5], [5, 4]], finishSpot: [5, 3] }
  ]
};

function playerOrder(config) {
  return config.rules?.turnOrder ?? config.players.map(player => player.id);
}

function activePlayer(state) {
  const playerId = playerOrder(state.config)[state.turnPointer];
  return state.config.players.find(player => player.id === playerId);
}

function nextPlayer(state) {
  state.turnPointer = (state.turnPointer + 1) % playerOrder(state.config).length;
  state.turnCount++;
}

function playerFor(state, playerId) {
  return state.config.players.find(player => player.id === playerId);
}

function safeSpotSet(config) {
  return new Set(config.board.safeSpots.filter(Number.isInteger));
}

function tokenProgress(token) {
  if (token.pos.type === "path") return token.pos.index;
  if (token.pos.type === "homeStretch") return 52 + token.pos.index;
  if (token.pos.type === "finish") return 58;
  return -1;
}

export function initGame(config = ludoConfig) {
  const gameConfig = clone(config);
  const state = {
    config: gameConfig,
    tokens: {},
    consecutiveSixes: 0,
    turnPointer: 0,
    turnCount: 0,
    lastDice: null,
    winner: null
  };
  gameConfig.players.forEach(player => {
    for (let pieceIndex = 0; pieceIndex < 4; pieceIndex++) {
      const id = `${player.id}-${pieceIndex}`;
      state.tokens[id] = {
        id,
        playerId: player.id,
        pieceIndex,
        pos: { type: "home" }
      };
    }
  });
  return { state, turn: activePlayer(state).id, dice: null };
}

export function rollDice(state) {
  return Math.floor(Math.random() * state.config.dice.faces) + 1;
}

export function applyRoll(state, value) {
  if (state.winner || state.lastDice !== null || !Number.isInteger(value) || value < 1 || value > state.config.dice.faces) {
    return { valid: false, message: "The dice cannot be rolled right now.", newState: state, turnLost: false };
  }
  const newState = clone(state);
  newState.lastDice = value;
  newState.consecutiveSixes = value === 6 ? newState.consecutiveSixes + 1 : 0;
  if (value === 6 && newState.consecutiveSixes >= newState.config.dice.maxConsecutiveSixes) {
    newState.lastDice = null;
    newState.consecutiveSixes = 0;
    nextPlayer(newState);
    return { valid: true, message: "Three sixes! Turn passed.", newState, turnLost: true };
  }
  return { valid: true, message: `Rolled a ${value}.`, newState, turnLost: false };
}

export function getLegalMoves(state) {
  if (state.winner || state.lastDice === null) return [];
  const player = activePlayer(state);
  return Object.values(state.tokens).filter(token => {
    if (token.playerId !== player.id || token.pos.type === "finish") return false;
    if (token.pos.type === "home") return state.lastDice === 6;
    return tokenProgress(token) + state.lastDice <= 58;
  });
}

export function passTurn(state) {
  if (state.winner || state.lastDice === null) return state;
  const newState = clone(state);
  const extraTurn = newState.config.dice.extraTurnOnSix && newState.lastDice === 6;
  newState.lastDice = null;
  if (!extraTurn) {
    newState.consecutiveSixes = 0;
    nextPlayer(newState);
  }
  return newState;
}

export function moveToken(state, tokenId, steps) {
  const token = state.tokens[tokenId];
  const current = activePlayer(state);
  if (!token || state.winner || token.playerId !== current.id || state.lastDice !== steps ||
      !getLegalMoves(state).some(legalToken => legalToken.id === tokenId)) {
    return { valid: false, message: "That piece cannot move.", newState: state };
  }

  const newState = clone(state);
  const movedToken = newState.tokens[tokenId];
  const player = playerFor(newState, movedToken.playerId);
  if (movedToken.pos.type === "home") {
    movedToken.pos = { type: "path", index: 0 };
  } else {
    const progress = tokenProgress(movedToken) + steps;
    if (progress === 58) movedToken.pos = { type: "finish" };
    else if (progress >= 52) movedToken.pos = { type: "homeStretch", index: progress - 52 };
    else movedToken.pos = { type: "path", index: progress };
  }

  let captured = false;
  if (movedToken.pos.type === "path") {
    const landing = (player.startIndex + movedToken.pos.index) % 52;
    if (!safeSpotSet(newState.config).has(landing)) {
      for (const opponent of Object.values(newState.tokens)) {
        if (opponent.playerId === player.id || opponent.pos.type !== "path") continue;
        const opponentStart = playerFor(newState, opponent.playerId).startIndex;
        if ((opponentStart + opponent.pos.index) % 52 === landing) {
          opponent.pos = { type: "home" };
          captured = true;
        }
      }
    }
  }

  const finished = Object.values(newState.tokens).filter(item =>
    item.playerId === player.id && item.pos.type === "finish"
  ).length;
  if (finished === 4) newState.winner = player.id;
  const extraTurn = newState.config.dice.extraTurnOnSix && steps === 6;
  newState.lastDice = null;
  if (!newState.winner && !extraTurn) {
    newState.consecutiveSixes = 0;
    nextPlayer(newState);
  }

  let message = `${player.name} moved a piece.`;
  if (captured) message = `${player.name} sent an opponent back to base.`;
  if (movedToken.pos.type === "finish") message = `${player.name} brought a piece home.`;
  if (newState.winner !== null) message = `${player.name} wins! All four pieces are home.`;
  else if (extraTurn) message += " Roll again!";

  return { valid: true, message, newState, captured, finished: movedToken.pos.type === "finish", extraTurn };
}

export function getCurrentTurn(state) {
  return activePlayer(state).id;
}

export function isGameFinished(state) {
  return state.winner !== null;
}

export function getWinner(state) {
  return state.winner;
}
