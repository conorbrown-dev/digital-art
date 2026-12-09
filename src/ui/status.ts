type L = (x: number, y: number) => void;
const listeners = new Set<L>();
export function setCursorPos(x: number, y: number) {
  listeners.forEach((l) => l(x, y));
}
export function onCursorPos(l: L) {
  listeners.add(l);
  return () => listeners.delete(l);
}
