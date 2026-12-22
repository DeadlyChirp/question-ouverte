export default {
  async fetch(request: Request, env: { AI: { run(model: string, input: unknown): Promise<unknown> } }): Promise<Response> {
    if (request.method !== "POST") return new Response("lab");
    const { model, input } = (await request.json()) as { model: string; input: unknown };
    try {
      return Response.json(await env.AI.run(model, input));
    } catch (e) {
      return Response.json({ failed: String((e as Error).message) }, { status: 502 });
    }
  },
};
