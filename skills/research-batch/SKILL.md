---
name: research-batch
description: Gather facts from several web pages in one go and write a short sourced research.md
icon: 🔎
placeholder: Topic and URLs to gather
data: internet
mode: ask
---
Uses the owner's limited data, so be frugal and ask once.
1. Decide the 3-8 URLs you need. Do NOT fetch one at a time.
2. Fetch them in ONE call: `<fetch urls="https://a https://b https://c"/>`. Pages are cached for a day; refetching is free.
3. If a page is blocked or empty, note it in `research/blocked-sources.md` (one line: host, date, what happened) and move on. Do not probe it again.
4. Write `research.md`: for each fact, the claim, the source URL, and a label: CONFIRMED (2+ independent sources), REPORTED (one source), or UNVERIFIED. Quote nothing longer than a short phrase.
5. List what is still missing. Finish with `<done>`.
