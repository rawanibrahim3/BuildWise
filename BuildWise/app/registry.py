from dataclasses import dataclass

from app.config import Settings


@dataclass(frozen=True)
class AgentDefinition:
    key: str
    name: str
    task_type: str
    base_url: str | None


class AgentRegistry:
    """Central directory mapping BuildWise task types to independent agent APIs."""

    DISPLAY_NAMES = {
        "property": "Property Agent",
        "investment": "Investment Agent",
        "planning": "Project Planning Agent",
        "workforce": "Workforce Agent",
        "budget": "Budget Agent",
        "risk": "Risk Agent",
        "material": "Material Agent",
        "report": "Decision & Report Agent",
    }

    def __init__(self, settings: Settings):
        urls = settings.agent_urls()
        self._agents = {
            key: AgentDefinition(
                key=key,
                name=self.DISPLAY_NAMES[key],
                task_type=key,
                base_url=(url.rstrip("/") if url else None),
            )
            for key, url in urls.items()
        }

    def get(self, task_type: str) -> AgentDefinition:
        if task_type not in self._agents:
            raise KeyError(f"Unsupported task type: {task_type}")
        return self._agents[task_type]

    def all(self) -> list[AgentDefinition]:
        return list(self._agents.values())
