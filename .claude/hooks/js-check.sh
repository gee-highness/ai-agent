#!/usr/bin/env bash
f=$(node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{try{console.log(JSON.parse(d).tool_input.file_path||'')}catch{}})")
case "$f" in *.js) node --check "$f" || exit 2 ;; esac
exit 0
