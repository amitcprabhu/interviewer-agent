import unittest

from ai_service.evaluate_quality import inspect_result


class QualityInspectionTests(unittest.TestCase):
    def setUp(self):
        self.case = {
            "id": "java_early_easy_short",
            "request": {
                "role": "java",
                "experience": "early",
                "difficulty": "easy",
                "answerLength": "short",
                "questionCount": 1,
            },
        }
        self.result = {
            "model": "qwen3:4b",
            "difficulty": "easy",
            "answerLength": "short",
            "questions": [{
                "prompt": "What is a class?",
                "focus": "Object-oriented fundamentals",
                "rubric": ["Definition", "Purpose", "Example"],
            }],
        }

    def test_accepts_well_formed_output_and_records_latency(self):
        inspection = inspect_result(self.case, self.result, 1500)

        self.assertTrue(inspection["passed"])
        self.assertEqual(inspection["elapsed_ms"], 1500)
        self.assertEqual(inspection["questions"], self.result["questions"])

    def test_flags_duplicate_questions_and_mismatched_metadata(self):
        result = {
            **self.result,
            "answerLength": "long",
            "questions": [self.result["questions"][0], self.result["questions"][0]],
        }
        inspection = inspect_result(self.case, result, 1500)

        self.assertFalse(inspection["passed"])
        self.assertIn("response metadata does not match the request", inspection["issues"])
        self.assertIn("question count does not match request", inspection["issues"])
        self.assertIn("question prompts are missing or duplicated", inspection["issues"])


if __name__ == "__main__":
    unittest.main()
