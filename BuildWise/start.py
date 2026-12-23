#!/usr/bin/env python3
"""BuildWise one-click launcher: sets everything up, starts the project and opens the dashboard."""
import hashlib, os, shutil, socket, subprocess, sys, time, urllib.request, venv, webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent
os.chdir(ROOT)
WIN = os.name == "nt"
VENV = ROOT / ".venv"
PY = VENV / ("Scripts/python.exe" if WIN else "bin/python")
FALLBACK_DEPS = ["fastapi", "uvicorn[standard]", "httpx", "pydantic", "pydantic-settings", "pandas"]
NEEDED = ["app/main.py", "app/models.py", "app/orchestrator.py", "app/registry.py", "app/storage.py",
          "app/location.py", "app/live.py", "app/security.py"]


def say(msg): print(f"\n>> {msg}", flush=True)


def die(msg):
    print(f"\n[!] {msg}\n")
    if WIN: input("Press Enter to close...")
    sys.exit(1)


def free_port(start=8000):
    for p in range(start, start + 20):
        with socket.socket() as s:
            if s.connect_ex(("127.0.0.1", p)) != 0:
                return p
    die("No free port between 8000 and 8019.")


def start_studio():
    """Start the 3D house builder (Node.js) on port 3000."""
    studio = ROOT / "BuildWise-Studio"
    npm = shutil.which("npm")
    if not npm:
        say("Node.js is not installed, so 'Build your home' is off. Install it from nodejs.org.")
        return None
    with socket.socket() as s:
        if s.connect_ex(("127.0.0.1", 3000)) == 0:
            say("Port 3000 is already in use: assuming the house builder is already running.")
            return None
    if not (studio / ".env").exists():
        shutil.copy(studio / ".env.example", studio / ".env")
    if not (studio / "node_modules" / "vite").exists():
        say("Installing the house builder (first run only)...")
        if subprocess.call([npm, "install", "--legacy-peer-deps"], cwd=studio) != 0:
            say("Installing the house builder failed; the rest of the site will still start.")
            return None
    return subprocess.Popen([npm, "run", "dev"], cwd=studio, env=dict(os.environ, PORT="3000"))


def main():
    if sys.version_info < (3, 10):
        die("Python 3.10 or newer is required. Install it from python.org (tick 'Add Python to PATH').")
    missing = [f for f in NEEDED if not (ROOT / f).exists()]
    if missing:
        die("These project files are missing: " + ", ".join(missing) +
            "\nThis folder looks like a partial update. Unzip it ON TOP of your full BuildWise project, then run this again.")

    if not PY.exists():
        say("Creating a private Python environment (first run only)...")
        venv.create(VENV, with_pip=True)

    req = ROOT / "requirements.txt"
    marker = VENV / ".deps_ok"
    sig = hashlib.sha256(req.read_bytes() if req.exists() else "|".join(FALLBACK_DEPS).encode()).hexdigest()
    if not marker.exists() or marker.read_text() != sig:
        say("Installing what the project needs (first run only, may take a few minutes)...")
        cmd = [str(PY), "-m", "pip", "install", "--disable-pip-version-check", "-q"]
        cmd += ["-r", str(req)] if req.exists() else FALLBACK_DEPS
        if subprocess.call(cmd) != 0:
            die("Installing the requirements failed. Check your internet connection and run this again.")
        marker.write_text(sig)

    env_file, example = ROOT / ".env", ROOT / ".env.example"
    if not env_file.exists() and example.exists():
        shutil.copy(example, env_file)
        say("Created .env from .env.example")

    port = 8000 if free_port(8000) == 8000 else free_port(8001)
    env = dict(os.environ, PYTHONUNBUFFERED="1", PATH=str(PY.parent) + os.pathsep + os.environ["PATH"])

    # 1) the 8 agents (ports 9101-9108) + live-data refresh, using the project's own script
    agents_dir = ROOT / "buildwise_agents_split" / "agents_split"
    agents = None
    script = agents_dir / ("run_all.bat" if WIN else "run_all.sh")
    if script.exists():
        say("Starting the 8 agents (on Windows each opens its own small window: leave them open)...")
        if WIN:
            subprocess.call(f'call "{script}"', shell=True, env=env, cwd=agents_dir)
        else:
            agents = subprocess.Popen(["bash", str(script)], env=env, cwd=agents_dir, start_new_session=True)
    else:
        say("Agents folder not found, starting only the main server.")

    start_studio()

    # 2) the main server
    say(f"Starting the main server on port {port}...")
    proc = subprocess.Popen([str(PY), "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", str(port)], env=env)
    url = f"http://127.0.0.1:{port}"
    for _ in range(90):
        if proc.poll() is not None:
            die("The server stopped while starting. Read the messages above for the reason.")
        try:
            urllib.request.urlopen(url + "/config", timeout=2)
            break
        except Exception:
            time.sleep(1)
    else:
        die("The server did not answer in 90 seconds.")

    # 3) give the agents time to load their data, then open the browser
    if script.exists():
        say("Waiting for the agents to load their data (up to 60 seconds)...")
        for _ in range(30):
            try:
                import json
                h = json.load(urllib.request.urlopen(url + "/health", timeout=5))
                if h.get("healthy_agents") == h.get("total_agents"):
                    break
            except Exception:
                pass
            time.sleep(2)

    say(f"Ready!  Client page: {url}/client/   Dashboard: {url}/dashboard/   Admin: {url}/admin/   (close this window or press Ctrl+C to stop)")
    webbrowser.open(url + "/client/")
    try:
        proc.wait()
    except KeyboardInterrupt:
        proc.terminate()
    finally:
        if agents and agents.poll() is None:
            import signal
            try: os.killpg(agents.pid, signal.SIGTERM)
            except Exception: pass


if __name__ == "__main__":
    main()
