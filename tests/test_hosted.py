import io
import json
from pathlib import Path
import unittest
from wsgiref.util import setup_testing_defaults


class Hosted(unittest.TestCase):
    def call(self, path, body=None, host='examstudio-test.onrender.com', origin=None):
        from hosted import create_app
        env = {}
        setup_testing_defaults(env)
        env['PATH_INFO'], _, env['QUERY_STRING'] = path.partition('?')
        env['HTTP_HOST'] = host
        if origin is not None:
            env['HTTP_ORIGIN'] = origin
        if body is not None:
            data = json.dumps(body).encode()
            env.update(REQUEST_METHOD='POST', CONTENT_TYPE='application/json',
                       CONTENT_LENGTH=str(len(data)), **{'wsgi.input': io.BytesIO(data)})
        result = []
        payload = b''.join(create_app('examstudio-test.onrender.com')(env, lambda *args: result.extend(args)))
        return int(result[0].split()[0]), payload

    def test_complete_practice_paths(self):
        self.assertIn(b'ExamStudio', self.call('/')[1])
        status, catalog = self.call('/api/catalog')
        self.assertEqual(status, 200)
        self.assertGreaterEqual(len(json.loads(catalog)), 25)
        status, body = self.call('/api/check', {'id': 'chinook-04', 'answer': 'SELECT COUNT(*) FROM Invoice'}, origin='https://examstudio-test.onrender.com')
        self.assertEqual(status, 200)
        self.assertTrue(json.loads(body)['correct'])
        import app
        item = next(q for q in app.load_questions().values() if q['kind']=='number')
        status, body = self.call('/api/check', {'id': item['id'], 'answer': str(item['answer'])})
        self.assertEqual(status, 200)
        self.assertTrue(json.loads(body)['correct'])
        self.assertTrue(self.call('/api/download?name=chinook.sqlite')[1].startswith(b'SQLite format 3'))

    def test_result_budget_counts_utf8_and_stops_before_reading_more_rows(self):
        import app
        rows = iter([['é'], ['é'], ['last']])
        with self.assertRaisesRegex(ValueError, 'byte limit'):
            app.collect_sql_rows(rows, max_bytes=12)
        self.assertEqual(next(rows), ['last'])
        self.assertEqual(app.collect_sql_rows(iter([['é']]), max_bytes=12), [['é']])

    def test_check_result_contains_a_bounded_preview(self):
        status, body = self.call('/api/check', {'id': 'chinook-04', 'answer': 'SELECT CustomerId FROM Customer'})
        result = json.loads(body)
        self.assertEqual(status, 200)
        self.assertFalse(result['correct'])
        self.assertEqual(result['row_count'], 59)
        self.assertEqual(len(result['rows']), 20)

    def test_bad_origin_and_host_are_denied(self):
        self.assertEqual(self.call('/', host='unrelated.example')[0], 403)
        self.assertEqual(self.call('/api/check', {}, origin='https://unrelated.example')[0], 403)

    def test_health_and_unlisted_files(self):
        self.assertEqual(self.call('/healthz'), (200, b'ok\n'))
        self.assertEqual(self.call('/app.py')[0], 404)
        self.assertEqual(self.call('/api/download?name=manifest.json')[0], 404)
