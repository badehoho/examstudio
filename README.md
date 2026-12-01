# ExamStudio

ExamStudio is a SQL and Excel practice site for Data Analytics in Accounting. Its main addition is a **Knowledge Base** that students can use on its own or open from practice and mock-exam feedback.

## Run locally

Keep the `content/` and `data/` folders next to `app.py`. Use Python 3 with SQLite support; no third-party runtime packages are needed. Run `python app.py` from a terminal. Open `http://127.0.0.1:8765/` and keep the terminal open. Press Ctrl+C to stop. If the port is in use, run `python app.py --port 8766` and use that port in the browser.

## Knowledge Base

Open **Knowledge Base** to browse 12 topics without starting a quiz. Each topic gives a rule in plain language, SQL syntax or an Excel formula where applicable, an example, and an exercise. Students can mark topics they feel they know; these marks are self-assessments, not scores.

- In **Practice**, a hint links to the topic behind the current question.
- In **Mock exam**, the review links incorrect and unanswered questions to the relevant topic after submission. No study hints appear during the timed attempt.
- From the topic page, students can go to practice and apply the rule.

The current topics are available from the start. A lecturer could use the same structure to publish topics as they are taught or make the full set available upfront. The prototype has no lecturer editing panel or scheduled release.

The practice site has 46 questions (39 SQL and 7 Excel). Its mock exam is a practice format, not a claim about the official exam.

The Excel checker verifies the numerical result, not the method. The SQL checker compares query results. Neither is evidence that a student understands the underlying method.

## Deploy on Render

Create a **Web Service** with the Python runtime and the repository root as the working directory. Use `pip install -r requirements.txt` as the build command, `python hosted.py` as the start command, and `/healthz` as the optional HTTP health check. Keep the default `onrender.com` hostname; `hosted.py` reads `PORT` and `RENDER_EXTERNAL_HOSTNAME` automatically. No API key, account data, or model service is required. `app.py` remains the local-only launcher.

## Local verification

Run `python -B -m unittest discover -s tests -v`. This exercises the hosted application with the bundled question bank and practice datasets.
