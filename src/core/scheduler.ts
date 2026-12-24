import type { Logger } from "pino";

export interface Job<C> {
  name: string;
  intervalMs: number;
  run(ctx: C): Promise<void>;
}

/**
 * Runs jobs at fixed intervals. The first run happens after one interval. A job never overlaps
 * itself: a tick is skipped while its previous run is still pending.
 */
export class Scheduler<C> {
  private readonly timers: NodeJS.Timeout[] = [];

  constructor(private readonly logger: Pick<Logger, "error">) {}

  start(jobs: Job<C>[], ctx: C): void {
    for (const job of jobs) {
      let running = false;
      const tick = async () => {
        if (running) return;
        running = true;
        try {
          await job.run(ctx);
        } catch (err) {
          this.logger.error({ err, job: job.name }, "Scheduled job failed");
        } finally {
          running = false;
        }
      };
      this.timers.push(setInterval(tick, job.intervalMs));
    }
  }

  /** Stops future runs. A run already in progress is not interrupted. */
  stop(): void {
    for (const timer of this.timers) clearInterval(timer);
    this.timers.length = 0;
  }
}
