/**
 * Runs once when a server instance starts (Vercel / self-hosted).
 * Node-only work lives in instrumentation-node.ts so Webpack does not bundle child_process for Edge.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { registerNode } = await import('./instrumentation-node');
    await registerNode();
  }
}
