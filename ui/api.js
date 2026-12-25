// Talking to the server. Both pages share the visitor's replay, which a cookie remembers.
export async function api(path, body) {
  const reply = await fetch(`/api${path}`, { method: body === undefined ? "GET" : "POST", headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await reply.json().catch(() => ({}));
  if (!reply.ok) {
    throw Object.assign(new Error(typeof data.detail === "string" ? data.detail : "That did not work. Please try again."), { gone: reply.status === 410 });
  }
  return data;
}
