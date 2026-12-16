[2026-12-16T07:21:32Z] ## setup (77f2608a2aea, DRY=0)
name, memory.total [MiB]
Tesla T4, 15360 MiB
Tesla T4, 15360 MiB
[2026-12-16T07:22:06Z] versions: node v22.23.5, claude 2.1.346 (Claude Code), ollama Warning: client version is 0.40.2, git version 2.43.0
[2026-12-16T07:22:06Z] ECCode: branch local/a105-kaggle at 7d5c542; plugin code = 6b0699b0 (diff only runner/A104-A107)
[2026-12-16T07:22:06Z] user runner cannot read /opt/a105 (hidden tests); plugin copy at /opt/a105-plugin
NAME                       ID              SIZE      MODIFIED               
eccode-qwen3-14b:latest    fe84320d1dd2    9.3 GB    Less than a second ago    
qwen3:14b                  bdbd181c33f2    9.3 GB    Less than a second ago    
prompt eval rate:     0.57 tokens/s
eval rate:            20.40 tokens/s
NAME                       ID              SIZE     PROCESSOR    CONTEXT    RUNNER      UNTIL             
eccode-qwen3-14b:latest    fe84320d1dd2    15 GB    100% GPU     40960      llamacpp    24 hours from now    
[2026-12-16T07:25:50Z] setup done
[2026-12-16T07:25:50Z] ## fit (Step 3.4)
[2026-12-16T07:26:11Z] fit-plain: success, input_tokens 10790 = 21% of 49152; auto-compact at ~27960, room 17170
[2026-12-16T07:26:39Z] fit-eccode: success, input_tokens 12090 = 24% of 49152; auto-compact at ~27960, room 15870
[2026-12-16T07:26:42Z] offline guard: npm exit 1 npx exit 1 pip exit 1 - all inside the machine
[2026-12-16T07:26:42Z] fit done: both arms answer, only localhost traffic
[2026-12-16T07:26:42Z] run wk-spec-plain-1: wk-spec / plain, cap 240 min, first message: PROMPT.md on stdin
[2026-12-16T07:48:50Z] wk-spec-plain-1: try 1 ended before the cap (model stopped); resume 1 of 10
[2026-12-16T07:49:10Z] wk-spec-plain-1: try 2 ended before the cap (model stopped); resume 2 of 10
[2026-12-16T07:49:42Z] wk-spec-plain-1: try 3 ended before the cap (model stopped); resume 3 of 10
[2026-12-16T07:50:16Z] wk-spec-plain-1: try 4 ended before the cap (model stopped); resume 4 of 10
[2026-12-16T07:50:35Z] wk-spec-plain-1: try 5 ended before the cap (model stopped); resume 5 of 10
[2026-12-16T07:50:58Z] wk-spec-plain-1: try 6 ended before the cap (model stopped); resume 6 of 10
[2026-12-16T07:51:20Z] wk-spec-plain-1: try 7 ended before the cap (model stopped); resume 7 of 10
[2026-12-16T07:51:44Z] wk-spec-plain-1: try 8 ended before the cap (model stopped); resume 8 of 10
[2026-12-16T07:52:14Z] wk-spec-plain-1: try 9 ended before the cap (model stopped); resume 9 of 10
[2026-12-16T07:52:33Z] wk-spec-plain-1: try 10 ended before the cap (model stopped); resume 10 of 10
[2026-12-16T07:53:01Z] wk-spec-plain-1: done, 0/119 (0%), 26.3 min, tries 11 (error resumes 0, early resumes 10), Ollama max context 26781, truncated 0, void false 
