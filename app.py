"""ExamStudio local learning engine. Standard library only; never writes source DBs."""
from pathlib import Path
import json, sqlite3, math, time, re
from contextlib import closing
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs
import mimetypes
ROOT=Path(__file__).resolve().parent

def load_questions():
    questions=[]
    for path in sorted((ROOT/'content').glob('*.json')):
        questions.extend(json.loads(path.read_text(encoding='utf-8')))
    return {q['id']:q for q in questions}

def catalog():
    return [{k:v for k,v in q.items() if k not in {'answer','reference_sql','explanation','expected_rows','expected_columns'}} for q in load_questions().values()]

def collect_sql_rows(cursor, max_bytes=512_000):
    rows = []
    size = 2  # JSON array brackets
    for raw_row in cursor:
        if len(rows) >= 500:
            raise ValueError('Result exceeds 500 rows; aggregate or narrow your query.')
        row = list(raw_row)
        if any(isinstance(v, bytes) or (isinstance(v, float) and not math.isfinite(v)) for v in row):
            raise ValueError('Only text, finite numbers and NULL results are supported; no BLOBs or infinity.')
        size += len(json.dumps(row, ensure_ascii=False, allow_nan=False).encode('utf-8')) + (2 if rows else 0)
        if size > max_bytes:
            raise ValueError('Result exceeds the byte limit; return fewer or shorter values.')
        rows.append(row)
    return rows


def execute(dataset,query):
    if dataset not in {'chinook','songs'}: raise ValueError('Unknown dataset.')
    if not isinstance(query,str) or not query.strip(): raise ValueError('Enter a SQL query first.')
    if len(query)>12000: raise ValueError('SQL exceeds the 12,000 character limit.')
    db=ROOT/'data'/f'{dataset}.sqlite'
    functions={'count','avg','sum','min','max','total','round','abs','length','lower','upper','substr','substring','trim','ltrim','rtrim','replace','coalesce','ifnull','nullif','strftime','date','datetime','julianday','cast','like','glob','group_concat','typeof'}
    def authorize(action,a,b,database,trigger):
        if action in {sqlite3.SQLITE_SELECT,sqlite3.SQLITE_READ,sqlite3.SQLITE_RECURSIVE}: return sqlite3.SQLITE_OK
        if action==sqlite3.SQLITE_FUNCTION and (b or '').lower() in functions: return sqlite3.SQLITE_OK
        return sqlite3.SQLITE_DENY
    with closing(sqlite3.connect(db.as_uri()+'?mode=ro',uri=True)) as conn:
        conn.setlimit(sqlite3.SQLITE_LIMIT_LENGTH,200000)
        conn.setlimit(sqlite3.SQLITE_LIMIT_COLUMN,100)
        conn.setlimit(sqlite3.SQLITE_LIMIT_SQL_LENGTH,12000)
        conn.set_authorizer(authorize)
        deadline=time.monotonic()+1
        ticks=0
        def progress():
            nonlocal ticks
            ticks+=1
            return 1 if ticks>2000 or time.monotonic()>deadline else 0
        conn.set_progress_handler(progress,1000)
        cur=conn.execute(query)
        if cur.description is None: raise ValueError('Only a single read-only SELECT query is allowed.')
        return [d[0] for d in cur.description], collect_sql_rows(cur)

def same_value(a,b):
    if isinstance(a,(int,float)) and isinstance(b,(int,float)):
        return math.isclose(a,b,rel_tol=1e-8,abs_tol=1e-8)
    return a==b

def same_row(a,b):
    return len(a)==len(b) and all(same_value(x,y) for x,y in zip(a,b))

def same_rows(actual,expected,ordered=False):
    if len(actual)!=len(expected): return False
    if ordered: return all(same_row(a,b) for a,b in zip(actual,expected))
    # Tolerant equality is not transitive: a greedy multiset removal can reject
    # a valid assignment. Find a complete bipartite matching, preserving copies.
    candidates=[[j for j,b in enumerate(expected) if same_row(a,b)] for a in actual]
    owners={}
    def assign(i,seen):
        for j in candidates[i]:
            if j in seen: continue
            seen.add(j)
            if j not in owners or assign(owners[j],seen):
                owners[j]=i
                return True
        return False
    return all(assign(i,set()) for i in range(len(actual)))

def check(question_id,answer):
    q=load_questions().get(question_id)
    if q is None: return {'correct':False,'error':'Unknown question.'}
    if q['kind']=='number':
        if not isinstance(answer,str) or len(answer)>12000 or not re.fullmatch(r'[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:[eE][+-]?\d+)?',answer.strip()):
            return {'correct':False,'error':'Enter one finite number, no units or thousands separators. Decimal dot or comma accepted.'}
        value=float(answer.strip().replace(',','.'))
        if not math.isfinite(value): return {'correct':False,'error':'Enter one finite number.'}
        correct=abs(value-q['answer'])<=q.get('tolerance',0)
        return {'correct':correct,'columns':['Your numeric result'],'rows':[[value]],'message':'Value matches the verified source result. Your Excel formula/workbook has not been evaluated.' if correct else 'Value differs from the verified result. Check the population, units, missing-value markers and rounding. Use the worked solution for the exact method.'}
    try:
        columns,rows=execute(q['dataset'],answer)
    except (sqlite3.Error,ValueError) as exc:
        return {'correct':False,'error':str(exc)}
    expected_columns,expected=execute(q['dataset'],q['reference_sql'])
    correct=len(columns)==len(expected_columns) and same_rows(rows,expected,q.get('ordered',False))
    return {'correct':correct,'columns':columns,'rows':rows,'diagnostic':{'actual_rows':len(rows),'expected_rows':len(expected),'actual_columns':len(columns),'expected_columns':len(expected_columns),'order_matters':q.get('ordered',False)},'message':'Result matches on this dataset; this is not proof of a general solution.' if correct else 'Result does not match. Check filters, aggregation, joins, column order and duplicates.'}

