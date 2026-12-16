import type { Server } from 'node:http';

export function createShutdown(
  server: Server,
  closeResources: () => Promise<void>,
) {
  let pending: Promise<void> | undefined;

  async function shutdown() {
    try {
      if (server.listening) {
        // Stop accepting connections and let in-flight requests finish.
        await new Promise<void>((resolve, reject) => {
          server.close((error) => (error ? reject(error) : resolve()));
        });
      }
    } finally {
      await closeResources();
    }
  }

  return () => (pending ??= shutdown());
}
