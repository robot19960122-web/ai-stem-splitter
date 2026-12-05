import type {NativeRouteProps} from './registry';
import {Reading,Section} from './Reading';
import './reading.css';
export default function Terms({content}:NativeRouteProps){return <Reading content={content}><nav aria-label="Terms sections">{content.sections.map(s=><p key={s.id}><a href={"#"+s.id}>{s.title}</a></p>)}</nav>{content.sections.map(s=><Section key={s.id} s={s}/>)}</Reading>}
