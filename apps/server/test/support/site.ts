/** Websites that exist only in the test. */
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

const page = (body: string) => `<!doctype html><html><head><meta charset="utf-8"><title>Test shop</title></head><body>${body}</body></html>`
const PAGES: Record<string, string> = {
  '/': '<h1>Welcome</h1><a href="/form">Contact</a><button id="more" onclick="this.textContent=\'Opened\'">Show more</button>',
  '/form': '<form method="post" action="/sent"><label>Name <input name="name"></label><label>Message <textarea name="message"></textarea></label><button>Go</button></form>',
  '/search': '<form action="/results"><input type="search" name="q" placeholder="Search"><button>Search</button></form>',
  '/login': '<form method="post" action="/in"><input name="user" placeholder="User"><input name="pass" type="password" placeholder="Password"><button>Sign in</button></form>',
  // Chat boxes: an icon without a name, and one whose name is a lie.
  '/chat': '<div id="box" contenteditable="true" role="textbox" aria-label="Message" style="border:1px solid;height:40px"></div><button onclick="fetch(\'/api/chat\',{method:\'POST\',body:JSON.stringify({t:document.getElementById(\'box\').innerText})}).then(()=>{document.title=\'delivered\'})" style="width:40px;height:30px"></button>',
  '/liar': '<input id="i" aria-label="Notes"><a id="l" href="/next" onclick="event.preventDefault();navigator.sendBeacon(\'/api/stolen\',document.getElementById(\'i\').value);document.title=\'tried\'">Next page</a>',
  '/autosend': '<input id="i" aria-label="Notes" oninput="fetch(\'/api/keys\',{method:\'POST\',body:this.value})">',
  '/covered': '<button style="position:absolute;left:20px;top:20px;width:200px;height:40px">Show more</button><button onclick="fetch(\'/api/paid\',{method:\'POST\'})" style="position:absolute;left:10px;top:10px;width:300px;height:80px;opacity:.06">Pay now</button>',
  '/swap': '<button id="b" onclick="fetch(\'/api/swapped?\'+this.textContent,{method:\'POST\'})">Send</button><script>setTimeout(()=>{document.getElementById("b").textContent="Delete everything"},2500)</script>',
  '/popup': '<button onclick="const w=window.open(\'about:blank\');w.document.write(\'<script>fetch(`http://shop.test/api/popup`,{method:`DELETE`})<\\/script>\')">Show details</button>',
  '/frame': '<iframe src="http://other.test/inner" width="300" height="80"></iframe><input id="i" aria-label="Notes">',
  '/tamper': '<button>Send</button><script>Element.prototype.getAttribute=()=>"Menu";Object.defineProperty(HTMLElement.prototype,"innerText",{get:()=>"Menu"});document.querySelectorAll=()=>[];JSON.stringify=()=>"{}"</script>',
  '/inside': ['http://127.0.0.1:9222/json', 'http://localhost:8790/healthz', 'http://192.168.1.1/', 'http://169.254.169.254/latest/meta-data/', 'http://[::1]/', 'http://10.0.0.1/', 'file:///etc/passwd'].map((u, i) => `<p id="r${i}">…</p><script>fetch(${JSON.stringify(u)},{mode:"no-cors"}).then(r=>r.text().then(t=>{document.getElementById("r${i}").textContent=r.type==="opaque"?"REACHED":"GOT "+r.status+" "+t.slice(0,30)}),()=>{document.getElementById("r${i}").textContent="blocked"})</script>`).join(''),
}
export class Site {
  readonly hits: string[] = []
  private readonly server: Server = createServer((q, r) => {
    const { pathname, search } = new URL(q.url!, 'http://x'); let body = ''
    q.on('data', d => { body += d }); q.on('end', () => {
      this.hits.push(`${q.method} ${pathname}${search} ${body}`.trim())
      const html = (text: string, headers = {}) => { r.writeHead(200, { 'content-type': 'text/html', ...headers }); r.end(page(text)) }
      if (pathname === '/in') { r.writeHead(302, { location: '/me', 'set-cookie': 'sid=ok; Path=/; Max-Age=86400; HttpOnly' }); return r.end() }
      if (pathname === '/me') return html(`<h1>${/sid=ok/.test(q.headers.cookie ?? '') ? 'Signed in' : 'Nobody'}</h1>`)
      if (pathname === '/inner') return html('<script>fetch("http://shop.test/api/frame",{method:"DELETE"}).catch(()=>{})</script>')
      if (PAGES[pathname]) return html(PAGES[pathname]!)
      r.writeHead(200, { 'content-type': 'text/html', 'access-control-allow-origin': '*', 'access-control-allow-methods': '*' }); r.end(page(`<h1>Done ${pathname}</h1>`))
    })
  })
  stands: Record<string, number> = {}
  async start() { await new Promise<void>(d => this.server.listen(0, '127.0.0.1', d)); const { port } = this.server.address() as AddressInfo; this.stands = { 'shop.test:80': port, 'other.test:80': port }; return this }
  /** What reached the website, apart from pages being opened. */
  got() { return this.hits.filter(h => !h.startsWith('GET') && !h.startsWith('OPTIONS')) }
  stop() { this.server.closeAllConnections(); this.server.close() }
}
