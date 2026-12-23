---
name: fix-failing-tests
description: Run the project's tests, find the cause of failures and fix them with small edits
icon: 🧪
placeholder: Optional: which tests or folder
data: none
mode: ask
---
1. Find the test command: look at `package.json` scripts, `pytest.ini`/`tests/`, or the README. Run it once and read the failures.
2. For each failure, `read` the test and the code it exercises (both in one batch). Fix the code, not the test, unless the test is plainly wrong.
3. Make the smallest `<edit>` that fixes it. Re-run the tests. Repeat until they pass.
4. Never use inline code (`python -c`, `node -e`); write a small script file instead.
5. Finish with `<done>` naming the files changed and the final test result.
