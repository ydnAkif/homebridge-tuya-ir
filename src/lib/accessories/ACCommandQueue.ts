type PendingCommand = {
  code: string;
  value: string | number;
  execute: () => Promise<void>;
  resolve: () => void;
  reject: (error: unknown) => void;
};

/** Serialize AC commands, collecting a short burst before transmission. */
export class ACCommandQueue {
  private pending: PendingCommand[] = [];
  private timer?: ReturnType<typeof setTimeout>;
  private running = false;
  private lastCompletedAt = 0;

  constructor(
    private readonly batchMs = 250,
    private readonly delayMs = 1000,
  ) {}

  enqueue(code: string, value: string | number, execute: () => Promise<void>): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      this.pending.push({ code, value, execute, resolve, reject });
      this.schedule();
    });
  }

  private schedule(): void {
    if (this.running || this.timer || !this.pending.length) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.drain();
    }, this.batchMs);
  }

  private async drain(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const batch = this.pending.splice(0);
      // Reorder a single scene-like burst only when each characteristic is
      // written once and the requested power state is ON. Preserve arrival
      // order for repeated edits or bursts containing a power-OFF request.
      const priority = ['power', 'mode', 'temp', 'wind'];
      if (new Set(batch.map(item => item.code)).size === batch.length &&
          batch.some(item => item.code === 'power' && item.value === 1)) {
        batch.sort((a, b) => priority.indexOf(a.code) - priority.indexOf(b.code));
      }
      for (const item of batch) {
        const remaining = this.delayMs - (Date.now() - this.lastCompletedAt);
        if (remaining > 0) {
          await new Promise<void>(resolve => setTimeout(resolve, remaining));
        }
        try {
          await item.execute();
          item.resolve();
        } catch (error) {
          item.reject(error);
        } finally {
          this.lastCompletedAt = Date.now();
        }
      }
    } finally {
      this.running = false;
      this.schedule();
    }
  }
}
