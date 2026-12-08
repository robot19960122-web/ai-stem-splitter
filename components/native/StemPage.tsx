import type { NativeRouteProps } from './registry';
import { Inline, Reading, Section } from './Reading';
import StemTool from './StemTool';
import BatchTool from './BatchTool';
import './stem-tool.css';

export default function StemPage({route, content}: NativeRouteProps) {
  const drumless = route.path.startsWith('/drum-remover');
  const toolId = drumless ? 'practice-tool' : 'tool';
  const intro = content.sections.find(section => section.id === toolId);
  return <Reading content={content}>
    <section className="stem-workspace" id={toolId}>
      <h2>{intro?.title}</h2>
      <StemTool drumless={drumless}/>
      {intro && <p><Inline text={intro.body}/></p>}
    </section>
    {content.sections.filter(section => section.id !== toolId).map(section => (
      <Section key={section.id} s={section}>
        {!drumless && section.id === 'batch' && <BatchTool/>}
      </Section>
    ))}
    {intro?.steps?.length ? <section><h2>Before you rehearse</h2><ol>{intro.steps.map(step => <li key={step.title}><strong>{step.title}</strong><p><Inline text={step.body}/></p></li>)}</ol></section> : null}
  </Reading>;
}
