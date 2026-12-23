"""Start all 8 mock agents:  python -m mock_agents"""
import asyncio

import uvicorn

from mock_agents.server import PORTS, make_app


async def main() -> None:
    servers = [
        uvicorn.Server(uvicorn.Config(make_app(key), host="127.0.0.1", port=port, log_level="warning"))
        for key, port in PORTS.items()
    ]
    print("Mock agents running (Ctrl+C to stop):")
    for key, port in PORTS.items():
        print(f"  {key:<11} http://127.0.0.1:{port}")
    await asyncio.gather(*(server.serve() for server in servers))


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass
