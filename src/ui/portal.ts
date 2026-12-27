import { createContext, useContext } from 'react';

/** Where menus and popovers are put. A tool in a window of its own sets this to that window's page. */
export const PortalCtx = createContext<HTMLElement | null>(null);
export const usePortal = (): HTMLElement | undefined => useContext(PortalCtx) ?? undefined;
