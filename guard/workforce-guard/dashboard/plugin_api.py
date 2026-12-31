"""GET /api/plugins/workforce-guard/health: asks the copy of the guard that Hermes loaded, not the files on disk."""
from fastapi import APIRouter, HTTPException

router = APIRouter()

@router.get("/health")
def health(nonce: str = ""):
    from hermes_cli.plugins import get_plugin_manager
    manager = get_plugin_manager()
    plugin = next((p for p in manager._plugins.values() if getattr(getattr(p, "manifest", None), "name", "") == "workforce-guard"), None)
    guard = getattr(plugin, "module", None)
    if plugin is None or not plugin.enabled or not hasattr(guard, "health"): raise HTTPException(503, "The guard is not loaded")
    active = {getattr(f, "__name__", type(f).__name__) for calls in (*manager._hooks.values(), *manager._middleware.values()) for f in calls if getattr(f, "__module__", "") == guard.__name__}
    if missing := {"pre_tool", "post_tool", "relabel", "pre_llm", "hold_new_tasks", "check_request", "answered", "Second"} - active: raise HTTPException(503, "The guard is loaded but not active: " + ", ".join(sorted(missing)))
    return guard.health(nonce[:64])
