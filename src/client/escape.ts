// Escape presses the back or close button of the screen in front, so the
// keyboard and the mouse cannot drift apart. A button takes the key by carrying
// `data-escape`. A sheet with no such button closes.

type Sheet = Pick<HTMLDialogElement, "querySelectorAll" | "close">;

// The open sheets, the one in front last. Only the order they opened in says
// which that is: Settings comes first in the page, and the tray can open it
// over any other.
const sheets: Sheet[] = [];

export function sheetOpened(sheet: Sheet): () => void {
  sheets.push(sheet);
  return () => void sheets.splice(sheets.indexOf(sheet), 1);
}

type Key = Pick<KeyboardEvent, "key" | "repeat" | "isComposing" | "defaultPrevented" | "preventDefault">;

export function onEscape(event: Key, page: ParentNode = document): void {
  // A field with its own use for the key has already taken it.
  if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
  // Held down, it would run back through every level.
  if (event.repeat) return event.preventDefault();
  // A tab out of sight and a page on its way out still hold their buttons. Of
  // the rest, the last is the innermost.
  const sheet = sheets.at(-1);
  const back = [...(sheet ?? page).querySelectorAll<HTMLElement>("[data-escape]")].filter((button) => !button.closest("[hidden], [inert]")).at(-1);
  if (!back && !sheet) return;
  // Left to the browser, one press can close every sheet: it takes those
  // opened without a click of their own as one.
  event.preventDefault();
  if (back) back.click();
  else sheet!.close();
}
