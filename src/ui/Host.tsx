import type { DetailedHTMLProps, HTMLAttributes } from 'react';

type Tag = DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>;
declare module 'react' {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace JSX {
    interface IntrinsicElements {
      'claude-people': Tag;
      'claude-comment': Tag;
      'claude-share': Tag;
    }
  }
}

/** Who is here, comments and sharing. claude.ai draws these when the app is open there as an artifact; anywhere else they stay empty. */
export const HostButtons = () => (
  <>
    <claude-people className="max-sm:hidden" />
    <claude-comment className="max-sm:hidden" />
    <claude-share />
  </>
);
