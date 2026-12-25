type Cancelable = { cancel: () => void };

export type Timer = (timer: { milliseconds: number; onElapsed: () => void }) => Cancelable;

export type Repeat = (wait: { milliseconds: number; run: () => void }) => Cancelable;
