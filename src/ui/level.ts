import { SILENCE_DB } from '@/model/types';

/** Fader travel: 0 dB sits at about three quarters, with finer control where it matters. */
export const FADER_MAX = 6;
export const dbToFader = (db: number): number => (db <= SILENCE_DB ? 0 : Math.min(1, Math.pow(10, (db - FADER_MAX) / 50)));
export const faderToDb = (u: number): number => {
  if (u <= 0.05) return SILENCE_DB;
  const db = FADER_MAX + 50 * Math.log10(Math.min(1, u));
  return Math.abs(db) < 0.35 ? 0 : Math.round(db * 10) / 10;
};
export const formatDb = (db: number, digits = 1): string =>
  db <= SILENCE_DB || !Number.isFinite(db) ? '−∞' : `${db > 0 ? '+' : db < 0 ? '−' : ''}${Math.abs(db).toFixed(digits)}`;
export const formatPan = (p: number): string => {
  const v = Math.round(p * 100);
  return v === 0 ? 'C' : v < 0 ? `L${-v}` : `R${v}`;
};

/** meters show −54 … 0 dBFS */
export const METER_FLOOR = -54;
export const meterUnit = (db: number): number => Math.min(1, Math.max(0, (db - METER_FLOOR) / -METER_FLOOR));
