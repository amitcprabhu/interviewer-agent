import asyncio
import json
import os
import re
import time
from typing import Any

import httpx

AI_SERVICE_URL = os.getenv("AI_SERVICE_URL", "http://127.0.0.1:8000").rstrip("/")
CASES = [
    {
        "id": "java_early_easy_short",
        "request": {
            "role": "java",
            "experience": "early",
            "difficulty": "easy",
            "answerLength": "short",
            "questionCount": 3,
        },
    },
    {
        "id": "backend_senior_difficult_long",
        "request": {
            "role": "backend",
            "experience": "senior",
            "difficulty": "difficult",
            "answerLength": "long",
            "questionCount": 3,
        },
    },
    {
        "id": "oop_mid_moderate_short",
        "request": {
            "role": "oop",
            "experience": "mid",
            "difficulty": "moderate",
            "answerLength": "short",
            "questionCount": 3,
        },
    },
]
LANGUAGE_TERMS = re.compile(
    r"\b(python|java|javascript|typescript|c\+\+|c#|ruby|php|kotlin|swift|go|rust)\b",
    re.IGNORECASE,
)


def inspect_result(case: dict[str, Any], result: dict[str, Any], elapsed_ms: int) -> dict[str, Any]:
    request = case["request"]
    questions = result.get("questions")
    issues = []
    if result.get("difficulty") != request["difficulty"] or result.get("answerLength") != request["answerLength"]:
        issues.append("response metadata does not match the request")
    if not isinstance(questions, list) or len(questions) != request["questionCount"]:
        issues.append("question count does not match request")
        questions = questions if isinstance(questions, list) else []

    prompts = []
    for question in questions:
        if not isinstance(question, dict):
            issues.append("a question is not an object")
            continue
        prompt = question.get("prompt")
        focus = question.get("focus")
        rubric = question.get("rubric")
        if not isinstance(prompt, str) or not prompt.strip() or not isinstance(focus, str) or not focus.strip():
            issues.append("a question has a missing prompt or focus")
        else:
            prompts.append(prompt.strip().casefold())
        if (
            not isinstance(rubric, list)
            or not 3 <= len(rubric) <= 6
            or not all(isinstance(item, str) and item.strip() for item in rubric)
        ):
            issues.append("a question has an invalid rubric")
    if len(prompts) != len(questions) or len(set(prompts)) != len(prompts):
        issues.append("question prompts are missing or duplicated")
    if request["role"] == "oop" and any(
        LANGUAGE_TERMS.search(f"{question.get('prompt', '')} {question.get('focus', '')}")
        for question in questions
        if isinstance(question, dict)
    ):
        issues.append("Basic OOP output mentions a programming language")

    return {
        "case": case["id"],
        "passed": not issues,
        "issues": issues,
        "elapsed_ms": elapsed_ms,
        "model": result.get("model"),
        "questions": questions,
    }


async def run_quality_check() -> int:
    results = []
    async with httpx.AsyncClient(timeout=180.0) as client:
        for case in CASES:
            started = time.perf_counter()
            response = await client.post(
                f"{AI_SERVICE_URL}/api/interview/start",
                json=case["request"],
            )
            response.raise_for_status()
            results.append(
                inspect_result(
                    case,
                    response.json(),
                    round((time.perf_counter() - started) * 1000),
                )
            )

    print(json.dumps(results, indent=2))
    return 0 if all(result["passed"] for result in results) else 1


if __name__ == "__main__":
    raise SystemExit(asyncio.run(run_quality_check()))
