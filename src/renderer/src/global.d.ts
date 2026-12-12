import type { VillottyApi } from '../../preload/api.ts';

declare global {
  interface Window {
    villotty: VillottyApi;
  }
}

export {};
