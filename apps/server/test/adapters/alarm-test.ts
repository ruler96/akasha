import type { AlarmTestPort } from '../alarm-test-port';

export function storageAlarmTestOf({ storage }: { storage: DurableObjectStorage }): AlarmTestPort {
  return {
    schedule: ({ time }) => storage.setAlarm(time),
    scheduledTime: () => storage.getAlarm(),
    recordSchedules: ({ onSchedule }) => {
      const setAlarm = storage.setAlarm.bind(storage);
      storage.setAlarm = (scheduledTime) => {
        onSchedule(scheduledTime);
        return setAlarm(scheduledTime);
      };
    },
  };
}
