import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

from ai_service.app import Question, app, workflow_graph


class FakeStructuredModel:
    def __init__(self, responses):
        self.responses = list(responses)
        self.prompts = []
        self.schemas = []

    def with_structured_output(self, schema, include_raw=False):
        self.schemas.append(schema)
        if not include_raw:
            raise AssertionError("Question generation must expose parsing errors for retry.")
        fake_model = self

        class FakeRunnable:
            async def ainvoke(self, messages):
                fake_model.prompts.append(messages)
                return fake_model.responses.pop(0)

        return FakeRunnable()


def structured_response(prompts, parsing_error=None):
    questions = [
        Question(
            prompt=prompt,
            focus="Role fundamentals",
            rubric=["Correctness", "Explanation", "Example"],
        )
        for prompt in prompts
    ]
    return {"parsed": SimpleNamespace(questions=questions), "parsing_error": parsing_error}


class AiServiceApiTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)

    def test_start_interview_dispatches_to_the_graph_with_validated_input(self):
        result = {
            "questions": [{
                "prompt": "What is encapsulation?",
                "focus": "Object-oriented fundamentals",
                "rubric": ["Definition", "Purpose", "Example"],
            }],
            "model": "qwen3:4b",
            "difficulty": "easy",
            "answerLength": "short",
            "questionCount": 1,
        }
        with patch.object(workflow_graph, "ainvoke", new=AsyncMock(return_value={"result": result})) as invoke:
            response = self.client.post("/api/interview/start", json={
                "role": "oop",
                "experience": "early",
                "difficulty": "easy",
                "answerLength": "short",
                "questionCount": 1,
            })

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), result)
        invoke.assert_awaited_once_with({
            "task": "start",
            "payload": {
                "role": "oop",
                "experience": "early",
                "difficulty": "easy",
                "answerLength": "short",
                "questionCount": 1,
            },
        })

    def test_rejects_unsupported_roles_before_running_the_graph(self):
        with patch.object(workflow_graph, "ainvoke", new=AsyncMock()) as invoke:
            response = self.client.post("/api/interview/start", json={
                "role": "unsupported",
                "experience": "early",
                "difficulty": "easy",
                "answerLength": "short",
                "questionCount": 1,
            })

        self.assertEqual(response.status_code, 422)
        invoke.assert_not_awaited()

    def test_accepts_new_answer_styles_for_generation_evaluation_and_reports(self):
        async def return_requested_style(state):
            return {"result": {"answerLength": state["payload"]["answerLength"]}}

        with patch.object(
            workflow_graph,
            "ainvoke",
            new=AsyncMock(side_effect=return_requested_style),
        ):
            for style in ("one-line", "one-word", "true-false"):
                with self.subTest(style=style):
                    start = self.client.post("/api/interview/start", json={
                        "role": "java",
                        "experience": "early",
                        "difficulty": "easy",
                        "answerLength": style,
                        "questionCount": 1,
                    })
                    self.assertEqual(start.status_code, 200)
                    self.assertEqual(start.json()["answerLength"], style)

                    evaluation = self.client.post("/api/interview/evaluate", json={
                        "question": "True or false: Java is a programming language.",
                        "focus": "Java fundamentals",
                        "rubric": ["Correct choice", "Accuracy", "Relevance"],
                        "difficulty": "easy",
                        "answerLength": style,
                        "answer": "True",
                    })
                    self.assertEqual(evaluation.status_code, 200)
                    self.assertEqual(evaluation.json()["answerLength"], style)

                    report = self.client.post("/api/interview/report", json={
                        "role": "Java engineering",
                        "experience": "early career",
                        "difficulty": "easy",
                        "answerLength": style,
                        "answers": [{
                            "question": "True or false: Java is a programming language.",
                            "answer": "True",
                            "evaluation": {
                                "score": 5,
                                "summary": "Correct.",
                                "strengths": ["Accurate"],
                                "improvements": ["None"],
                            },
                        }],
                    })
                    self.assertEqual(report.status_code, 200)
                    self.assertEqual(report.json()["answerLength"], style)

    def test_retries_duplicate_questions_once_and_returns_the_corrected_result(self):
        model = FakeStructuredModel([
            structured_response(["Repeated question", "Repeated question"]),
            structured_response(["What is a class?", "How does inheritance work?"]),
        ])
        with patch("ai_service.app.model", model):
            response = self.client.post("/api/interview/start", json={
                "role": "java",
                "experience": "early",
                "difficulty": "easy",
                "answerLength": "short",
                "questionCount": 2,
            })

        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.json()["questions"]), 2)
        self.assertEqual(len(model.prompts), 2)
        self.assertIn("duplicate questions", model.prompts[1][0][1])

    def test_retries_when_structured_output_cannot_be_parsed(self):
        model = FakeStructuredModel([
            {"parsed": None, "parsing_error": ValueError("invalid structured output")},
            structured_response(["What is a class?"]),
        ])
        with patch("ai_service.app.model", model):
            response = self.client.post("/api/interview/start", json={
                "role": "java",
                "experience": "early",
                "difficulty": "easy",
                "answerLength": "short",
                "questionCount": 1,
            })

        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(model.prompts), 2)
        self.assertIn("required question schema", model.prompts[1][0][1])

    def test_returns_a_clear_error_after_one_invalid_response_retry(self):
        model = FakeStructuredModel([
            structured_response(["Repeated question", "Repeated question"]),
            structured_response(["Repeated question", "Repeated question"]),
        ])
        with patch("ai_service.app.model", model):
            response = self.client.post("/api/interview/start", json={
                "role": "java",
                "experience": "early",
                "difficulty": "easy",
                "answerLength": "short",
                "questionCount": 2,
            })

        self.assertEqual(response.status_code, 502)
        self.assertIn("after 2 attempts", response.json()["detail"])
        self.assertEqual(len(model.prompts), 2)


if __name__ == "__main__":
    unittest.main()
