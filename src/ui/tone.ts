import { useLayoutEffect } from 'react';
import type { InstrumentCategory } from '@/audio/instruments/presets';
import type { Track } from '@/model/types';
import type { Page } from '@/studio/route';

/** Every family of instruments has a colour of its own, defined in globals.css. `brand` is the colour of the app. */
export type Tone = InstrumentCategory | 'voice' | 'fire' | 'brand';

/** the colour of a page; the library takes the one of the family it shows, and the studio stays neutral for the colours of its tracks */
export const PAGE_TONE: Partial<Record<Page, Tone>> = {
  projects: 'brand',
  metronome: 'brand',
  tuner: 'brand',
  export: 'brand',
  master: 'brand',
  keys: 'keys',
  glass: 'glass',
  pad: 'pad',
  synth: 'pro',
  drums: 'drums',
  bass: 'bass',
  guitar: 'guitar',
  songs: 'strings',
  song: 'strings',
  setlists: 'voice',
  setlist: 'voice',
};

/** gives the whole window a tone, with the menus and popovers that are attached to it */
export function usePageTone(tone: Tone | undefined): void {
  useLayoutEffect(() => {
    if (!tone) return;
    const root = document.documentElement;
    root.dataset.tone = tone;
    root.dataset.wash = '';
    return () => {
      delete root.dataset.tone;
      delete root.dataset.wash;
    };
  }, [tone]);
}
/** black surfaces for the whole window, for as long as the page is open */
export function useNight(): void {
  useLayoutEffect(() => {
    const { dataset } = document.documentElement;
    dataset.night = '';
    return () => {
      delete dataset.night;
    };
  }, []);
}
/** attributes that give a part of the studio the colour of its track */
export const trackTone = (t: Pick<Track, 'color'> | undefined): React.HTMLAttributes<HTMLElement> & { 'data-tone'?: string } =>
  t ? { 'data-tone': 'track', style: { '--track': t.color } as React.CSSProperties } : {};
