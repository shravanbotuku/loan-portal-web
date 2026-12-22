'use strict';
// Two small helpers. The pages work without this file; it only makes them nicer.

// 1. After a failed submit, move keyboard and screen-reader focus to the error summary.
const focusTarget = document.querySelector('[data-focus]');
if (focusTarget) focusTarget.focus();

// 2. Copy button. It is hidden in the HTML and only shown here, so it never appears
//    when it cannot work. data-copy holds the id of the element whose text is copied.
document.querySelectorAll('button[data-copy]').forEach((button) => {
  const source = document.getElementById(button.dataset.copy);
  const note = document.getElementById('copy-note');
  button.hidden = false;
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(source.textContent);
      note.textContent = 'Copied to the clipboard.';
    } catch {
      // Clipboard not allowed (for example plain http on a real host): select the text instead.
      const range = document.createRange();
      range.selectNodeContents(source);
      window.getSelection().removeAllRanges();
      window.getSelection().addRange(range);
      note.textContent = 'Selected. Press Ctrl+C (or Cmd+C) to copy.';
    }
  });
});
