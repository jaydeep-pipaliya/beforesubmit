export interface Hit { method?: string; path: string; query?: string; host?: string; body: string; at: number }
export interface Demo {
  bankUrl: string;
  trackerOrigin: string;
  hits: { tracker: Hit[]; firstParty: Hit[] };
  close(): Promise<unknown>;
}
export function startDemo(opts?: { bankPort?: number; trackerPort?: number; quiet?: boolean }): Promise<Demo>;
