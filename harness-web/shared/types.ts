// Shared types for the harness web UI (server + web).
// WEB-PLAN.md — Phase 0: health only. Pack/Job/Metric/Radar types land in Phase 1–2.

export type Channel = 'linkedin' | 'x' | 'instagram' | 'carousel' | 'notes' | 'youtube';

export interface Health {
  server: {
    uptimeSec: number;
    queueDepth: number;
  };
  vllm: {
    up: boolean;
    baseUrl: string;
    models: string[];
    error?: string;
  };
  renderer: {
    chromePath: string | null;
  };
  draftsRepo: {
    path: string;
    isGitRepo: boolean;
    uncommitted: number;
  };
  tailnet: {
    hostname: string;
    appUrl: string;
  };
}