def schema(dataset):
    if dataset not in {'chinook','songs'}: raise KeyError(dataset)
    with closing(sqlite3.connect((ROOT/'data'/f'{dataset}.sqlite').as_uri()+'?mode=ro',uri=True)) as conn:
        tables=[r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")]
        return [{'table':name,'columns':[{'name':r[1],'type':r[2]} for r in conn.execute('PRAGMA table_info("'+name.replace('"','""')+'")')]} for name in tables]

def solution(question_id):
    q=load_questions()[question_id]
    return {k:q[k] for k in ['reference_sql','answer','explanation','source','verification'] if k in q}

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args): pass  # No student answers or usage telemetry.
    def send(self,status,body,content_type='application/json; charset=utf-8',download=None):
        if not isinstance(body,bytes): body=json.dumps(body,ensure_ascii=False,allow_nan=False).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type',content_type)
        self.send_header('Content-Length',str(len(body)))
        self.send_header('Cache-Control','no-store')
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Content-Security-Policy',"default-src 'self'; img-src 'self' data:; script-src 'self'; style-src 'self'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'")
        if download: self.send_header('Content-Disposition',f'attachment; filename="{download}"')
        self.end_headers(); self.wfile.write(body)
    def trusted(self):
        expected=f'127.0.0.1:{self.server.server_port}'
        alternate=f'localhost:{self.server.server_port}'
        if self.headers.get('Host') not in {expected,alternate}: return False
        origin=self.headers.get('Origin')
        return origin is None or origin in {'http://'+expected,'http://'+alternate}
    def do_GET(self):
        if not self.trusted(): return self.send(403,{'error':'Local same-origin requests only.'})
        url=urlparse(self.path); params=parse_qs(url.query)
        arg=lambda name:params.get(name,[''])[0]
        try:
            if url.path=='/api/catalog': return self.send(200,catalog())
            if url.path=='/api/schema': return self.send(200,schema(arg('dataset')))
            if url.path=='/api/solution': return self.send(200,solution(arg('id')))
            if url.path=='/api/download':
                name=arg('name')
                allowed={p.name:p for p in (ROOT/'data').iterdir() if p.suffix.lower() in {'.sqlite','.xlsx','.csv'}}
                if name not in allowed: raise KeyError(name)
                return self.send(200,allowed[name].read_bytes(),'application/octet-stream',name)
            static={'/':'index.html','/app.js':'app.js','/study.js':'study.js','/study.css':'study.css','/style.css':'style.css'}
            if url.path not in static: raise KeyError(url.path)
            file=ROOT/'web'/static[url.path]
            if not file.is_file():
                if url.path=='/': return self.send(200,b'<h1>Data Analytics in Accounting</h1>','text/html; charset=utf-8')
                raise KeyError(url.path)
            return self.send(200,file.read_bytes(),(mimetypes.guess_type(str(file))[0] or 'text/plain')+'; charset=utf-8')
        except (KeyError,FileNotFoundError): self.send(404,{'error':'Not found.'})
    def do_POST(self):
        if not self.trusted(): return self.send(403,{'error':'Local same-origin requests only.'})
        if self.path not in {'/api/check','/api/calculate'}: return self.send(404,{'error':'Not found.'})
        if self.headers.get('Content-Type','').split(';')[0]!='application/json': return self.send(415,{'error':'Use application/json.'})
        try: size=int(self.headers.get('Content-Length','0'))
        except ValueError: return self.send(400,{'error':'Invalid request length.'})
        if not 0<size<=20000: return self.send(413,{'error':'Request exceeds 20,000 bytes or is empty.'})
        self.connection.settimeout(3)
        try:
            body=json.loads(self.rfile.read(size))
            if not isinstance(body,dict) or not isinstance(body.get('id'),str) or not isinstance(body.get('answer'),str): raise ValueError()
        except (ValueError,UnicodeDecodeError,TimeoutError): return self.send(400,{'error':'Expected JSON object with text id and answer.'})
        if self.path=='/api/check': return self.send(200,check(body['id'],body['answer']))
        q=load_questions().get(body['id'])
        if not q: return self.send(404,{'error':'Unknown question.'})
        if q['kind']=='sql':
            try:
                columns,rows=execute(q['dataset'],body['answer'])
                return self.send(200,{'columns':columns,'rows':rows[:20],'row_count':len(rows)})
            except (sqlite3.Error,ValueError) as exc:
                return self.send(200,{'error':str(exc)})
        try:
            from formula import evaluate
            return self.send(200,evaluate(body['answer']))
        except ImportError:
            return self.send(503,{'error':'The local Excel formula engine is unavailable.'})
        except ValueError as exc:
            return self.send(200,{'error':str(exc)})

def make_server(port=8765):
    return ThreadingHTTPServer(('127.0.0.1',port),Handler)

if __name__=='__main__':
    import argparse
    parser=argparse.ArgumentParser(description='Local-only ExamStudio; no accounts or AI service.')
    parser.add_argument('--port',type=int,default=8765)
    args=parser.parse_args()
    with make_server(args.port) as server:
        print(f'ExamStudio: http://127.0.0.1:{server.server_port} — Ctrl+C to stop',flush=True)
        try: server.serve_forever()
        except KeyboardInterrupt: pass
