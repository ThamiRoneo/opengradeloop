import asyncio

from app.services.grading import grading_service
from app.services.llm import llm_client


def test_grading_service_builds_messages(monkeypatch):
    called = {}

    async def fake_grade_with_vision(messages, model=None):
        called["messages"] = messages
        return {"scores": [{"name": "x", "score": 5, "max": 99}], "total_score": 5, "max_score": 99, "feedback": "ok"}

    monkeypatch.setattr(llm_client, "grade_with_vision", fake_grade_with_vision)
    res = asyncio.run(grading_service.grade("2+2=?", [], [{"name": "x", "max_points": 1}]))

    assert called["messages"][0]["role"] == "system"
    # Server-side normalization clamps to the rubric cap and recomputes totals.
    assert res["scores"] == [{"name": "x", "score": 1.0, "max": 1.0, "comment": ""}]
    assert res["total_score"] == 1.0
    assert res["max_score"] == 1.0
    assert res["graded_by"] == "llm"


def test_grading_service_accepts_alias_fields(monkeypatch):
    async def fake_grade_with_vision(messages, model=None):
        return {
            "criteria": [
                {
                    "criterion": "Correctness",
                    "points": 1,
                    "max_points": 1,
                    "rationale": "Working is correct and clearly shown.",
                }
            ],
            "total_score": 0,
            "max_score": 1,
            "feedback": "Correct working.",
        }

    monkeypatch.setattr(llm_client, "grade_with_vision", fake_grade_with_vision)
    res = asyncio.run(
        grading_service.grade("2+2=4", [], [{"name": "Correctness", "max_points": 1}])
    )

    assert res["total_score"] == 1.0
    assert res["max_score"] == 1.0
    assert res["scores"][0]["name"] == "Correctness"
    assert res["scores"][0]["score"] == 1.0
    assert res["scores"][0]["comment"] == "Working is correct and clearly shown."
    assert res["graded_by"] == "llm"


def test_grading_service_matches_rubric_name_case_insensitively(monkeypatch):
    async def fake_grade_with_vision(messages, model=None):
        return {
            "scores": [
                {"name": "correctness", "score": 2, "max": 2, "comment": "Good."}
            ],
            "feedback": "ok",
        }

    monkeypatch.setattr(llm_client, "grade_with_vision", fake_grade_with_vision)
    res = asyncio.run(
        grading_service.grade("x", [], [{"name": "Correctness", "max_points": 2}])
    )

    assert res["total_score"] == 2.0
    assert res["max_score"] == 2.0
    assert res["scores"][0]["name"] == "Correctness"


def test_grading_service_maps_single_criterion_result(monkeypatch):
    async def fake_grade_with_vision(messages, model=None):
        return {
            "scores": [
                {"name": "Overall", "points": 1, "max": 1, "comment": "Correct."}
            ],
            "feedback": "Correct.",
        }

    monkeypatch.setattr(llm_client, "grade_with_vision", fake_grade_with_vision)
    res = asyncio.run(
        grading_service.grade("x", [], [{"name": "Correctness", "max_points": 1}])
    )

    assert res["total_score"] == 1.0
    assert res["scores"][0]["name"] == "Correctness"
    assert res["scores"][0]["score"] == 1.0

def test_grading_service_rejects_empty_scores(monkeypatch):
    async def fake_grade_with_vision(messages, model=None):
        return {"scores": [], "feedback": "Correct working."}

    monkeypatch.setattr(llm_client, "grade_with_vision", fake_grade_with_vision)
    try:
        asyncio.run(grading_service.grade("2+2=4", [], [{"name": "Correctness", "max_points": 1}]))
        assert False, "expected ValueError"
    except ValueError:
        pass


def test_grading_service_rejects_entry_without_score_value(monkeypatch):
    async def fake_grade_with_vision(messages, model=None):
        return {
            "scores": [
                {"name": "Correctness", "comment": "Working is correct and clearly shown."}
            ],
            "feedback": "Correct working.",
        }

    monkeypatch.setattr(llm_client, "grade_with_vision", fake_grade_with_vision)
    try:
        asyncio.run(grading_service.grade("2+2=4", [], [{"name": "Correctness", "max_points": 1}]))
        assert False, "expected ValueError"
    except ValueError:
        pass


def test_grading_service_ignores_unknown_criterion_names_in_multi_criterion_rubric(monkeypatch):
    async def fake_grade_with_vision(messages, model=None):
        return {
            "scores": [
                {"name": "Correctness", "score": 1, "max": 1, "comment": "Right."},
                {"name": "MadeUp", "score": 100, "max": 100, "comment": "bad"},
            ],
            "feedback": "ok",
        }

    monkeypatch.setattr(llm_client, "grade_with_vision", fake_grade_with_vision)
    res = asyncio.run(
        grading_service.grade(
            "x",
            [],
            [
                {"name": "Correctness", "max_points": 1},
                {"name": "Method", "max_points": 2},
            ],
        )
    )

    assert res["total_score"] == 1.0
    assert res["max_score"] == 3.0
    assert len(res["scores"]) == 1
    assert res["scores"][0]["name"] == "Correctness"
