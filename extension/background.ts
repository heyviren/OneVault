import { LOCK_ALARM, lockSession } from './session';

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === LOCK_ALARM) lockSession();
});
