/** Lets an element fill the window, or puts it back. As a popover it lies above dialogs and their
 *  transforms. */
export function setFullWindow(element: HTMLElement, full: boolean): void {
  if (full) {
    element.setAttribute('popover', 'manual');
    element.showPopover?.();
  } else {
    element.hidePopover?.();
    element.removeAttribute('popover');
  }
}
