export function startHarness(port?: number): Promise<{ url: string; close: () => void }>;
