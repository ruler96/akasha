export type AlarmTestPort = {
  schedule({ time }: { time: number }): Promise<void>;
  scheduledTime(): Promise<number | null>;
  recordSchedules({ onSchedule }: { onSchedule: (time: Date | number) => void }): void;
};
