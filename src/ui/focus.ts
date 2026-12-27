/**
 * Whether the person moves through the page with Tab or by pointing. Someone who points expects Space to play the song,
 * no matter which button was clicked last; someone who tabs expects it to press the button that has the focus.
 */
let keyboard = true;
export function watchInput(win: Window): void {
  win.addEventListener(
    'pointerdown',
    () => {
      keyboard = false;
    },
    true,
  );
  win.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Tab') keyboard = true;
    },
    true,
  );
}
if (typeof window !== 'undefined') watchInput(window);
export const byKeyboard = (): boolean => keyboard;

/** Every window counts its event times from its own beginning; this turns them into times of the main window. */
export const mainTime = (stamp: number, win: Window | null | undefined): number =>
  !win || win === window ? stamp : stamp + win.performance.timeOrigin - performance.timeOrigin;
