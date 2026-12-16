#!/usr/bin/env node
// Usage: node runner/A109/reads-before-write.js <stream.out[.gz]> ...  (A109 investigation, 16 Dec)
// Main agent, first try: which reads happen before the first Write/Edit (reads = Read, Grep, Glob, Bash cat/head/sed/ls).
const fs=require("fs"),zlib=require("zlib"),path=require("path");
for(const f of process.argv.slice(2)){
 const raw=f.endsWith(".gz")?zlib.gunzipSync(fs.readFileSync(f)).toString():fs.readFileSync(f,"utf8");
 let reads=[],other=[],w=null,inits=0;
 for(const l of raw.split("\n")){let o;try{o=JSON.parse(l)}catch{continue}
  if(o.type==="system"&&o.subtype==="init"&&!o.parent_tool_use_id&&++inits>1)break;
  if(o.type!=="assistant"||o.parent_tool_use_id||w)continue;
  for(const c of o.message.content||[]){if(c.type!=="tool_use"||w)continue;
   if(/^(Write|Edit)$/.test(c.name)){w=c.name;break}
   const s=c.name==="Bash"?String(c.input.command):"";
   if(/^(Read|Grep|Glob)$/.test(c.name)||/^(cat|head|tail|sed|less|ls)\b/.test(s))reads.push(c.name==="Read"?path.basename(String(c.input.file_path)):c.name+(s?":"+s.slice(0,20):""));
   else other.push(c.name+(s?":"+s.slice(0,16):""));}}
 const lbl=f.replace(/.*runner\/(A10\d)\/kaggle\/([^/]+)\/([^/]+)\/.*/,"$1 $2 $3").replace(/.*inv\/side\/([^/]+)\/.*/,"side $1");
 console.log(`${lbl.padEnd(40)} reads before first write: ${reads.length} [${reads.join(", ")}]  first write: ${w||"none"}  other tools: ${other.length}`);}
