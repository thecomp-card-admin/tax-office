// Copy-in prompts for the iOS 27 Shortcuts "Describe a Shortcut" builder.
// Standing rule (VP 2026-12-18): every iPhone Shortcut ships with two distinct copy-ins.
// {URL} is replaced at runtime with this app's address (no personal values in here).
// No Shortcut can read Screen Time; the Screen Time ones only save typing.
export const COPYINS = [
  {
    title: 'File Snooze', which: 'copy-in A',
    text: 'Make a shortcut named "File Snooze" with one action: Open URLs with the URL {URL}?log=snooze . Then add a personal automation: when any alarm is snoozed, run File Snooze immediately, without asking and without a notification.',
    after: 'Test: alarm one minute out, snooze it, unlock. The Snooze tab shows one new line.'
  },
  {
    title: 'File Snooze', which: 'copy-in B',
    text: 'Create a shortcut called File Snooze. It only opens this web link in Safari: {URL}?log=snooze . I will trigger it from an Alarm "Is Snoozed" automation set to Run Immediately, so it must not ask me anything.'
  },
  {
    title: 'File Screen Time (nightly)', which: 'copy-in A',
    text: 'Make a shortcut named "File Screen Time". Ask me for a number with the prompt "Screen Time today (minutes)". Then open the URL {URL}?log=scroll&min= with the number I typed added right after min= . Then add a personal automation that runs it every day at 10:00 PM and asks before running.',
    after: 'Read the number in Settings › Screen Time first. Filing the same day again replaces it.'
  },
  {
    title: 'File Screen Time (nightly)', which: 'copy-in B',
    text: 'Build a two-step shortcut called File Screen Time: 1) Ask for Input, type Number, question "How many minutes of Screen Time today?". 2) Open URLs with the text {URL}?log=scroll&min= followed by the Provided Input. Nothing else.'
  },
  {
    title: 'Backfill Screen Time (type each day)', which: 'copy-in A',
    text: 'Make a shortcut named "Backfill Screen Time". Start with an empty text variable called Lines. Repeat 28 times: get the date that is Repeat Index days before today, format it as yyyy-MM-dd, and ask me for a number with the prompt "Screen Time minutes for" plus that date (I type 0 to skip). If the number is more than 0, add the date, a colon, the number and a comma to the end of Lines. After the repeat, open the URL {URL}?log=scroll&batch= with Lines added after batch= .',
    after: 'Open Settings › Screen Time › See All App & Website Activity beside it and step back one day per prompt. One link files every day.'
  },
  {
    title: 'Backfill Screen Time (from screenshots)', which: 'copy-in B',
    text: 'Make a shortcut named "Screen Time from Screenshots". Let me select several photos (screenshots of Screen Time day views). Extract Text from each photo and combine the text. Then Use Model (on-device) with this request, including the Current Date: "Each block is one day of iPhone Screen Time. Today is [Current Date]. For each day give yyyy-MM-dd:total minutes, separated by commas, with no other words." Then open the URL {URL}?log=scroll&batch= with the model\'s answer added after batch= .',
    after: 'The model can misread a screenshot. Check the Scroll tab list after it files; re-file a wrong day to replace it.'
  }
];
