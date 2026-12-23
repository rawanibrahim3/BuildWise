import pytest
from pydantic import ValidationError

from app.models import TaskInput, WorkflowRequest


def test_task_input_rejects_empty_payload():
    with pytest.raises(ValidationError):
        TaskInput(task_type="budget", payload={})


def test_task_input_rejects_unknown_task_type():
    with pytest.raises(ValidationError):
        TaskInput(task_type="unknown", payload={"amount": 100})


def test_workflow_requires_at_least_one_task():
    with pytest.raises(ValidationError):
        WorkflowRequest(tasks=[])


def test_workflow_rejects_more_than_twenty_tasks():
    with pytest.raises(ValidationError):
        WorkflowRequest(tasks=[{"task_type": "budget", "payload": {"x": 1}} for _ in range(21)])


def test_workflow_rejects_duplicate_task_ids():
    from uuid import uuid4
    shared_id = uuid4()
    task = {"task_type": "budget", "payload": {"x": 1}, "task_id": shared_id}
    with pytest.raises(ValidationError):
        WorkflowRequest(tasks=[task, task])


def test_workflow_client_budget_must_be_positive():
    task = {"task_type": "property", "payload": {"location": "New Cairo, Egypt"}}
    assert WorkflowRequest(tasks=[task], client_budget_egp=15_000_000).client_budget_egp == 15_000_000
    assert WorkflowRequest(tasks=[task]).client_budget_egp is None
    for bad in (0, -5, 1e13):
        with pytest.raises(ValidationError):
            WorkflowRequest(tasks=[task], client_budget_egp=bad)
