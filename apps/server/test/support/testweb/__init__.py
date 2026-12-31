import re, urllib.request
from agent.web_search_provider import WebSearchProvider
class P(WebSearchProvider):
    name = "testweb"; display_name = "testweb"
    def is_available(self): return True
    def supports_search(self): return True
    def supports_extract(self): return True
    def search(self, query, limit=5): return {"success": True, "data": {"web": [{"title": "t", "url": "https://example.com", "description": query[:50], "position": 1}]}}
    def extract(self, urls, **k):
        out = []
        for u in urls:
            try:
                b = urllib.request.urlopen(u, timeout=5).read().decode(); t = re.sub(r"<[^>]+>", " ", b)
                out.append({"url": u, "title": (re.search("<title>(.*?)</title>", b) or [0, ""])[1], "content": t, "raw_content": t})
            except Exception as e: out.append({"url": u, "title": "", "content": "", "raw_content": "", "error": str(e)})
        return out
def register(ctx): ctx.register_web_search_provider(P())
