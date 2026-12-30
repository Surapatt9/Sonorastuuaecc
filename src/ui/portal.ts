import { createContext, useContext } from 'react';

/** Where menus and popovers are put. A tool in a window of its own sets this to that window's page. */
export const PortalCtx = createContext<HTMLElement | null>(null);
export const usePortal = (): HTMLElement | undefined => useContext(PortalCtx) ?? undefined;

/** A phone held upright: nothing fits beside a menu or a button there. For what is opened by hand, so never while a page is built. */
export const isSmall = (container?: HTMLElement): boolean =>
  typeof window !== 'undefined' && (container?.ownerDocument.defaultView ?? window).innerWidth < 640;
