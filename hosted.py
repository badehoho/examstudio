"""Hosted WSGI entry point. The original loopback launcher is unchanged."""
import json
import mimetypes
import os
import re
import sqlite3
from http import HTTPStatus
from urllib.parse import parse_qs

import app as engine
import formula

STATIC = {'/': 'index.html', '/app.js': 'app.js', '/study.js': 'study.js',
          '/study.css': 'study.css', '/style.css': 'style.css'}
DATA = {'chinook.sqlite', 'songs.sqlite', 'nyc-film-permits.xlsx'}
CSP = ("default-src 'self'; img-src 'self' data:; script-src 'self'; "
       "style-src 'self'; connect-src 'self'; object-src 'none'; "
       "frame-ancestors 'none'; base-uri 'none'")


def create_app(host, scheme='https'):
    host = host.strip().lower()
    if not re.fullmatch(r'[a-z0-9.-]+(?::[0-9]+)?', host) or scheme not in {'http', 'https'}:
        raise ValueError('Set a valid ExamStudio hostname.')
    origin = f'{scheme}://{host}'
    questions = engine.load_questions()
    if not questions or any(not (engine.ROOT / 'data' / n).is_file() for n in DATA):
        raise RuntimeError('ExamStudio is missing the question bank or a required dataset.')
    catalog = engine.catalog()

    def application(env, start_response):
        def reply(status, body, mime='application/json; charset=utf-8', download=None):
            if not isinstance(body, bytes):
                body = json.dumps(body, ensure_ascii=False, allow_nan=False).encode()
            headers = [('Content-Type', mime), ('Content-Length', str(len(body))),
                       ('Cache-Control', 'no-store'), ('X-Content-Type-Options', 'nosniff'),
                       ('Content-Security-Policy', CSP)]
            if download:
                headers.append(('Content-Disposition', f'attachment; filename="{download}"'))
            start_response(f'{status} {HTTPStatus(status).phrase}', headers)
            return [body]

        if (env.get('HTTP_HOST', '').lower() != host or
                env.get('HTTP_ORIGIN') not in {None, origin}):
            return reply(403, {'error': 'Use the ExamStudio site address.'})
        path = env['PATH_INFO']
        method = env['REQUEST_METHOD']
        try:
            if method == 'GET':
                if path == '/healthz':
                    return reply(200, b'ok\n', 'text/plain; charset=utf-8')
                params = parse_qs(env.get('QUERY_STRING', ''), max_num_fields=12)
                arg = lambda key: params.get(key, [''])[0]
                if path == '/api/catalog':
                    return reply(200, catalog)
                if path == '/api/schema':
                    return reply(200, engine.schema(arg('dataset')))
                if path == '/api/solution':
                    return reply(200, engine.solution(arg('id')))
                if path == '/api/download' and arg('name') in DATA:
                    name = arg('name')
                    return reply(200, (engine.ROOT / 'data' / name).read_bytes(), 'application/octet-stream', name)
                if path in STATIC:
                    name = STATIC[path]
                    return reply(200, (engine.ROOT / 'web' / name).read_bytes(),
                                 (mimetypes.guess_type(name)[0] or 'text/plain') + '; charset=utf-8')
            elif method == 'POST' and path in {'/api/check', '/api/calculate'}:
                if env.get('CONTENT_TYPE', '').split(';', 1)[0].strip().lower() != 'application/json':
                    return reply(415, {'error': 'Use application/json.'})
                size = int(env.get('CONTENT_LENGTH') or 0)
                if not 0 < size <= 20000:
                    return reply(413, {'error': 'Request exceeds 20,000 bytes or is empty.'})
                payload = json.loads(env['wsgi.input'].read(size))
                if not isinstance(payload, dict) or not all(isinstance(payload.get(k), str) for k in ('id', 'answer')):
                    raise ValueError('Expected JSON object with text id and answer.')
                q = questions[payload['id']]
                answer = payload['answer']
                if len(answer) > 12000:
                    return reply(413, {'error': 'Answer exceeds 12,000 characters.'})
                if path == '/api/check':
                    result = engine.check(q['id'], answer)
                    if q['kind'] == 'sql' and 'rows' in result:
                        result['row_count'] = len(result['rows'])
                        result['rows'] = result['rows'][:20]
                    return reply(200, result)
                if q['kind'] == 'sql':
                    try:
                        cols, rows = engine.execute(q['dataset'], answer)
                        return reply(200, {'columns': cols, 'rows': rows[:20], 'row_count': len(rows)})
                    except (sqlite3.Error, ValueError) as e:
                        return reply(200, {'error': str(e)})
                return reply(200, formula.evaluate(answer))
            elif method not in {'GET', 'POST'}:
                return reply(405, {'error': 'Method not supported.'})
        except (KeyError, FileNotFoundError):
            return reply(404, {'error': 'Not found.'})
        except (ValueError, RecursionError):
            return reply(400, {'error': 'Invalid or overly complex request.'})
        return reply(404, {'error': 'Not found.'})

    return application


if __name__ == '__main__':
    from waitress import serve
    port = int(os.environ.get('PORT', '8765'))
    public_host = os.environ.get('RENDER_EXTERNAL_HOSTNAME')
    app = create_app(public_host or f'127.0.0.1:{port}', 'https' if public_host else 'http')
    serve(app, host='0.0.0.0' if public_host else '127.0.0.1', port=port,
          threads=2, connection_limit=32, channel_timeout=15, cleanup_interval=5,
          max_request_body_size=20000, max_request_header_size=16384,
          expose_tracebacks=False, ident='ExamStudio')
