import type { PageContent, PageSection } from '../../lib/content';
import type { ReactNode } from 'react';
export function Inline({text}:{text:string}) {return <>{text.split(/(\[[^\]]+\]\(\/[^)]*\))/g).map((v,i)=>{const m=v.match(/^\[([^\]]+)\]\((\/[^)]*)\)$/);return m?<a key={i} href={m[2]}>{m[1]}</a>:v})}</>}
export function Section({s}:{s:PageSection}){return <section id={s.id}><h2>{s.title}</h2><p><Inline text={s.body}/></p>{s.items?.map(x=><article key={x.title}><h3>{x.title}</h3><p><Inline text={x.body}/></p></article>)}</section>}
export function Reading({content,children}:{content:PageContent,children:ReactNode}){return <div className="reading"><a href="#main">Skip to content</a><header><a href="/">AI Stem Splitter</a> · <a href="/drum-remover/">Drum remover</a> · <a href="/pricing/">Pricing</a></header><main id="main"><h1>{content.h1}</h1><p>{renderCopy(content.heroText)}</p>{children}</main><footer>{['about','contact','privacy','terms','refunds'].map(n=><a key={n} href={'/'+n+'/'}>{n}</a>)}</footer></div>}


function renderCopy(value: string) {
  const text = String(value ?? "");
  const chunks = text.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\([^)\s]+\))/g);
  return chunks.map((chunk, index) => {
    const bold = /^\*\*([^*]+)\*\*$/.exec(chunk);
    if (bold) return <strong key={index}>{bold[1]}</strong>;
    const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(chunk);
    if (!link) return chunk;
    const label = link[1];
    const href = link[2];
    if (href.startsWith("https://")) {
      return <a key={index} href={href} data-prose-link="" rel="nofollow noopener" target="_blank">{label}</a>;
    }
    return <a key={index} href={href} data-prose-link="">{label}</a>;
  });
}
