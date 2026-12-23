# BuildWise

A multi-agent platform for planning construction projects in Egypt, with a 3D house builder.

## Features

- **Client page:** describe the home you want to build and run a full project analysis.
- **8 specialist agents:** property, investment, planning, workforce, budget, risk, material, and report.
- **Dashboard:** run workflows and follow the results.
- **3D house builder:** design rooms and furniture, with an AI assistant (Gemini).
- **PDF report:** a dimensioned 2D floor plan, a top view of the 3D house, room areas, and room photos.

## Tech stack

Python (FastAPI), Node.js (Express), React, TypeScript, Vite, Three.js.

## Requirements

- Python 3.11 or newer
- Node.js 20.19 or newer
- A [Gemini API key](https://aistudio.google.com/apikey) for the house builder assistant

## Getting started

1. Clone the repository.
2. Copy `BuildWise-Studio/.env.example` to `BuildWise-Studio/.env` and set `GEMINI_API_KEY`.
3. Start everything:
   - Windows: run `START.bat`
   - macOS / Linux: run `python3 start.py`

The first run installs the dependencies, so it needs an internet connection.

| Page | Address |
| --- | --- |
| Client page | http://127.0.0.1:8000/client/ |
| Dashboard | http://127.0.0.1:8000/dashboard/ |
| House builder | http://127.0.0.1:8000/build |
| API docs | http://127.0.0.1:8000/docs |

If port 8000 is busy, use the address shown in the terminal.

## Project structure

| Folder | Contents |
| --- | --- |
| `app/` | Orchestrator API, client page, and dashboard |
| `buildwise_agents_split/` | The specialist agents |
| `data_production/` | Data used by the agents |
| `BuildWise-Studio/` | 3D house builder |
| `tests/` | Tests |

More details about the orchestrator and the agent contract: [ORCHESTRATOR.md](ORCHESTRATOR.md).

## Security note

Never commit `.env` files. The house builder has no user login, so don't expose it publicly without adding authentication and request limits.
