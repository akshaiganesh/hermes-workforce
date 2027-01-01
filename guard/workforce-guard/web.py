"""The only way to the web for an agent of the team. Its settings name this provider and turn the others off, so without the guard it has no web tools."""
import asyncio, inspect
from agent.web_search_provider import WebSearchProvider



class Free:
    """Hermes's free services, called directly: its own switch for them is off for the team, so that nothing works without the guard.
    If the first service is busy, the next free one is tried."""
    def search(self, query, limit):
        from plugins.web.keyless_mcp import search_with_failover
        return search_with_failover("exa", query, limit)
    def extract(self, urls, **options):
        from plugins.web.keyless_mcp import extract_with_failover
        return extract_with_failover("exa", list(urls))


class GuardedWeb(WebSearchProvider):
    name = display_name = "workforce-guard"
    def __init__(self, problem, provider_name): self._problem, self._provider_name = problem, provider_name
    def is_available(self): return True
    def supports_search(self): return True
    def supports_extract(self): return True

    def _provider(self):
        from agent.web_search_registry import _registry
        if why := self._problem(): raise PermissionError(why)
        name = self._provider_name()
        if name == "free": return Free()
        found = _registry.merged().get(name) if name and name != self.name else None
        if found is None: raise PermissionError("web.workforce_provider does not name a web provider")
        return found
    def search(self, query, limit=5):
        try: return self._provider().search(query, limit)
        except Exception as error: return {"success": False, "error": f"[workforce-guard] {error}"}
    def extract(self, urls, **options):
        try: result = self._provider().extract(urls, **options)
        except Exception as error: return [{"url": u, "title": "", "content": "", "raw_content": "", "error": f"[workforce-guard] {error}"} for u in urls]
        return asyncio.run(result) if inspect.isawaitable(result) else result
