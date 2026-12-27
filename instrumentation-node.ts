/**
 * Node-only server startup. Loaded from instrumentation.ts only when NEXT_RUNTIME is nodejs.
 * Keeps Prisma schema sync and child_process out of the Edge bundle.
 */
export async function registerNode() {
  const { normalizeDatabaseEnvUrls } = await import('@/lib/postgres-url');
  normalizeDatabaseEnvUrls();

  const { autoEnsureRdsSchema, isAutoRdsSchemaEnabled } = await import('@/lib/db/auto-ensure-rds');
  if (!isAutoRdsSchemaEnabled()) return;

  try {
    const result = await autoEnsureRdsSchema();
    if (!result.ok && !result.skipped) {
      console.error('[rds] Auto schema sync failed:', result.message);
    }
  } catch (err) {
    console.error('[rds] Auto schema sync error:', err);
  }
}
