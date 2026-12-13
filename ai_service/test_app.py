import unittest
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

from ai_service.app import app, workflow_graph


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


if __name__ == "__main__":
    unittest.main()
