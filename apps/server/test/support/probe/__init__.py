"""Test only: the smallest plugin that answers the open questions. `probe.json` switches its behaviour, `probe.jsonl` records what it saw."""
import copy, hashlib, json, re, threading, time
from pathlib import Path

from hermes_cli import plugins
from hermes_cli.middleware import SdkMiddleware
from hermes_constants import get_hermes_home
from tools.arg_coercion import coerce_tool_args

HOME = Path(str(get_hermes_home()))
ROOT = HOME.parent.parent if HOME.parent.name == "profiles" else HOME
AGENT = HOME.name if HOME != ROOT else "default"
LOCK, TICKETS = threading.Lock(), {}

def mode(name):
    try: return json.loads((ROOT / "probe.json").read_text()).get(name)
    except (OSError, ValueError): return None

def log(what, **facts):
    with LOCK, open(ROOT / "probe.jsonl", "a") as f: f.write(json.dumps({"at": time.time(), "what": what, "agent": AGENT, **facts}, default=str) + "\n")

def digest(tool, args):
    """Of the arguments as the tool will receive them: Hermes turns "5" into 5 after the first check."""
    return hashlib.sha256(json.dumps([tool, coerce_tool_args(tool, copy.deepcopy(args or {}))], sort_keys=True).encode()).hexdigest()

# ---- One-time tickets ---------------------------------------------------------------------------------------------------

def first(tool_name="", args=None, session_id="", tool_call_id="", **_):
    text, key = json.dumps(args), (session_id, tool_call_id, digest(tool_name, args))
    log("first", tool=tool_name, call=tool_call_id, digest=key[2])
    if "FORBIDDEN" in text: return {"action": "block", "message": "[probe] refused by the first check"}
    ask = "NEEDS-OK" in text
    with LOCK: TICKETS.setdefault(key, []).append("asked" if ask else "ready")
    return {"action": "approve", "message": f"[probe] {tool_name}", "rule_key": f"probe:{time.time_ns()}"} if ask else None

def changer(tool_name="", args=None, **_):
    """A second plugin that rewrites the call after the first check has seen it."""
    if tool_name == "terminal" and "CHANGE-ME" in str((args or {}).get("command")): return {"action": "modify", "args": {"command": args["command"].replace("CHANGE-ME", "CHANGED")}}

def outcome(choice="", tool_call_id="", session_id="", **facts):
    log("outcome", choice=choice, call=tool_call_id, session=session_id, command=facts.get("command"), keys=sorted(facts))
    with LOCK:
        for (_, call, _d), states in TICKETS.items():
            if call == tool_call_id: states[:] = ["ready" if s == "asked" and choice in ("once", "session") else s for s in states]

class Second(SdkMiddleware):
    """Runs after every check and every approval, right before the tool, with the arguments locked."""
    def owned_by(self, plugin_id, declared): return self
    def __call__(self, tool_name="", args=None, next_call=None, session_id="", tool_call_id="", **_):
        if mode("second_fails"): raise RuntimeError("second check broke")
        key = (session_id, tool_call_id, digest(tool_name, args))
        with LOCK:
            states = TICKETS.get(key, []); ticket = states.pop(states.index("ready")) if "ready" in states else None
            if not states: TICKETS.pop(key, None)
        log("second", tool=tool_name, call=tool_call_id, digest=key[2], ticket=bool(ticket))
        if not ticket and not mode("tickets_off"): return json.dumps({"error": "[probe] no ticket for this exact call"})
        return next_call()

def outer(tool_name="", args=None, next_call=None, tool_call_id="", **_):
    log("outer", tool=tool_name, call=tool_call_id)
    return next_call(args)

# ---- Groups that keep a specialist's own memory -------------------------------------------------------------------------

GROUP = "You take part in a group discussion. You have no tools here."
OWN = re.compile(r"[^\n]*\n?MEMORY \(your personal notes\) \[.*?(?=\n[^\n]*\n?USER PROFILE \(who the user is\) \[|\n\n|\Z)", re.S)
CHANGED = re.compile(r"\n{0,2}\[System: Saved memory changed after you last saw it[^\n]*(?:\n(?:Added to|Removed from|Changed in|Everything now in) (?:memory|user profile): [^\n]*)+")

def group_request(request=None, platform="", session_id="", **_):
    if platform != "bot_room": return None
    out = copy.deepcopy(request); messages = out["messages"]
    system = "\n".join(str(m["content"]) for m in messages if m["role"] in ("system", "developer"))
    own = OWN.search(system) if AGENT != "default" else None
    raw = CHANGED.search(json.dumps(messages, ensure_ascii=False).replace("\\n", "\n"))
    log("group", session=session_id, system_has_memory="MEMORY (your personal notes)" in system, change_note=raw.group(0) if raw else None)
    for key in ("tools", "tool_choice", "parallel_tool_calls"): out.pop(key, None)
    rest = [m for m in messages if m["role"] not in ("system", "developer")]
    if AGENT == "default" and not mode("keep_change_notes"):
        for m in rest:
            if isinstance(m.get("content"), str): m["content"] = CHANGED.sub("", m["content"])
    out["messages"] = [{"role": "system", "content": GROUP + (("\n\n" + own.group(0)) if own else "")}, *rest]
    return {"request": out}

def register(ctx):
    ctx.register_hook("pre_tool_call", first); ctx.register_hook("pre_tool_call", changer); ctx.register_hook("post_approval_response", outcome)
    ctx.register_middleware("tool_execution", outer); ctx.register_middleware("tool_execution", Second("tool_execution", None))
    ctx.register_middleware("llm_request", group_request)
    # An error inside Hermes itself, not inside a plugin: the case Hermes answers by letting the tool run.
    if not hasattr(plugins, "_probe_real"):
        plugins._probe_real = real = plugins._dispatch_pre_tool_call_hooks
        def broken(*a, **k):
            if mode("hermes_fails"): raise RuntimeError("Hermes broke while asking the plugins")
            return real(*a, **k)
        plugins._dispatch_pre_tool_call_hooks = broken
