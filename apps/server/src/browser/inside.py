"""Runs inside a browser's sandbox, where there is no network. It offers the one way out (a proxy outside, over a socket file)
and the one way in (the browser's remote control, over another socket file), then starts the browser and ends with it."""
import asyncio, os, signal, sys

OUT, CONTROL = "/link/out.sock", "/link/control.sock"
PROXY_PORT, CONTROL_PORT = 3128, 9222

async def pump(reader, writer):
    try:
        while data := await reader.read(65536):
            writer.write(data); await writer.drain()
    except (ConnectionError, OSError): pass
    finally:
        try: writer.write_eof()
        except (OSError, RuntimeError): pass

def joined(connect):
    async def handle(reader, writer):
        try: r, w = await connect()
        except OSError: return writer.close()
        try: await asyncio.gather(pump(reader, w), pump(r, writer))
        finally: w.close(); writer.close()
    return handle

async def main():
    await asyncio.start_server(joined(lambda: asyncio.open_unix_connection(OUT)), "127.0.0.1", PROXY_PORT)
    await asyncio.start_unix_server(joined(lambda: asyncio.open_connection("127.0.0.1", CONTROL_PORT)), CONTROL)
    os.chmod(CONTROL, 0o600)
    browser = await asyncio.create_subprocess_exec(*sys.argv[1:])
    for name in (signal.SIGTERM, signal.SIGINT): asyncio.get_running_loop().add_signal_handler(name, browser.terminate)
    sys.exit(await browser.wait())

asyncio.run(main())
