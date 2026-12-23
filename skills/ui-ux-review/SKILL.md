---
name: ui-ux-review
description: Review or build a UI against usability and accessibility best practices
icon: 🎨
placeholder: Which page or screen (optional)
data: none
mode: plan
---
1. Read the page and its stylesheet. List every interactive control and every state it can show (idle, working, waiting for the user, error, done).
2. Check against the 10 usability heuristics (NN/g): visibility of status, match to the real world, user control, consistency, error prevention, recognition over recall, flexibility, minimalist design, plain-language errors, help.
3. Check against Laws of UX: Fitts (big targets for frequent/primary actions), Hick (few choices per step), Jakob (familiar layouts), Miller (group settings into a few sections), Tesler (hide complexity behind progressive disclosure).
4. Check accessibility (WCAG 2.2 AA): text contrast 4.5:1, UI parts 3:1, visible focus, touch targets at least 24px (48px on phones), labels for inputs, aria-live for status, reduced motion, no colour-only meaning.
5. Report findings as a short table: problem, principle, fix, severity (high/medium/low). Change nothing in plan mode; wait for approval before editing.
Finish with <done>.
