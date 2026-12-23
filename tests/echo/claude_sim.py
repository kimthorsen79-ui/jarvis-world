"""Simuleret Claude-server til lokale tests. Ingen nøgle, intet forbrug. POST /mode/<navn> vælger svaret."""
import asyncio, json
import uvicorn
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, StreamingResponse

app = FastAPI(); S = {"mode": "ok", "calls": 0}
ERR = {"nøgle": (401, "authentication_error", "invalid x-api-key"), "rettighed": (403, "permission_error", "Your API key does not have permission to use the specified resource."),
       "kredit": (400, "invalid_request_error", "Your credit balance is too low to access the Anthropic API."), "kvote": (429, "rate_limit_error", "This request would exceed your rate limit."),
       "overbelastet": (529, "overloaded_error", "Overloaded"), "model": (404, "not_found_error", "model: claude-haiku-5-5")}
TEXT = {"ok": "Der er 384.400 kilometer til månen.", "afslag": "Jeg har ikke adgang til Claude."}


@app.post("/mode/{m}")
async def mode(m: str): S.update(mode=m, calls=0); return S


@app.get("/state")
async def state(): return S


@app.get("/v1/models")
async def models():
    if S["mode"] == "nøgle": return fail("nøgle")
    m = {"type": "model", "id": "claude-haiku-5-5", "display_name": "Simuleret", "created_at": "2026-01-01T00:00:00Z", "max_tokens": 32000, "max_input_tokens": 200000, "lifecycle": "active", "deprecated_at": None, "retires_at": None, "capabilities": None}
    return {"data": [m], "has_more": False, "first_id": m["id"], "last_id": m["id"]}


def fail(k):
    c, t, msg = ERR[k]; return JSONResponse({"type": "error", "error": {"type": t, "message": msg}}, c, headers={"x-should-retry": "false"})


@app.post("/v1/messages")
async def messages(r: Request):
    body = await r.json(); S["calls"] += 1; m = S["mode"]; S["tools"] = [t.get("name") for t in body.get("tools", [])]
    if m in ERR: return fail(m)
    if m == "langsom": await asyncio.sleep(3600)
    done = any(isinstance(x["content"], list) and any(c.get("type") == "tool_result" for c in x["content"]) for x in body["messages"][-1:])

    async def out():
        ev = lambda k, d: f"event: {k}\ndata: {json.dumps({'type': k, **d})}\n\n"
        yield ev("message_start", {"message": {"id": "msg_sim", "type": "message", "role": "assistant", "model": body["model"], "content": [], "stop_reason": None, "stop_sequence": None, "usage": {"input_tokens": 1, "output_tokens": 1}}})
        yield ev("content_block_start", {"index": 0, "content_block": {"type": "text", "text": ""}})
        for w in TEXT.get(m, TEXT["ok"]).split(" "):
            yield ev("content_block_delta", {"index": 0, "delta": {"type": "text_delta", "text": w + " "}}); await asyncio.sleep(.02)
        yield ev("content_block_stop", {"index": 0})
        yield ev("message_delta", {"delta": {"stop_reason": "end_turn", "stop_sequence": None}, "usage": {"output_tokens": 9}}); yield ev("message_stop", {})
    return StreamingResponse(out(), media_type="text/event-stream")


if __name__ == "__main__": uvicorn.run(app, port=8200, log_level="warning")
