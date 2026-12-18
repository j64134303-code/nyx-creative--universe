export const GAME_LOCAL_PLAYER_MAX = 8;

export const GAME_LOCAL_KEYMAPS = Object.freeze([
  Object.freeze({ left: ["a", "A", "ArrowLeft", "TouchLeft"], right: ["d", "D", "ArrowRight", "TouchRight"], up: ["w", "W", "ArrowUp", "TouchUp"], down: ["s", "S", "ArrowDown", "TouchDown"], action: [" ", "Enter", "TouchAction"] }),
  Object.freeze({ left: ["ArrowLeft"], right: ["ArrowRight"], up: ["ArrowUp"], down: ["ArrowDown"], action: ["Enter"] }),
  Object.freeze({ left: ["j", "J"], right: ["l", "L"], up: ["i", "I"], down: ["k", "K"], action: ["u", "U"] }),
  Object.freeze({ left: ["f", "F"], right: ["h", "H"], up: ["t", "T"], down: ["g", "G"], action: ["y", "Y"] })
]);

export function normalizeGameLocalPlayerCount(value = 1) {
  const count = Number(value);
  return Number.isFinite(count) ? Math.max(1, Math.min(GAME_LOCAL_PLAYER_MAX, Math.floor(count))) : 1;
}

export function getGameLocalKeyMap(index = 0) {
  const slot = Math.max(0, Math.floor(Number(index) || 0));
  return GAME_LOCAL_KEYMAPS[slot] || null;
}
