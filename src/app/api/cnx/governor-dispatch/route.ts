import { dispatchGovernor } from "../../../../lib/cnx/governor-dispatch";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/** Public capability only: never disclose a code, key, recipient or private receipt. */
export async function GET(): Promise<Response> {
  let available = false;
  try {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    const { env } = await getCloudflareContext({ async: true });
    const bindings = env as unknown as Record<string, unknown>;
    available = Boolean(process.env.CNX_GOVERNOR_PIN && process.env.CNX_DISPATCH_BRIDGE_KEY
      && process.env.CNX_DISPATCH_BRIDGE_URL === "https://cdp.nonarkara.org/api/v2/cnx/governor-dispatch"
      && typeof (bindings.CNX_GOVERNOR_GATE as { getByName?: unknown } | undefined)?.getByName === "function"
      && typeof (bindings.CNX_RL_DISPATCH as { limit?: unknown } | undefined)?.limit === "function");
  } catch { /* An unavailable capability must not invite an operator to enter a code. */ }
  return Response.json({ available }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: Request): Promise<Response> {
  return dispatchGovernor(request, {
    config: {
      bridgeUrl: process.env.CNX_DISPATCH_BRIDGE_URL || "",
      bridgeKey: process.env.CNX_DISPATCH_BRIDGE_KEY || "",
    },
    allowAttempt: async () => {
      const { getCloudflareContext } = await import("@opennextjs/cloudflare");
      const { env } = await getCloudflareContext({ async: true });
      const binding = (env as unknown as { CNX_RL_DISPATCH?: { limit: (options: { key: string }) => Promise<{ success: boolean }> } }).CNX_RL_DISPATCH;
      if (!binding) throw new Error("limiter unavailable");
      return (await binding.limit({ key: "cnx-governor-dispatch:all-attempts" })).success;
    },
    authorizePin: async pin => {
      const { getCloudflareContext } = await import("@opennextjs/cloudflare");
      const { env } = await getCloudflareContext({ async: true });
      const gate = (env as unknown as { CNX_GOVERNOR_GATE?: { getByName: (name: string) => { authorize: (pin: string) => Promise<{ accepted: boolean; retryAfter?: number }> } } }).CNX_GOVERNOR_GATE;
      if (!gate) throw new Error("PIN gate unavailable");
      return gate.getByName("governor-pin-v1").authorize(pin);
    },
    fetch,
  });
}
