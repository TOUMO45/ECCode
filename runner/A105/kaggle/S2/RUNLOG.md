[2026-12-15T21:29:15Z] ## setup (547f341746e9, DRY=0)
name, memory.total [MiB]
Tesla T4, 15360 MiB
Tesla T4, 15360 MiB
[2026-12-15T21:31:37Z] versions: node v22.23.5, claude 2.1.346 (Claude Code), ollama Warning: client version is 0.40.2, git version 2.43.0
[2026-12-15T21:31:37Z] ECCode: branch local/a105-kaggle at 17e3dac; plugin code = 6b0699b0 (diff only runner/A104-A105)
[2026-12-15T21:31:37Z] user runner cannot read /opt/a105 (hidden tests); plugin copy at /opt/a105-plugin
NAME                       ID              SIZE      MODIFIED               
eccode-qwen3-14b:latest    d55c258c3a9d    9.3 GB    Less than a second ago    
qwen3:14b                  bdbd181c33f2    9.3 GB    Less than a second ago    
prompt eval rate:     0.61 tokens/s
eval rate:            20.82 tokens/s
NAME                       ID              SIZE     PROCESSOR    CONTEXT    RUNNER      UNTIL             
eccode-qwen3-14b:latest    d55c258c3a9d    12 GB    100% GPU     32768      llamacpp    24 hours from now    
[2026-12-15T21:35:22Z] setup done
[2026-12-15T21:35:22Z] ## fit (Step 3.4)
[2026-12-15T21:35:44Z] fit-plain: success, input_tokens 10790 = 32% of 32768
[2026-12-15T21:36:10Z] fit-eccode: success, input_tokens 12090 = 36% of 32768
[2026-12-15T21:36:10Z] fit done: both arms answer, only localhost traffic
[2026-12-15T21:36:11Z] run wk-spec-plain-1: wk-spec / plain, cap 240 min, first message: PROMPT.md on stdin
[2026-12-15T21:48:55Z] wk-spec-plain-1: try 1 ended in an error; resuming session 6d7df30e-5fc7-4ad0-b6bf-0808635a4f8b
[2026-12-15T21:57:55Z] wk-spec-plain-1: try 2 ended in an error; resuming session 6d7df30e-5fc7-4ad0-b6bf-0808635a4f8b
[2026-12-15T22:04:34Z] wk-spec-plain-1: try 3 ended in an error; resuming session 6d7df30e-5fc7-4ad0-b6bf-0808635a4f8b
[2026-12-15T22:12:17Z] wk-spec-plain-1: try 4 ended in an error; resuming session 6d7df30e-5fc7-4ad0-b6bf-0808635a4f8b
[2026-12-15T22:12:20Z] wk-spec-plain-1: error, 1/119 (0.8%), 36.1 min, tries 4, void false 
