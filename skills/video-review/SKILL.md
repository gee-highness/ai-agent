---
name: video-review
description: Review a finished or draft short in the videos repo and write REVIEW.md with prioritised fixes (offline, no rendering)
icon: 🎬
placeholder: Which project? e.g. projects/s-26-12-21
data: none
mode: ask
---
Goal: judge one video project and write `REVIEW.md` in its folder. Work offline. Do not render, upload or download.

1. Find the project folder (the task names it, else the newest folder in `projects/`). In ONE batch read: `script.md`, `score.md`, `research.md`, `kit.md`, `news-log.md`, `prompts.md` (skip any that do not exist, do not retry them).
2. List what exists: `glob` for `out/*`, `media/*`, `voice/*`, `img/*`. If there is no video or audio, say so first; review only what exists.
3. Run `node essay/essay.cjs check <id>` and copy any SYNC, LOFT, HOST, BROLL, MUSIC or SPEECH lines into the review.
4. Check against the repo rules in `CLAUDE.md`:
   - Facts: every claim in the script matches `research.md`; REPORTED claims say "reportedly" or "X says"; stock or generated pictures are labelled.
   - Hook in the first 2 seconds, total length, word count.
   - Each shot: the picture matches the words spoken; no logos or faces implying a link the research does not support.
   - Music cues exist at chapters and reveals; `[sfx]` hits on reveals.
5. Write `REVIEW.md`: a one-line verdict (ready / needs fixes / not ready), then numbered fixes, most serious first, each as: shot number, what is wrong, what to change, why. Put anything that needs hearing or judgement under "Owner must check".
6. Never edit the script or any media. Never post. Finish with `<done>` and the verdict.

Cannot judge (always list under "Owner must check"): sound, loudness, voice delivery, caption timing, visual taste.
