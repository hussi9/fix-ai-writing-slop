"""Tests for the local editor's checker, model adapters and HTTP boundary."""
import http.client
import json
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import patch

try:
    from . import server
except ImportError:  # unittest discovery with -s app
    import server


def model_reply(value):
    return {"message": {"content": json.dumps(value)}, "done_reason": "stop"}


class AnalysisTests(unittest.TestCase):
    def test_exact_utf16_span_and_safe_replacement(self):
        text = "🙂 We saw the the screen.\nHe had had coffee."
        duplicate, grammatical = server.analyze(text)["findings"]
        self.assertEqual((duplicate["line"], duplicate["column"]), (1, 10))
        units = text.encode("utf-16-le")
        excerpt = units[duplicate["start"] * 2:duplicate["end"] * 2].decode("utf-16-le")
        self.assertEqual(excerpt, "the the")
        self.assertEqual(duplicate["replacement"], "the")
        self.assertNotIn("replacement", grammatical)

    def test_quoted_duplicates_remain_advisory(self):
        text = 'He said "The the", and later "a quote\nwith the the typo".'
        findings = server.analyze(text)["findings"]
        self.assertEqual(len(findings), 2)
        self.assertTrue(all("replacement" not in finding for finding in findings))

    def test_single_and_curly_quoted_speech_with_contractions(self):
        for text in ("She said 'Don't touch the the draft'.", "She said ‘Don’t touch the the draft’.",
                     'She said “The the draft”.', 'She said "The the draft".'):
            with self.subTest(text=text):
                findings = server.analyze(text)["findings"]
                self.assertEqual(len(findings), 1)
                self.assertNotIn("replacement", findings[0])
        self.assertEqual(server.analyze("Don't touch the the draft.")["findings"][0]["replacement"], "the")

    def test_artifacts_and_style_have_source_excerpt(self):
        text = "Here\u200b it is. [TODO: cite]\nIn today's fast-paced world, we write."
        findings = server.analyze(text)["findings"]
        self.assertEqual({finding["excerpt"] for finding in findings},
                         {"\u200b", "[TODO: cite]", "In today's fast-paced"})
        self.assertEqual([f["severity"] for f in findings], ["review", "block", "review"])

    def test_samples_use_existing_profile_and_checker(self):
        result = server.analyze(server.examples()["technical"])
        self.assertEqual(result["words"], 56)
        self.assertEqual(len(result["findings"]), 2)
        self.assertEqual(result["profile"]["prose_words"], result["words"])
        self.assertEqual(server.analyze("")["words"], 0)


class ModelTests(unittest.TestCase):
    def test_only_local_downloaded_models_are_listed(self):
        models = {"models": [{"name": "local:3b", "size": 128},
                             {"name": "remote:cloud", "size": 123},
                             {"name": "llm-cloud:latest", "size": 123},
                             {"name": "proxy:latest", "size": 1, "remote_host": "https://example.com"},
                             {"name": "alias:latest", "size": 1, "remote_model": "remote"},
                             {"name": "missing", "size": 0}]}
        with patch.object(server, "ollama_request", return_value=models):
            self.assertEqual(server.model_status(), {"available": True, "models": ["local:3b"]})
            with self.assertRaises(server.APIError):
                server.rewrite({"text": "Draft", "model": "remote:cloud", "mode": "polish"})

    def test_offline_status(self):
        with patch.object(server, "ollama_request", side_effect=server.APIError(503, "Unavailable")):
            self.assertEqual(server.model_status(), {"available": False, "models": []})

    def test_rewrite_uses_skill_and_separate_voice_reference(self):
        text = "The the author writes."
        candidate = "The author writes."
        reference = "A familiar style sample."
        with patch.object(server, "installed_models", return_value=["local"]), \
                patch.object(server, "ollama_request", return_value=model_reply({"text": candidate})) as remote:
            result = server.rewrite({"text": text, "model": "local", "mode": "polish", "reference": reference})
        path, payload = remote.call_args.args
        self.assertEqual(path, "/api/chat")
        self.assertIn(server.SKILL, payload["messages"][0]["content"])
        self.assertNotIn(text, payload["messages"][0]["content"])
        user_content = json.loads(payload["messages"][1]["content"])
        self.assertEqual(user_content["draft"], text)
        self.assertEqual(user_content["voice_reference"], reference)
        self.assertNotIn("tools", payload)
        self.assertEqual(result["text"], candidate)
        self.assertEqual(result["analysis"]["findings"], [])

    def test_model_review_filters_ambiguous_and_invented_excerpts(self):
        text = "🙂 A phrase repeated. The phrase repeated.\nUnique wording."
        reply = {"findings": [{"excerpt": "phrase repeated", "description": "Repeated"},
                              {"excerpt": "not present", "description": "Invalid"},
                              {"excerpt": "Unique wording.", "description": "Consider explaining this."},
                              {"excerpt": "Unique wording.", "description": "Duplicate"},
                              {"excerpt": "A phrase repeated.", "description": "Clarify the point."}]}
        with patch.object(server, "installed_models", return_value=["local"]), \
                patch.object(server, "ollama_request", return_value=model_reply(reply)):
            result = server.review({"text": text, "model": "local"})
        findings = result["findings"]
        self.assertEqual(len(findings), 2)
        self.assertEqual(findings[0]["start"], 3)
        self.assertEqual((findings[1]["line"], findings[1]["column"]), (2, 1))
        self.assertTrue(all("replacement" not in finding for finding in findings))
        self.assertNotIn("text", result)

    def test_model_rejects_truncated_response_and_oversized_reference(self):
        with patch.object(server, "installed_models", return_value=["local"]), \
                patch.object(server, "ollama_request", return_value={"done_reason": "length"}):
            with self.assertRaisesRegex(server.APIError, "complete response"):
                server.rewrite({"text": "Draft", "model": "local", "mode": "polish"})
        with patch.object(server, "installed_models", return_value=["local"]):
            with self.assertRaises(server.APIError) as error:
                server.review({"text": "Draft", "model": "local", "reference": "a" * 4001})
        self.assertEqual(error.exception.status, 413)


class HTTPTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        root = Path(self.temp.name)
        static = root / "static"
        static.mkdir()
        (static / "index.html").write_text("Editor", encoding="utf-8")
        (root / "secret.txt").write_text("private", encoding="utf-8")
        self.static = patch.object(server, "STATIC", static)
        self.static.start()
        self.http = server.ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        self.port = self.http.server_address[1]
        self.thread = threading.Thread(target=self.http.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self):
        self.http.shutdown()
        self.thread.join()
        self.http.server_close()
        self.static.stop()
        self.temp.cleanup()

    def request(self, method, route, data=None, headers=None):
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=3)
        try:
            connection.request(method, route, body=data, headers=headers or {})
            response = connection.getresponse()
            return response.status, response.read()
        finally:
            connection.close()

    def test_static_assets_are_confined_and_examples_available(self):
        self.assertEqual(self.request("GET", "/"), (200, b"Editor"))
        status, body = self.request("GET", "/%2e%2e/secret.txt")
        self.assertEqual(status, 404)
        self.assertNotIn(b"private", body)
        status, body = self.request("GET", "/api/examples")
        self.assertEqual(status, 200)
        self.assertEqual(set(json.loads(body)), {"social", "technical"})

    def test_rebinding_and_cross_origin_requests_rejected(self):
        status, _ = self.request("GET", "/", headers={"Host": f"evil.example:{self.port}"})
        self.assertEqual(status, 403)
        status, _ = self.request("POST", "/api/analyze", b'{"text":"hi"}',
                                 {"Content-Type": "application/json", "Origin": "https://evil.example"})
        self.assertEqual(status, 403)
        status, _ = self.request("OPTIONS", "/api/rewrite", headers={"Origin": "https://evil.example"})
        self.assertEqual(status, 403)

    def test_analyze_json_and_same_origin(self):
        headers = {"Content-Type": "application/json", "Origin": f"http://127.0.0.1:{self.port}"}
        status, body = self.request("POST", "/api/analyze", b'{"text":"The the draft."}', headers)
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body)["findings"][0]["replacement"], "The")
        status, _ = self.request("POST", "/api/analyze", b'{"text":"draft"}', {"Content-Type": "text/plain"})
        self.assertEqual(status, 415)
        status, _ = self.request("POST", "/api/analyze", b'{"text":"\\ud800"}', headers)
        self.assertEqual(status, 400)

    def test_model_endpoints_return_separate_review_and_revision(self):
        headers = {"Content-Type": "application/json"}
        body = b'{"text":"a draft","model":"local","mode":"polish"}'
        with patch.object(server, "installed_models", return_value=["local"]), \
                patch.object(server, "ollama_request", return_value=model_reply({"findings": []})):
            status, result = self.request("POST", "/api/review", body, headers)
        self.assertEqual((status, json.loads(result)), (200, {"findings": []}))
        with patch.object(server, "installed_models", return_value=["local"]), \
                patch.object(server, "ollama_request", return_value=model_reply({"text": "A draft."})):
            status, result = self.request("POST", "/api/rewrite", body, headers)
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(result)["text"], "A draft.")


if __name__ == "__main__":
    unittest.main()
