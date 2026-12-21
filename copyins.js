// Copy-in prompts for the iOS 27 Shortcuts "Describe a Shortcut" builder.
// Standing rule (VP 2026-12-18): every iPhone Shortcut ships with two distinct copy-ins.
// {URL} is replaced at runtime with this app's address (no personal values in here).
// Daily filing reads Screen Time (iOS 26+ "Get App & Website Activity"); the app does the adding.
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
    title: 'File Screen Time (automatic)', which: 'copy-in A',
    text: 'Make a shortcut named "File Screen Time". Get the date 1 day before the current date and format it as yyyy-MM-dd. Use Get App & Website Activity for that date. Repeat with each item in the results: make a line of text with the item name, a vertical bar, and the item duration. Combine the lines with new lines and URL encode the text. Then open the URL {URL}?log=scroll&day=[that date]#raw=[encoded text] . Do not ask me anything.',
    after: 'Run it from a Time of Day automation each morning. It files yesterday; filing a day again replaces it.'
  },
  {
    title: 'File Screen Time (automatic)', which: 'copy-in B',
    text: 'Build a shortcut with these actions: 1) Adjust Date: subtract 1 day from Current Date. 2) Format Date: custom yyyy-MM-dd. 3) Get App & Website Activity for the Adjusted Date. 4) Repeat with Each item. 5) Inside the repeat: Text with Repeat Item Name, then |, then Repeat Item Duration. 6) After End Repeat: Combine Text with New Lines. 7) URL Encode. 8) Open URLs: {URL}?log=scroll&day=[Formatted Date]#raw=[URL Encoded Text]'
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
