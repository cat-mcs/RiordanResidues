"""Release check for the site, in Chrome's and Safari's engines (Playwright): every page loads without errors, the
shop draws its ten posters in shape order, moving between pages works, Design responds, and Buy sends the poster on
screen to /api/checkout in a form the shop's own server code accepts, and a shared link opens its poster. Run: python3 scripts/check-site.py
Needs: pip install playwright && python3 -m playwright install chromium webkit; and npm install (for the server check)."""
import base64, functools, http.server, json, socketserver, subprocess, sys, threading
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
results = []
def check(name, ok, detail=""):
    results.append(ok); print(("PASS " if ok else "FAIL ") + name + ("" if ok or not detail else f"  [{detail}]"), flush=True)

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
server = socketserver.TCPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(ROOT)))
threading.Thread(target=server.serve_forever, daemon=True).start()
SITE = f"http://127.0.0.1:{server.server_address[1]}/index.html"
price = subprocess.run(["node", "--input-type=module", "-e", "import { engine } from './server/render.mjs'; const s = engine.SHOP; console.log(new Intl.NumberFormat('en-IE', { style: 'currency', currency: s.currency, minimumFractionDigits: 0 }).format(s.price))"],
                       cwd=ROOT, capture_output=True, text=True).stdout.strip()
accepts = lambda body: subprocess.run(["node", "--input-type=module", "-e",
    "import { readOrder } from './server/order.mjs'; readOrder(JSON.parse(process.argv[1]));", body], cwd=ROOT, capture_output=True, text=True)

with sync_playwright() as p:
    for engine in ("chromium", "webkit"):
        br = getattr(p, engine).launch(); pg = br.new_page(viewport={"width": 1440, "height": 900}); errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto(SITE + "#shop"); pg.evaluate("localStorage.clear()"); pg.reload(); pg.wait_for_timeout(7000)
        drawn = pg.evaluate("""[...document.querySelectorAll('#shopGrid canvas')].filter(c => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
            let n = 0; for (let i = 0; i < d.length; i += 4000) if (d[i] !== d[0]) n++; return n > 5; }).length""")
        check(f"{engine}: shop draws its 10 posters", drawn == 10, f"{drawn} drawn")
        shapes = pg.evaluate("[...document.querySelectorAll('.card .cap strong')].map(e => e.textContent.split(' ').pop())")
        order = ["Mandala", "Quilt", "Square", "Tiles", "Diamond"]
        check(f"{engine}: light then dark, each in shape order", shapes == order * 2, str(shapes))
        for route, how in (("about", lambda: pg.click(".about-link")), ("design", lambda: pg.click('#tabs a[data-route="design"]')),
                           ("poster", lambda: pg.click('#tabs a[data-route="poster"]')), ("shop", lambda: pg.click('#tabs a[data-route="shop"]'))):
            how(); pg.wait_for_timeout(1800)
            check(f"{engine}: goes to {route}", pg.evaluate("[...document.querySelectorAll('.view')].filter(v => !v.hidden).map(v => v.id)") == [f"view-{route}"])
        pg.click('#tabs a[data-route="design"]'); pg.wait_for_timeout(2000)
        art = lambda: pg.evaluate("document.getElementById('art').toDataURL().length")
        a0 = art(); pg.click("#lay-quilt"); pg.click("#pal-midnight"); pg.fill("#modnum", "5"); pg.press("#modnum", "Enter"); pg.wait_for_timeout(1500)
        check(f"{engine}: design responds to shape, colour and modulus", art() != a0)
        sent = []
        def fake(route):
            sent.append(route.request.post_data)
            route.fulfill(status=200, content_type="application/json", body=json.dumps({"url": SITE.replace("index.html", "fake-checkout")}))
        pg.route("**/api/checkout", fake)
        pg.click("#toPoster"); pg.wait_for_timeout(2500)
        check(f"{engine}: Buy shows the price ({price})", pg.inner_text("#pBuyLabel") == f"Buy · {price}", pg.inner_text("#pBuyLabel"))
        design = pg.evaluate("Poster.design()")
        with pg.expect_navigation(): pg.click("#pBuy")
        body = json.loads(sent[0]) if sent else {}
        check(f"{engine}: Buy sends the poster on screen and goes to checkout", body.get("design") == design and "fake-checkout" in pg.url)
        r = accepts(sent[0] if sent else "{}")
        check(f"{engine}: the shop's server accepts that order", r.returncode == 0, r.stderr[-200:])
        # Share copies a link to the poster (read back in Chromium; WebKit can't read the clipboard here, so it's sent one)
        pg.goto(SITE + "#poster"); pg.wait_for_timeout(1500); pg.fill("#pTitle", "Shared poster")
        if engine == "chromium":
            pg.context.grant_permissions(["clipboard-read", "clipboard-write"])
            pg.click("#pShare"); pg.wait_for_timeout(300); link = pg.evaluate("navigator.clipboard.readText()")
        else:
            poster = {"design": design, "title": "Shared poster", "edited": {"title": True}}
            link = f"{SITE}?p={base64.urlsafe_b64encode(json.dumps(poster).encode()).decode().rstrip('=')}#poster"
        pg.evaluate("localStorage.clear()"); pg.goto(link); pg.wait_for_timeout(2500)
        check(f"{engine}: a shared link opens its poster", pg.input_value("#pTitle") == "Shared poster" and pg.evaluate("Poster.design()") == design
              and "?p=" not in pg.url, link[:80])
        pg.goto(SITE + "?p=nonsense#poster"); pg.wait_for_timeout(1500)
        check(f"{engine}: a broken link opens the last poster instead", pg.input_value("#pTitle") == "Shared poster")
        og = pg.get_attribute('meta[property="og:image"]', "content") or ""
        check(f"{engine}: link previews have their image", og.startswith("https://") and (ROOT / og.rsplit("/", 1)[-1]).is_file(), og)
        check(f"{engine}: no page errors", not errs, "; ".join(errs[:3]))
        br.close()
server.shutdown()
print(f"\n{sum(results)} passed, {len(results) - sum(results)} failed")
sys.exit(0 if all(results) else 1)
