/** Static files are addressed relative to the page, so the app runs from any folder on any host. */
export const assetUrl = (path: string): string => new URL(path, document.baseURI).href;
