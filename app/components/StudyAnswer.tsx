"use client";

import { useState, type ReactNode } from "react";

function prose(text: string) {
  return text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/g).map((part, index) => {
    if (part.startsWith("`") && part.endsWith("`")) return <code className="study-answer-inline-code" key={index}>{part.slice(1, -1)}</code>;
    if (part.startsWith("**") && part.endsWith("**")) return <strong key={index}>{part.slice(2, -2)}</strong>;
    return part;
  });
}

function textBlocks(text: string, prefix: string): ReactNode[] {
  const lines=text.trim().split("\n");
  const output:ReactNode[]=[];
  let list:string[]=[];
  let listKind:"ol"|"ul"="ol";
  function flush(){if(!list.length)return;const items=list.map((line,index)=><li key={index}>{prose(line)}</li>);output.push(listKind==="ol"?<ol key={`${prefix}-${output.length}`}>{items}</ol>:<ul key={`${prefix}-${output.length}`}>{items}</ul>);list=[];}
  lines.forEach((line,index)=>{const ordered=line.match(/^\s*\d+[.)]\s+(.+)/);const bullet=line.match(/^\s*[-*]\s+(.+)/);if(ordered||bullet){const kind=ordered?"ol":"ul";if(list.length&&listKind!==kind)flush();listKind=kind;list.push((ordered||bullet)![1]);return;}flush();if(!line.trim())return;const heading=line.match(/^\s*#{1,3}\s+(.+)/);output.push(heading?<h3 key={`${prefix}-${index}`}>{prose(heading[1])}</h3>:<p key={`${prefix}-${index}`} className="study-answer-text">{prose(line)}</p>);});flush();return output;
}

function codeLine(line: string, language: string) {
  if (!/^(java|javascript|js|typescript|ts|python|py|json)$/i.test(language)) return line || " ";
  const tokens = line.split(/(\/\/.*|#[^"'].*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b(?:import|public|private|protected|class|static|void|new|return|if|else|for|while|double|int|long|float|boolean|const|let|var|function|def|from|true|false|null|None)\b|\b\d+(?:\.\d+)?\b)/g);
  return tokens.map((token, index) => {
    const kind = /^(\/\/|#)/.test(token) ? "comment" : /^["']/.test(token) ? "string" : /^(?:\d)/.test(token) ? "number" : /^(?:import|public|private|protected|class|static|void|new|return|if|else|for|while|double|int|long|float|boolean|const|let|var|function|def|from|true|false|null|None)$/.test(token) ? "keyword" : "";
    return kind ? <span className={`study-code-${kind}`} key={index}>{token}</span> : token;
  });
}

export function StudyAnswer({ content }: { content: string }) {
  const [copied, setCopied] = useState<number | null>(null);
  const blocks = [...content.matchAll(/```([^\n`]*)\n([\s\S]*?)```/g)];
  let cursor = 0;
  const parts: ReactNode[] = [];
  blocks.forEach((match, index) => {
    if (match.index > cursor) parts.push(...textBlocks(content.slice(cursor, match.index), `text-${index}`));
    const language = match[1].trim().split(/\s+/)[0] || "Code";
    const code = match[2].replace(/\n$/, "");
    const lines = code.split("\n");
    parts.push(<div className="study-answer-code" key={`code-${index}`}><div className="study-answer-code-head"><span className="study-answer-code-label"><i aria-hidden="true"/>{language}</span><button type="button" onClick={async () => { try { await navigator.clipboard.writeText(code); setCopied(index); window.setTimeout(() => setCopied(null), 2000); } catch { setCopied(null); } }} aria-label={`Copy ${language} code`}>{copied === index ? "✓ Copied" : "Copy code"}</button></div><pre><code>{lines.map((line, lineNumber) => <span className="study-answer-code-line" key={lineNumber}><span className="study-answer-line-number" aria-hidden="true">{lineNumber + 1}</span><span>{codeLine(line, language)}</span>{lineNumber < lines.length - 1 ? "\n" : null}</span>)}</code></pre></div>);
    cursor = match.index + match[0].length;
  });
  if (cursor < content.length || !parts.length) parts.push(...textBlocks(content.slice(cursor), "last"));
  return <div className="study-answer">{parts}</div>;
}
